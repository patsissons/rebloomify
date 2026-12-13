import {
  brewableKey,
  coffeeSchema,
  type Coffee,
  comparableRecipe,
  diffRecipes,
  isEmptyDiff,
  mapShareRecord,
  parseShareLink,
  type BranchDetail,
  type BranchSummary,
  type CoffeeDetails,
  type FavouriteIteration,
  type UpdateBranch,
  type CreateBranch,
  type CreateIteration,
  type IngestFailure,
  type Iteration,
  type Machine,
  type Recipe,
  type RecipePreview,
  type ShareLinkPreview,
} from '@rebloomify/core'
import type { SessionUser } from '../auth/sessions'
import { brewableFacts, resolveBrewableId } from '../brewables/store'
import { ulid } from '../lib/id'
import { fetchShareRecord } from './share'

interface IterationRow {
  id: string
  branch_id: string
  parent_id: string | null
  author_id: string | null
  author_name: string
  message: string
  recipe: string
  created_at: number
  published_share_url: string | null
  hub_url: string | null
  favourite_count: number
  brew_count: number
  brew_rating: number | null
}

const toIteration = (row: IterationRow): Iteration => ({
  id: row.id,
  branchId: row.branch_id,
  parentId: row.parent_id,
  authorId: row.author_id,
  authorName: row.author_name,
  message: row.message,
  recipe: JSON.parse(row.recipe) as Recipe,
  createdAt: row.created_at,
  favourites: row.favourite_count,
  brews: row.brew_count,
  rating: row.brew_rating,
  published: row.published_share_url
    ? { shareUrl: row.published_share_url, hubUrl: row.hub_url }
    : null,
})

/**
 * Iteration columns plus `hub_url`: the hub page of the xBloom recipe the
 * iteration was published as, once the catalogue sync has picked it up.
 */
const ITERATION_COLUMNS = `i.*,
  (SELECT ce.source_url FROM catalog_entries ce
   WHERE ce.recipe_id = i.published_recipe_id LIMIT 1) AS hub_url,
  (SELECT count(*) FROM iteration_favourites f
   WHERE f.iteration_id = i.id) AS favourite_count,
  (SELECT count(*) FROM brews w WHERE w.iteration_id = i.id) AS brew_count,
  (SELECT avg(w.rating) FROM brews w
   WHERE w.iteration_id = i.id) AS brew_rating`

interface BranchRow {
  id: string
  title: string
  description: string
  photo_key: string | null
  owner_id: string | null
  owner_name: string | null
  catalog_entry_id: number | null
  source_url: string | null
  coffee: string
  brewable_id: string | null
  /** The page of the shared coffee the recipe is kept with, if any. */
  brewable_page_url: string | null
  brew_count: number
  brew_rating: number | null
  iteration_count: number
  updated_at: number
}

const BRANCH_SUMMARY = `
  SELECT b.id, b.title, b.description, b.photo_key, b.owner_id, u.name AS owner_name,
    b.catalog_entry_id, b.source_url, b.coffee, b.brewable_id, b.updated_at,
    (SELECT c.page_url FROM brewables c WHERE c.id = b.brewable_id)
      AS brewable_page_url,
    (SELECT count(*) FROM brews w WHERE w.branch_id = b.id) AS brew_count,
    (SELECT avg(w.rating) FROM brews w WHERE w.branch_id = b.id)
      AS brew_rating,
    (SELECT count(*) FROM iterations i WHERE i.branch_id = b.id)
      AS iteration_count
  FROM branches b LEFT JOIN users u ON u.id = b.owner_id`

/**
 * The roaster's page belongs to the shared coffee: a recipe kept with one
 * shows that coffee's page. Only a recipe with no shared coffee falls back
 * to the page saved with it.
 */
const withSharedPage = (coffee: Coffee, shared: string | null): Coffee =>
  shared ? { ...coffee, pageUrl: shared } : coffee

const toSummary = (row: BranchRow): BranchSummary => ({
  id: row.id,
  title: row.title,
  description: row.description,
  photoUrl: row.photo_key ? `/api/media/${row.photo_key}` : null,
  ownerId: row.owner_id,
  ownerName: row.owner_name,
  catalogEntryId: row.catalog_entry_id,
  sourceUrl: row.source_url,
  coffee: withSharedPage(
    coffeeSchema.parse(JSON.parse(row.coffee)),
    row.brewable_page_url,
  ),
  brewableId: row.brewable_id,
  brews: row.brew_count,
  rating: row.brew_rating,
  iterationCount: row.iteration_count,
  updatedAt: row.updated_at,
})

export type IngestResult =
  | { ok: true; branchId: string; iterationId: string }
  | { ok: false; reason: IngestFailure }

/** The single iteration of an upstream branch, if the branch exists. */
async function upstreamIteration(
  db: D1Database,
  where: 'b.catalog_entry_id = ?1' | 'b.source_recipe_id = ?1',
  value: string | number,
): Promise<{ branchId: string; iterationId: string } | null> {
  const row = await db
    .prepare(
      `SELECT b.id AS branchId, i.id AS iterationId
       FROM branches b JOIN iterations i ON i.branch_id = b.id
       WHERE ${where} AND b.owner_id IS NULL
       ORDER BY i.id LIMIT 1`,
    )
    .bind(value)
    .first<{ branchId: string; iterationId: string }>()
  return row ?? null
}

interface IngestContext {
  machine?: Machine | null
  catalogEntryId?: number | null
  sourceUrl?: string | null
  fallbackAuthor?: string
  /** Guards against following "related official recipe" links forever. */
  followRelated: boolean
}

/**
 * Load one recipe from its xBloom share link and store it as an upstream
 * branch with a single iteration. A community recipe that names the
 * official recipe it relates to becomes a fork of that recipe's branch;
 * otherwise it is a root of its own.
 */
async function ingestShare(
  db: D1Database,
  shareUrl: string,
  context: IngestContext,
  fetcher: typeof fetch,
): Promise<IngestResult> {
  const shareId = parseShareLink(shareUrl)
  if (!shareId) return { ok: false, reason: 'malformed' }
  const raw = await fetchShareRecord(shareId, fetcher)
  if (raw === null) return { ok: false, reason: 'source-unavailable' }
  const mapped = mapShareRecord(raw, context.machine)
  if (!mapped.ok) return mapped
  const { shared } = mapped

  const existing = await upstreamIteration(
    db,
    'b.source_recipe_id = ?1',
    shared.externalId,
  )
  if (existing) return { ok: true, ...existing }

  let forkedFrom: string | null = null
  let inherited: { brewableId: string | null; name: string | null } | null =
    null
  if (context.followRelated && shared.relatedOfficial) {
    const related = await ensureUpstreamForRecipe(
      db,
      shared.relatedOfficial,
      fetcher,
    )
    // A related recipe that cannot be loaded just leaves this one unlinked.
    if (related?.ok) {
      forkedFrom = related.iterationId
      const official = await getBranchSummary(db, related.branchId)
      // A community recipe for an official one is for the same coffee,
      // whatever it calls it.
      if (official?.brewableId) {
        inherited = {
          brewableId: official.brewableId,
          name: shared.coffee.name,
        }
      }
    }
  }
  const kind = shared.recipe.cupType === 'tea' ? 'tea' : 'coffee'
  const brewableId = await resolveBrewableId(db, {
    inherited,
    facts: { ...shared.coffee, kind },
    userId: null,
  })
  // A pasted share link may be a recipe the catalogue already lists.
  const catalogEntryId =
    context.catalogEntryId ??
    (
      await db
        .prepare('SELECT id FROM catalog_entries WHERE recipe_id = ?1 LIMIT 1')
        .bind(shared.externalId)
        .first<{ id: number }>()
    )?.id ??
    null

  const now = Date.now()
  const branchId = ulid(now)
  const iterationId = ulid(now)
  await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO branches (id, owner_id, catalog_entry_id,
           source_recipe_id, source_url, forked_from_iteration_id, title,
           coffee, created_at, updated_at, brewable_id)
         VALUES (?1, NULL, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?9)`,
      )
      .bind(
        branchId,
        catalogEntryId,
        shared.externalId,
        context.sourceUrl ?? shareUrl,
        forkedFrom,
        shared.title,
        JSON.stringify(shared.coffee),
        now,
        brewableId,
      ),
    // Only attaches when the branch insert above was not ignored (two
    // people acting on the same recipe at once).
    db
      .prepare(
        `INSERT INTO iterations (id, branch_id, parent_id, author_id,
           author_name, message, recipe, created_at)
         SELECT ?1, ?2, ?3, NULL, ?4, ?5, ?6, ?7
         WHERE EXISTS (SELECT 1 FROM branches WHERE id = ?2)`,
      )
      .bind(
        iterationId,
        branchId,
        forkedFrom,
        shared.author ?? context.fallbackAuthor ?? 'Unknown',
        'As published on xBloom',
        JSON.stringify(shared.recipe),
        now,
      ),
  ])
  const stored = await upstreamIteration(
    db,
    'b.source_recipe_id = ?1',
    shared.externalId,
  )
  return stored
    ? { ok: true, ...stored }
    : { ok: false, reason: 'source-unavailable' }
}

interface EntryRef {
  id: number
  title: string
  author: string
  machine: Machine | null
  share_url: string
  source_url: string
}

const ENTRY_REF =
  'SELECT id, title, author, machine, share_url, source_url FROM catalog_entries'

async function ingestEntry(
  db: D1Database,
  entry: EntryRef,
  followRelated: boolean,
  fetcher: typeof fetch,
): Promise<IngestResult> {
  const existing = await upstreamIteration(
    db,
    'b.catalog_entry_id = ?1',
    entry.id,
  )
  if (existing) return { ok: true, ...existing }
  return ingestShare(
    db,
    entry.share_url,
    {
      machine: entry.machine,
      catalogEntryId: entry.id,
      sourceUrl: entry.source_url,
      fallbackAuthor: entry.author,
      followRelated,
    },
    fetcher,
  )
}

/** Make sure the official recipe a community recipe points at is stored. */
async function ensureUpstreamForRecipe(
  db: D1Database,
  related: { recipeId: string; shareUrl: string | null },
  fetcher: typeof fetch,
): Promise<IngestResult | null> {
  const existing = await upstreamIteration(
    db,
    'b.source_recipe_id = ?1',
    related.recipeId,
  )
  if (existing) return { ok: true, ...existing }
  const entry = await db
    .prepare(`${ENTRY_REF} WHERE recipe_id = ?1 LIMIT 1`)
    .bind(related.recipeId)
    .first<EntryRef>()
  if (entry) return ingestEntry(db, entry, false, fetcher)
  if (!related.shareUrl) return null
  return ingestShare(db, related.shareUrl, { followRelated: false }, fetcher)
}

/**
 * Make sure a catalogue recipe's full parameters are stored, fetching them
 * from xBloom the first time. Called when a user favourites or remixes it.
 */
export async function ensureUpstreamForEntry(
  db: D1Database,
  entryId: number,
  fetcher: typeof fetch = fetch,
): Promise<IngestResult> {
  const entry = await db
    .prepare(`${ENTRY_REF} WHERE id = ?1`)
    .bind(entryId)
    .first<EntryRef>()
  if (!entry) return { ok: false, reason: 'not-found' }
  return ingestEntry(db, entry, true, fetcher)
}

export type PreviewResult =
  { ok: true; preview: RecipePreview } | { ok: false; reason: IngestFailure }

/**
 * A catalogue recipe's parameters for the remix editor, without storing
 * anything: the stored copy if there is one, otherwise fetched from xBloom
 * just for this request. Nothing is kept unless the user saves a remix.
 */
export async function previewEntryRecipe(
  db: D1Database,
  entryId: number,
  fetcher: typeof fetch = fetch,
): Promise<PreviewResult> {
  const entry = await db
    .prepare(`${ENTRY_REF} WHERE id = ?1`)
    .bind(entryId)
    .first<EntryRef>()
  if (!entry) return { ok: false, reason: 'not-found' }

  const existing = await upstreamIteration(
    db,
    'b.catalog_entry_id = ?1',
    entry.id,
  )
  const stored = existing ? await getIteration(db, existing.iterationId) : null
  if (existing && stored) {
    return {
      ok: true,
      preview: {
        entryId: entry.id,
        title: entry.title,
        authorName: stored.authorName,
        recipe: stored.recipe,
        coffee:
          (await getBranchSummary(db, existing.branchId))?.coffee ??
          coffeeSchema.parse({
            name: null,
            origin: null,
            process: null,
            varietal: null,
            roast: null,
            flavor: null,
          }),
        existing,
      },
    }
  }

  const shareId = parseShareLink(entry.share_url)
  if (!shareId) return { ok: false, reason: 'malformed' }
  const raw = await fetchShareRecord(shareId, fetcher)
  if (raw === null) return { ok: false, reason: 'source-unavailable' }
  const mapped = mapShareRecord(raw, entry.machine)
  if (!mapped.ok) return mapped
  return {
    ok: true,
    preview: {
      entryId: entry.id,
      title: entry.title,
      authorName: mapped.shared.author ?? entry.author,
      recipe: mapped.shared.recipe,
      coffee: coffeeSchema.parse(mapped.shared.coffee),
      existing: null,
    },
  }
}

export type ShareLinkPreviewResult =
  { ok: true; preview: ShareLinkPreview } | { ok: false; reason: IngestFailure }

/**
 * The recipe behind a pasted xBloom share link, for the remix editor.
 * Stores nothing; if the recipe is already stored, that copy is pointed at.
 */
export async function previewShareLink(
  db: D1Database,
  shareUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<ShareLinkPreviewResult> {
  const shareId = parseShareLink(shareUrl)
  if (!shareId) return { ok: false, reason: 'not-a-share-link' }
  const raw = await fetchShareRecord(shareId, fetcher)
  if (raw === null) return { ok: false, reason: 'source-unavailable' }
  const mapped = mapShareRecord(raw)
  if (!mapped.ok) return mapped
  const { shared } = mapped
  return {
    ok: true,
    preview: {
      shareUrl: shareUrl.trim(),
      title: shared.title,
      authorName: shared.author ?? 'Unknown',
      recipe: shared.recipe,
      coffee: coffeeSchema.parse(shared.coffee),
      existing: await upstreamIteration(
        db,
        'b.source_recipe_id = ?1',
        shared.externalId,
      ),
    },
  }
}

/**
 * Store the recipe behind an xBloom share link as it is (or find the copy
 * already stored). Called when a user keeps, brews or remixes it.
 */
export async function ensureUpstreamForShareLink(
  db: D1Database,
  shareUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<IngestResult> {
  if (!parseShareLink(shareUrl)) {
    return { ok: false, reason: 'not-a-share-link' }
  }
  return ingestShare(db, shareUrl.trim(), { followRelated: true }, fetcher)
}

export async function getIteration(
  db: D1Database,
  id: string,
): Promise<Iteration | null> {
  const row = await db
    .prepare(`SELECT ${ITERATION_COLUMNS} FROM iterations i WHERE i.id = ?1`)
    .bind(id)
    .first<IterationRow>()
  return row ? toIteration(row) : null
}

export async function getBranchSummary(
  db: D1Database,
  id: string,
): Promise<BranchSummary | null> {
  const row = await db
    .prepare(`${BRANCH_SUMMARY} WHERE b.id = ?1`)
    .bind(id)
    .first<BranchRow>()
  return row ? toSummary(row) : null
}

export async function getBranchDetail(
  db: D1Database,
  id: string,
): Promise<BranchDetail | null> {
  const summary = await getBranchSummary(db, id)
  if (!summary) return null
  const [iterationRows, forkRows, origin] = await db.batch<
    IterationRow | BranchRow | (IterationRow & { branch_title: string })
  >([
    db
      .prepare(
        `SELECT ${ITERATION_COLUMNS} FROM iterations i
         WHERE i.branch_id = ?1 ORDER BY i.id`,
      )
      .bind(id),
    db
      .prepare(
        `${BRANCH_SUMMARY}
         WHERE b.forked_from_iteration_id IN
           (SELECT id FROM iterations WHERE branch_id = ?1)
         ORDER BY b.updated_at DESC LIMIT 50`,
      )
      .bind(id),
    db
      .prepare(
        `SELECT ${ITERATION_COLUMNS}, ob.title AS branch_title
         FROM branches b
         JOIN iterations i ON i.id = b.forked_from_iteration_id
         JOIN branches ob ON ob.id = i.branch_id
         WHERE b.id = ?1`,
      )
      .bind(id),
  ])
  const originRow = origin?.results[0] as
    (IterationRow & { branch_title: string }) | undefined
  return {
    ...summary,
    iterations: ((iterationRows?.results ?? []) as IterationRow[]).map(
      toIteration,
    ),
    forks: ((forkRows?.results ?? []) as BranchRow[]).map(toSummary),
    forkedFrom: originRow
      ? {
          iteration: toIteration(originRow),
          branchId: originRow.branch_id,
          branchTitle: originRow.branch_title,
        }
      : null,
  }
}

/** Every recipe attached to a coffee: the most brewed and newest first. */
export async function listBranchesForBrewable(
  db: D1Database,
  brewableId: string,
): Promise<BranchSummary[]> {
  const { results } = await db
    .prepare(
      `${BRANCH_SUMMARY} WHERE b.brewable_id = ?1
       ORDER BY brew_count DESC, b.updated_at DESC LIMIT 200`,
    )
    .bind(brewableId)
    .all<BranchRow>()
  return results.map(toSummary)
}

/**
 * Stored recipes matching the typed text: every word has to appear in the
 * recipe's title, its author's name, or its coffee's name or roaster. The
 * most brewed and most recently changed come first. With nothing typed,
 * that same order over every recipe.
 *
 * Coffee and roaster names also match without accents or punctuation (the
 * shared record's keys); titles and people's names match as written.
 */
export async function searchBranches(
  db: D1Database,
  text: string,
  limit = 30,
): Promise<BranchSummary[]> {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6)
  const like = (word: string) => `%${word.replace(/[\\%_]/g, '\\$&')}%`
  const where = words
    .map((_, index) => {
      const raw = `?${index * 2 + 1} ESCAPE '\\'`
      const key = `?${index * 2 + 2} ESCAPE '\\'`
      return `(lower(b.title) LIKE ${raw}
        OR lower(coalesce(u.name, '')) LIKE ${raw}
        OR lower(coalesce(json_extract(b.coffee, '$.name'), '')) LIKE ${raw}
        OR lower(coalesce(json_extract(b.coffee, '$.roaster'), '')) LIKE ${raw}
        OR coalesce(c.name_key, '') LIKE ${key}
        OR coalesce(c.roaster_key, '') LIKE ${key})`
    })
    .join(' AND ')
  const { results } = await db
    .prepare(
      `${BRANCH_SUMMARY} LEFT JOIN brewables c ON c.id = b.brewable_id
       ${where ? `WHERE ${where}` : ''}
       ORDER BY brew_count DESC, b.updated_at DESC
       LIMIT ${Math.min(limit, 100)}`,
    )
    .bind(
      ...words.flatMap((word) => [
        like(word),
        // A word that is only punctuation has no key; fall back to itself.
        like(brewableKey(word) || word),
      ]),
    )
    .all<BranchRow>()
  return results.map(toSummary)
}

export async function listBranchesForUser(
  db: D1Database,
  userId: string,
): Promise<BranchSummary[]> {
  const { results } = await db
    .prepare(
      `${BRANCH_SUMMARY} WHERE b.owner_id = ?1
       ORDER BY b.updated_at DESC LIMIT 100`,
    )
    .bind(userId)
    .all<BranchRow>()
  return results.map(toSummary)
}

const NO_COFFEE = JSON.stringify({
  name: null,
  origin: null,
  process: null,
  varietal: null,
  roast: null,
  flavor: null,
})

/**
 * Start a user's branch: forked from an existing iteration, or from
 * scratch when `fromIterationId` is not given.
 */
export async function createBranch(
  db: D1Database,
  user: SessionUser,
  input: Omit<
    CreateBranch,
    'fromIterationId' | 'fromEntryId' | 'fromShareUrl'
  > & {
    fromIterationId?: string
  },
): Promise<{ branchId: string; iterationId: string } | null> {
  const fromIterationId = input.fromIterationId ?? null
  let inherited = NO_COFFEE
  let inheritedBrewableId: string | null = null
  if (fromIterationId) {
    const origin = await db
      .prepare(
        `SELECT b.coffee, b.brewable_id FROM iterations i
         JOIN branches b ON b.id = i.branch_id WHERE i.id = ?1`,
      )
      .bind(fromIterationId)
      .first<{ coffee: string; brewable_id: string | null }>()
    if (!origin) return null
    inherited = origin.coffee
    inheritedBrewableId = origin.brewable_id
  }
  const coffee = mergeCoffee(inherited, input.coffee)
  const brewableId = await resolveBrewableId(db, {
    chosenId: input.brewableId,
    inherited: {
      brewableId: inheritedBrewableId,
      name: coffeeSchema.parse(JSON.parse(inherited)).name,
    },
    facts: brewableFacts(
      coffeeSchema.parse(JSON.parse(coffee)),
      input.recipe.cupType === 'tea' ? 'tea' : 'coffee',
    ),
    userId: user.id,
    pageUrl: input.coffee?.pageUrl,
  })

  const now = Date.now()
  const branchId = ulid(now)
  const iterationId = ulid(now)
  await db.batch([
    db
      .prepare(
        `INSERT INTO branches (id, owner_id, forked_from_iteration_id, title,
           coffee, created_at, updated_at, description, brewable_id)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7, ?8)`,
      )
      .bind(
        branchId,
        user.id,
        fromIterationId,
        input.title,
        coffee,
        now,
        input.description ?? '',
        brewableId,
      ),
    db
      .prepare(
        `INSERT INTO iterations (id, branch_id, parent_id, author_id,
           author_name, message, recipe, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
      )
      .bind(
        iterationId,
        branchId,
        fromIterationId,
        user.id,
        user.name,
        input.message,
        JSON.stringify(input.recipe),
        now,
      ),
  ])
  return { branchId, iterationId }
}

/** A branch's stored coffee JSON with the owner's details applied on top. */
function mergeCoffee(
  stored: string,
  details: CoffeeDetails | undefined,
): string {
  const coffee = coffeeSchema.parse(JSON.parse(stored))
  return JSON.stringify(details ? { ...coffee, ...details } : coffee)
}

/** Change a branch's title or coffee details. Only its owner may. */
export async function updateBranch(
  db: D1Database,
  user: SessionUser,
  branchId: string,
  input: UpdateBranch,
): Promise<'ok' | 'not-found' | 'forbidden'> {
  const branch = await db
    .prepare(
      `SELECT owner_id, title, description, coffee, brewable_id,
         (SELECT json_extract(recipe, '$.cupType') FROM iterations
          WHERE branch_id = branches.id ORDER BY id LIMIT 1) AS cup
       FROM branches WHERE id = ?1`,
    )
    .bind(branchId)
    .first<{
      owner_id: string | null
      title: string
      description: string
      coffee: string
      brewable_id: string | null
      cup: string | null
    }>()
  if (!branch) return 'not-found'
  if (branch.owner_id !== user.id) return 'forbidden'
  const coffee = mergeCoffee(branch.coffee, input.coffee)
  // An explicit null detaches the recipe from its coffee; otherwise the
  // coffee follows the one chosen, or the coffee's (possibly new) name.
  const brewableId =
    input.brewableId === null
      ? null
      : await resolveBrewableId(db, {
          chosenId: input.brewableId,
          inherited: {
            brewableId: branch.brewable_id,
            name: coffeeSchema.parse(JSON.parse(branch.coffee)).name,
          },
          facts: brewableFacts(
            coffeeSchema.parse(JSON.parse(coffee)),
            branch.cup === 'tea' ? 'tea' : 'coffee',
          ),
          userId: user.id,
          pageUrl: input.coffee?.pageUrl,
        })
  await db
    .prepare(
      `UPDATE branches SET title = ?2, coffee = ?3, updated_at = ?4,
         description = ?5, brewable_id = ?6 WHERE id = ?1`,
    )
    .bind(
      branchId,
      input.title ?? branch.title,
      coffee,
      Date.now(),
      input.description ?? branch.description,
      brewableId,
    )
    .run()
  return 'ok'
}

export type AddIterationResult =
  | { ok: true; iterationId: string }
  | { ok: false; reason: 'not-found' | 'forbidden' }

/** Save a new iteration on top of the latest one of the user's branch. */
export async function addIteration(
  db: D1Database,
  user: SessionUser,
  branchId: string,
  input: CreateIteration,
): Promise<AddIterationResult> {
  const branch = await db
    .prepare(
      `SELECT b.owner_id,
         (SELECT id FROM iterations WHERE branch_id = b.id
          ORDER BY id DESC LIMIT 1) AS latest
       FROM branches b WHERE b.id = ?1`,
    )
    .bind(branchId)
    .first<{ owner_id: string | null; latest: string | null }>()
  if (!branch) return { ok: false, reason: 'not-found' }
  if (branch.owner_id !== user.id) return { ok: false, reason: 'forbidden' }

  const now = Date.now()
  const iterationId = ulid(now)
  await db.batch([
    db
      .prepare(
        `INSERT INTO iterations (id, branch_id, parent_id, author_id,
           author_name, message, recipe, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
      )
      .bind(
        iterationId,
        branchId,
        branch.latest,
        user.id,
        user.name,
        input.message,
        JSON.stringify(input.recipe),
        now,
      ),
    db
      .prepare('UPDATE branches SET updated_at = ?2 WHERE id = ?1')
      .bind(branchId, now),
  ])
  return { ok: true, iterationId }
}

export async function setFavourite(
  db: D1Database,
  userId: string,
  entryId: number,
  favourite: boolean,
): Promise<void> {
  const statement = favourite
    ? db
        .prepare(
          `INSERT OR IGNORE INTO favourites (user_id, catalog_entry_id, created_at)
           VALUES (?1, ?2, ?3)`,
        )
        .bind(userId, entryId, Date.now())
    : db
        .prepare(
          'DELETE FROM favourites WHERE user_id = ?1 AND catalog_entry_id = ?2',
        )
        .bind(userId, entryId)
  await statement.run()
}

export async function listFavouriteIds(
  db: D1Database,
  userId: string,
): Promise<number[]> {
  const { results } = await db
    .prepare(
      `SELECT catalog_entry_id AS id FROM favourites WHERE user_id = ?1
       ORDER BY created_at DESC LIMIT 1000`,
    )
    .bind(userId)
    .all<{ id: number }>()
  return results.map((row) => row.id)
}

export type PublishResult =
  | { ok: true }
  | {
      ok: false
      reason:
        | 'not-found'
        | 'forbidden'
        | 'not-a-share-link'
        | 'source-unavailable'
        | 'unreadable'
    }
  /** The xBloom recipe is not the same as the iteration. */
  | { ok: false; reason: 'mismatch'; xbloomRecipe: Recipe }

/**
 * Link an iteration to the xBloom recipe its author recreated from it. The
 * share link is fetched and compared, so a recipe typed in wrongly is caught
 * before it is shared further (unless the author insists with `force`).
 */
export async function publishIteration(
  db: D1Database,
  user: SessionUser,
  iterationId: string,
  input: { shareUrl: string; force: boolean },
  fetcher: typeof fetch = fetch,
): Promise<PublishResult> {
  const row = await db
    .prepare(
      `SELECT i.recipe, i.author_id, b.owner_id
       FROM iterations i JOIN branches b ON b.id = i.branch_id
       WHERE i.id = ?1`,
    )
    .bind(iterationId)
    .first<{
      recipe: string
      author_id: string | null
      owner_id: string | null
    }>()
  if (!row) return { ok: false, reason: 'not-found' }
  if (row.owner_id !== user.id || row.author_id !== user.id) {
    return { ok: false, reason: 'forbidden' }
  }

  const shareId = parseShareLink(input.shareUrl)
  if (!shareId) return { ok: false, reason: 'not-a-share-link' }
  const raw = await fetchShareRecord(shareId, fetcher)
  if (raw === null) return { ok: false, reason: 'source-unavailable' }
  const recipe = JSON.parse(row.recipe) as Recipe
  const mapped = mapShareRecord(raw, recipe.machine)
  if (!mapped.ok) return { ok: false, reason: 'unreadable' }

  const same = isEmptyDiff(
    diffRecipes(
      comparableRecipe(recipe),
      comparableRecipe(mapped.shared.recipe),
    ),
  )
  if (!same && !input.force) {
    return { ok: false, reason: 'mismatch', xbloomRecipe: mapped.shared.recipe }
  }

  await db
    .prepare(
      `UPDATE iterations SET published_share_url = ?2, published_recipe_id = ?3
       WHERE id = ?1`,
    )
    .bind(iterationId, input.shareUrl.trim(), mapped.shared.externalId)
    .run()
  return { ok: true }
}

export async function unpublishIteration(
  db: D1Database,
  user: SessionUser,
  iterationId: string,
): Promise<boolean> {
  const result = await db
    .prepare(
      `UPDATE iterations SET published_share_url = NULL, published_recipe_id = NULL
       WHERE id = ?1 AND author_id = ?2`,
    )
    .bind(iterationId, user.id)
    .run()
  return result.meta.changes > 0
}

/** Favourite (or un-favourite) one exact iteration. False if it is gone. */
export async function setIterationFavourite(
  db: D1Database,
  userId: string,
  iterationId: string,
  favourite: boolean,
): Promise<boolean> {
  if (!favourite) {
    await db
      .prepare(
        'DELETE FROM iteration_favourites WHERE user_id = ?1 AND iteration_id = ?2',
      )
      .bind(userId, iterationId)
      .run()
    return true
  }
  const result = await db
    .prepare(
      `INSERT OR IGNORE INTO iteration_favourites (user_id, iteration_id, created_at)
       SELECT ?1, id, ?3 FROM iterations WHERE id = ?2`,
    )
    .bind(userId, iterationId, Date.now())
    .run()
  if (result.meta.changes > 0) return true
  // Nothing inserted: either already a favourite, or no such iteration.
  const exists = await db
    .prepare('SELECT 1 AS found FROM iterations WHERE id = ?1')
    .bind(iterationId)
    .first<{ found: number }>()
  return !!exists
}

/** The user's favourite iterations, most recently added first. */
export async function listFavouriteIterations(
  db: D1Database,
  userId: string,
): Promise<FavouriteIteration[]> {
  const { results } = await db
    .prepare(
      `SELECT i.id AS iterationId, b.id AS branchId, b.title AS branchTitle,
         i.author_name AS authorName,
         (SELECT count(*) FROM iterations o
          WHERE o.branch_id = i.branch_id AND o.id <= i.id) AS number
       FROM iteration_favourites f
       JOIN iterations i ON i.id = f.iteration_id
       JOIN branches b ON b.id = i.branch_id
       WHERE f.user_id = ?1 ORDER BY f.created_at DESC LIMIT 200`,
    )
    .bind(userId)
    .all<FavouriteIteration>()
  return results
}

export type DeleteBranchResult =
  | {
      ok: true
      /** Photos to remove from storage: the recipe's and its brews'. */
      photoKeys: string[]
      /** The shared coffee that went with it, when this was its only recipe. */
      brewableId: string | null
      brewableDeleted: boolean
    }
  | {
      ok: false
      reason:
        | 'not-found'
        | 'forbidden'
        /** It has been changed since it was made: there is history to keep. */
        | 'has-iterations'
        | 'has-brews'
        /** Someone made a recipe from it. */
        | 'has-remixes'
        /** Someone else keeps it as a favourite. */
        | 'has-favourites'
    }

/**
 * Delete a recipe. Its owner can, while deleting it touches nothing else:
 * it still has only the iteration it was made with, nobody has logged a
 * brew of it, nobody has remixed it, and nobody else keeps it as a
 * favourite. A shared coffee whose only recipe this was goes with it.
 *
 * A null `userId` is an operator, who can delete any recipe: its brews go
 * with it, and remixes of it stay, no longer pointing at it.
 */
export async function deleteBranch(
  db: D1Database,
  userId: string | null,
  branchId: string,
): Promise<DeleteBranchResult> {
  const branch = await db
    .prepare(
      `SELECT owner_id, photo_key, brewable_id,
         (SELECT count(*) FROM iterations i WHERE i.branch_id = b.id) AS iterations,
         (SELECT count(*) FROM brews w WHERE w.branch_id = b.id) AS brews,
         (SELECT count(*) FROM branches f WHERE f.forked_from_iteration_id IN
           (SELECT id FROM iterations WHERE branch_id = b.id)) AS remixes,
         (SELECT count(*) FROM iteration_favourites v
          JOIN iterations i ON i.id = v.iteration_id
          WHERE i.branch_id = b.id AND v.user_id IS NOT ?2) AS favourites
       FROM branches b WHERE b.id = ?1`,
    )
    .bind(branchId, userId)
    .first<{
      owner_id: string | null
      photo_key: string | null
      brewable_id: string | null
      iterations: number
      brews: number
      remixes: number
      favourites: number
    }>()
  if (!branch) return { ok: false, reason: 'not-found' }
  if (userId !== null) {
    if (branch.owner_id !== userId) return { ok: false, reason: 'forbidden' }
    if (branch.iterations > 1) return { ok: false, reason: 'has-iterations' }
    if (branch.brews > 0) return { ok: false, reason: 'has-brews' }
    if (branch.remixes > 0) return { ok: false, reason: 'has-remixes' }
    if (branch.favourites > 0) return { ok: false, reason: 'has-favourites' }
  }

  const { results: brewPhotos } = await db
    .prepare(
      'SELECT photo_key FROM brews WHERE branch_id = ?1 AND photo_key IS NOT NULL',
    )
    .bind(branchId)
    .all<{ photo_key: string }>()
  const ofBranch = '(SELECT id FROM iterations WHERE branch_id = ?1)'
  await db.batch([
    db
      .prepare(
        `UPDATE branches SET forked_from_iteration_id = NULL
         WHERE forked_from_iteration_id IN ${ofBranch}`,
      )
      .bind(branchId),
    db
      .prepare(
        `DELETE FROM iteration_favourites WHERE iteration_id IN ${ofBranch}`,
      )
      .bind(branchId),
    // Likes and comments go with their brew.
    db.prepare('DELETE FROM brews WHERE branch_id = ?1').bind(branchId),
    db.prepare('DELETE FROM iterations WHERE branch_id = ?1').bind(branchId),
    db.prepare('DELETE FROM branches WHERE id = ?1').bind(branchId),
  ])

  // A shared coffee with no recipe left has nothing to show.
  let brewableDeleted = false
  if (branch.brewable_id) {
    const left = await db
      .prepare('SELECT count(*) AS n FROM branches WHERE brewable_id = ?1')
      .bind(branch.brewable_id)
      .first<{ n: number }>()
    if (left?.n === 0) {
      await db.batch([
        db
          .prepare('DELETE FROM brewable_aliases WHERE brewable_id = ?1')
          .bind(branch.brewable_id),
        db
          .prepare('DELETE FROM brewable_redirects WHERE to_id = ?1')
          .bind(branch.brewable_id),
        db
          .prepare('DELETE FROM brewable_changes WHERE brewable_id = ?1')
          .bind(branch.brewable_id),
        db
          .prepare('DELETE FROM brewables WHERE id = ?1')
          .bind(branch.brewable_id),
      ])
      brewableDeleted = true
    }
  }
  return {
    ok: true,
    photoKeys: [
      ...(branch.photo_key ? [branch.photo_key] : []),
      ...brewPhotos.map((row) => row.photo_key),
    ],
    brewableId: branch.brewable_id,
    brewableDeleted,
  }
}
