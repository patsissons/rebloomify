import {
  brewableKey,
  brewableLabel,
  coffeeSchema,
  comparableRecipe,
  diffRecipes,
  isEmptyDiff,
  mapShareRecord,
  parseShareLink,
  REBLOOM_SOURCE_ID,
  type Brewable,
  type Coffee,
  type CreateIteration,
  type FavouriteIteration,
  type IngestFailure,
  type Iteration,
  type Machine,
  type MutationBlock,
  type Recipe,
  type RecipeDetail,
  type RecipePreview,
  type ShareLinkPreview,
  type UpdateIteration,
  normalizeRecipeCode,
} from '@rebloomify/core'
import type { SessionUser } from '../auth/sessions'
import {
  brewableEditBlock,
  cropPreviewKey,
  findOrCreateBrewable,
  getBrewable,
} from '../brewables/store'
import { syncBrewableEntry } from '../catalog/reblooms'
import { recipeCode, ulid } from '../lib/id'
import { fetchShareRecord } from './share'

/**
 * Recipes. Every recipe is an iteration: a brewable's first recipe is its
 * root, and every other is based on exactly one other iteration of the
 * same brewable. A "branch" is only where two iterations share a base.
 *
 * Who may change what:
 * - An iteration is owned by its author. They can change or delete it
 *   until someone else has brewed it, or owns or has brewed an iteration
 *   that descends from it.
 * - Deleting takes everything based on it along (all of it the owner's
 *   own, by the rule above). Deleting a root deletes its brewable.
 * - A recipe stored from xBloom is xBloom's: it is never changed, though
 *   whoever stored it owns it and can delete it under the same rule.
 */

interface IterationRow {
  id: string
  code: string | null
  brewable_id: string
  parent_id: string | null
  author_id: string | null
  author_name: string
  name: string
  message: string
  recipe: string
  catalog_entry_id: number | null
  source_recipe_id: string | null
  source_url: string | null
  created_at: number
  updated_at: number
  published_share_url: string | null
  hub_url: string | null
  favourite_count: number
  brew_count: number
  brew_rating: number | null
  coffee_name: string
  coffee_roaster: string | null
  coffee_kind: 'coffee' | 'tea'
  coffee_photo: string | null
}

const toIteration = (row: IterationRow): Iteration => ({
  id: row.id,
  code: row.code ?? '',
  brewableId: row.brewable_id,
  baseId: row.parent_id,
  ownerId: row.author_id,
  authorName: row.author_name,
  name: row.name,
  message: row.message,
  recipe: JSON.parse(row.recipe) as Recipe,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  imported: row.source_recipe_id !== null,
  sourceUrl: row.source_url,
  catalogEntryId: row.catalog_entry_id,
  favourites: row.favourite_count,
  brews: row.brew_count,
  rating: row.brew_rating,
  published: row.published_share_url
    ? { shareUrl: row.published_share_url, hubUrl: row.hub_url }
    : null,
  coffee: {
    id: row.brewable_id,
    name: row.coffee_name,
    roaster: row.coffee_roaster,
    kind: row.coffee_kind,
    photoUrl: row.coffee_photo ? `/api/media/${row.coffee_photo}` : null,
  },
})

/**
 * An iteration with its brewable in brief and its counts. `hub_url` is the
 * hub page of the xBloom recipe it was published as, once the catalogue
 * sync has picked that up.
 */
const ITERATION_SELECT = `
  SELECT i.*, c.name AS coffee_name, c.roaster AS coffee_roaster,
    c.kind AS coffee_kind, c.photo_key AS coffee_photo,
    (SELECT ce.source_url FROM catalog_entries ce
     WHERE ce.recipe_id = i.published_recipe_id LIMIT 1) AS hub_url,
    (SELECT count(*) FROM iteration_favourites f
     WHERE f.iteration_id = i.id) AS favourite_count,
    (SELECT count(*) FROM brews w WHERE w.iteration_id = i.id) AS brew_count,
    (SELECT avg(w.rating) FROM brews w
     WHERE w.iteration_id = i.id) AS brew_rating
  FROM iterations i JOIN brewables c ON c.id = i.brewable_id`

/** A brewable's stored images: its photo and the cropped copy of it. */
const photoAndPreview = (row: {
  photo_key: string | null
  photo_crop: string | null
}) =>
  [row.photo_key, cropPreviewKey(row.photo_crop)].filter(
    (key): key is string => !!key,
  )

/** An iteration and everything that descends from it. `?1` is its id. */
const SUBTREE = `WITH RECURSIVE tree(id) AS (
    SELECT id FROM iterations WHERE id = ?1
    UNION ALL
    SELECT i.id FROM iterations i JOIN tree t ON i.parent_id = t.id
  )`

export async function getIteration(
  db: D1Database,
  id: string,
): Promise<Iteration | null> {
  const row = await db
    .prepare(`${ITERATION_SELECT} WHERE i.id = ?1`)
    .bind(id)
    .first<IterationRow>()
  return row ? toIteration(row) : null
}

/** Every recipe for a brewable, oldest first (so the root comes first). */
export async function listIterationsForBrewable(
  db: D1Database,
  brewableId: string,
): Promise<Iteration[]> {
  const { results } = await db
    .prepare(
      `${ITERATION_SELECT} WHERE i.brewable_id = ?1 ORDER BY i.id LIMIT 500`,
    )
    .bind(brewableId)
    .all<IterationRow>()
  return results.map(toIteration)
}

/** A person's own recipes, most recently changed first. */
export async function listIterationsForUser(
  db: D1Database,
  userId: string,
): Promise<Iteration[]> {
  const { results } = await db
    .prepare(
      `${ITERATION_SELECT} WHERE i.author_id = ?1
       ORDER BY i.updated_at DESC, i.id DESC LIMIT 100`,
    )
    .bind(userId)
    .all<IterationRow>()
  return results.map(toIteration)
}

/**
 * Recipes matching the typed text: every word has to appear in the
 * recipe's name, its author's name, or its coffee's name or roaster. The
 * most brewed and most recently changed come first. With nothing typed,
 * that same order over every recipe.
 *
 * Coffee and roaster names also match without accents or punctuation (the
 * brewable's keys); recipe and people's names match as written.
 */
export async function searchIterations(
  db: D1Database,
  text: string,
  limit = 30,
): Promise<Iteration[]> {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6)
  const like = (word: string) => `%${word.replace(/[\\%_]/g, '\\$&')}%`
  const where = words
    .map((_, index) => {
      const raw = `?${index * 2 + 1} ESCAPE '\\'`
      const key = `?${index * 2 + 2} ESCAPE '\\'`
      return `(lower(i.name) LIKE ${raw}
        OR lower(i.author_name) LIKE ${raw}
        OR lower(c.name) LIKE ${raw}
        OR lower(coalesce(c.roaster, '')) LIKE ${raw}
        OR c.name_key LIKE ${key}
        OR c.roaster_key LIKE ${key})`
    })
    .join(' AND ')
  // A recipe code typed in full finds exactly that recipe.
  const code = normalizeRecipeCode(text)
  if (code) {
    const row = await db
      .prepare(`${ITERATION_SELECT} WHERE i.code = ?1`)
      .bind(code)
      .first<IterationRow>()
    if (row) return [toIteration(row)]
  }
  const { results } = await db
    .prepare(
      `${ITERATION_SELECT} ${where ? `WHERE ${where}` : ''}
       ORDER BY brew_count DESC, i.updated_at DESC, i.id DESC
       LIMIT ${Math.min(limit, 100)}`,
    )
    .bind(
      ...words.flatMap((word) => [
        like(word),
        // A word that is only punctuation has no key; fall back to itself.
        like(brewableKey(word) || word),
      ]),
    )
    .all<IterationRow>()
  return results.map(toIteration)
}

interface Ownership {
  author_id: string | null
  source_recipe_id: string | null
  /** Whether someone else owns or has brewed it or anything based on it. */
  others: number
}

/**
 * Who owns an iteration, whether it came from xBloom, and whether anyone
 * but `userId` depends on it: has brewed it, or owns or has brewed an
 * iteration that descends from it.
 */
async function ownership(
  db: D1Database,
  iterationId: string,
  userId: string | null,
): Promise<Ownership | null> {
  const row = await db
    .prepare(
      `${SUBTREE}
       SELECT i.author_id, i.source_recipe_id,
         (EXISTS (SELECT 1 FROM iterations d JOIN tree t ON t.id = d.id
                  WHERE d.id <> ?1 AND d.author_id IS NOT NULL
                    AND d.author_id IS NOT ?2)
          OR EXISTS (SELECT 1 FROM brews w JOIN tree t ON t.id = w.iteration_id
                     WHERE w.user_id IS NOT ?2)) AS others
       FROM iterations i WHERE i.id = ?1`,
    )
    .bind(iterationId, userId)
    .first<Ownership>()
  return row ?? null
}

/** Why `userId` cannot change this recipe, or null if they can. */
const editBlock = (row: Ownership, userId: string | null): MutationBlock =>
  userId === null || row.author_id !== userId
    ? 'forbidden'
    : row.source_recipe_id !== null
      ? 'imported'
      : row.others
        ? 'others-depend'
        : null

/** Why `userId` cannot delete this recipe, or null if they can. */
const deleteBlock = (row: Ownership, userId: string | null): MutationBlock =>
  userId === null || row.author_id !== userId
    ? 'forbidden'
    : row.others
      ? 'others-depend'
      : null

/** A recipe's own page: it, its brewable, where it came from, what followed. */
/**
 * The id of the recipe an address names: an id is itself, and a recipe
 * code (however it was typed) is the recipe that has it. Ids are 26
 * characters and codes 8, so one is never taken for the other.
 */
export async function iterationIdFor(
  db: D1Database,
  ref: string,
): Promise<string> {
  const code = normalizeRecipeCode(ref)
  if (!code) return ref
  const row = await db
    .prepare('SELECT id FROM iterations WHERE code = ?1')
    .bind(code)
    .first<{ id: string }>()
  return row?.id ?? ref
}

export async function getRecipeDetail(
  db: D1Database,
  ref: string,
  viewerId: string | null,
): Promise<RecipeDetail | null> {
  const iteration = await getIteration(db, await iterationIdFor(db, ref))
  if (!iteration) return null
  const id = iteration.id
  const [brewable, lineage, children, owned] = await Promise.all([
    getBrewable(db, iteration.brewableId),
    db
      .prepare(
        // From this iteration up through each base to the root. The depth
        // guard stops a loop that bad data could otherwise cause.
        `WITH RECURSIVE up(id, depth) AS (
           SELECT ?1, 0
           UNION ALL
           SELECT p.parent_id, up.depth + 1 FROM iterations p
           JOIN up ON p.id = up.id
           WHERE p.parent_id IS NOT NULL AND up.depth < 200
         )
         ${ITERATION_SELECT} JOIN up ON up.id = i.id ORDER BY up.depth DESC`,
      )
      .bind(id)
      .all<IterationRow>(),
    db
      .prepare(
        `${ITERATION_SELECT} WHERE i.parent_id = ?1
         ORDER BY i.id DESC LIMIT 100`,
      )
      .bind(id)
      .all<IterationRow>(),
    ownership(db, id, viewerId),
  ])
  if (!brewable || !owned) return null
  return {
    iteration,
    brewable,
    lineage: lineage.results.map(toIteration),
    children: children.results.map(toIteration),
    editBlock: editBlock(owned, viewerId),
    deleteBlock: deleteBlock(owned, viewerId),
    brewableEditBlock: viewerId
      ? brewableEditBlock(
          {
            created_by: brewable.createdBy,
            imported: brewable.imported ? 1 : 0,
          },
          viewerId,
        )
      : 'forbidden',
  }
}

/** The root recipe of a brewable. */
async function rootOf(db: D1Database, brewableId: string) {
  const row = await db
    .prepare(
      'SELECT id FROM iterations WHERE brewable_id = ?1 AND parent_id IS NULL',
    )
    .bind(brewableId)
    .first<{ id: string }>()
  return row?.id ?? null
}

/**
 * Insert one iteration. With `baseId` null it is a root, which a brewable
 * can have only one of: if another root got there first, this one is
 * based on it instead.
 */
async function insertIteration(
  db: D1Database,
  values: {
    brewableId: string
    baseId: string | null
    authorId: string | null
    authorName: string
    name: string
    message: string
    recipe: Recipe
    catalogEntryId?: number | null
    sourceRecipeId?: string | null
    sourceUrl?: string | null
  },
): Promise<string> {
  const now = Date.now()
  const id = ulid(now)
  const run = (baseId: string | null) =>
    db
      .prepare(
        `INSERT INTO iterations (id, brewable_id, parent_id, author_id,
           author_name, name, message, recipe, catalog_entry_id,
           source_recipe_id, source_url, created_at, updated_at, code)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12,
           ?13)`,
      )
      .bind(
        id,
        values.brewableId,
        baseId,
        values.authorId,
        values.authorName,
        values.name,
        values.message,
        JSON.stringify(values.recipe),
        values.catalogEntryId ?? null,
        values.sourceRecipeId ?? null,
        values.sourceUrl ?? null,
        now,
        recipeCode(),
      )
      .run()
  // A code is random, so once in a very long while it is already taken:
  // try again with another.
  const insert = async (baseId: string | null) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await run(baseId)
      } catch (error) {
        if (attempt >= 4 || !String(error).includes('iterations.code')) {
          throw error
        }
      }
    }
  }
  if (values.baseId !== null) {
    await insert(values.baseId)
    return id
  }
  try {
    await insert(null)
  } catch (error) {
    const root = await rootOf(db, values.brewableId)
    if (!root) throw error
    await insert(root)
  }
  return id
}

export type CreateResult =
  | { ok: true; iterationId: string; brewableId: string }
  | {
      ok: false
      reason:
        /** The base recipe or brewable asked for is not there. */
        | 'not-found'
        /** A recipe for a new coffee needs the coffee's name. */
        | 'coffee-required'
    }

/**
 * Save a recipe (see `createIterationSchema`): an iteration based on a
 * stored one, a new iteration for a brewable (based on its root), or a
 * recipe for a coffee by name. A coffee that is not here yet becomes a
 * brewable owned by `user`, with this as its root; for one that is, this
 * is based on its root.
 */
export async function createIteration(
  db: D1Database,
  user: SessionUser,
  input: Omit<CreateIteration, 'fromEntryId' | 'fromShareUrl'>,
): Promise<CreateResult> {
  let brewableId: string
  let baseId: string | null
  let listNew = false
  if (input.baseId) {
    const base = await db
      .prepare('SELECT brewable_id FROM iterations WHERE id = ?1')
      .bind(input.baseId)
      .first<{ brewable_id: string }>()
    if (!base) return { ok: false, reason: 'not-found' }
    brewableId = base.brewable_id
    baseId = input.baseId
  } else if (input.brewableId) {
    const root = await rootOf(db, input.brewableId)
    if (!root) return { ok: false, reason: 'not-found' }
    brewableId = input.brewableId
    baseId = root
  } else {
    const name = input.coffee?.name?.trim()
    if (!name || !brewableKey(name)) {
      return { ok: false, reason: 'coffee-required' }
    }
    const found = await findOrCreateBrewable(
      db,
      {
        ...input.coffee,
        name,
        kind: input.recipe.cupType === 'tea' ? 'tea' : 'coffee',
      },
      user.id,
    )
    brewableId = found.id
    baseId = found.created ? null : await rootOf(db, found.id)
    listNew = found.created
  }
  const iterationId = await insertIteration(db, {
    brewableId,
    baseId,
    authorId: user.id,
    authorName: user.name,
    name: input.name,
    message: input.message,
    recipe: input.recipe,
  })
  // A new coffee is listed in the catalogue, next to xBloom's recipes.
  if (listNew) await syncBrewableEntry(db, brewableId)
  return { ok: true, iterationId, brewableId }
}

export type UpdateResult =
  | { ok: true }
  | { ok: false; reason: 'not-found' | Exclude<MutationBlock, null> }

/** Change your own recipe in place, while nobody else depends on it. */
export async function updateIteration(
  db: D1Database,
  user: SessionUser,
  id: string,
  input: UpdateIteration,
): Promise<UpdateResult> {
  const owned = await ownership(db, id, user.id)
  if (!owned) return { ok: false, reason: 'not-found' }
  const block = editBlock(owned, user.id)
  if (block) return { ok: false, reason: block }
  await db
    .prepare(
      `UPDATE iterations SET name = coalesce(?2, name),
         message = coalesce(?3, message), recipe = coalesce(?4, recipe),
         updated_at = ?5
       WHERE id = ?1`,
    )
    .bind(
      id,
      input.name ?? null,
      input.message ?? null,
      input.recipe ? JSON.stringify(input.recipe) : null,
      Date.now(),
    )
    .run()
  return { ok: true }
}

export type DeleteResult =
  | {
      ok: true
      /** Photos to remove from storage. */
      photoKeys: string[]
      brewableId: string
      /** True when the recipe was the root, so its brewable went with it. */
      brewableDeleted: boolean
      /** How many recipes went: this one and everything based on it. */
      deleted: number
    }
  | { ok: false; reason: 'not-found' | Exclude<MutationBlock, null> }

/**
 * Delete a recipe and everything based on it. Its owner can while nobody
 * else depends on it. Deleting a brewable's root deletes the brewable.
 *
 * A null `userId` is an operator, who can delete any recipe: brews of it
 * and of what was based on it go too, whoever logged them.
 */
export async function deleteIteration(
  db: D1Database,
  userId: string | null,
  id: string,
): Promise<DeleteResult> {
  const owned = await ownership(db, id, userId)
  if (!owned) return { ok: false, reason: 'not-found' }
  if (userId !== null) {
    const block = deleteBlock(owned, userId)
    if (block) return { ok: false, reason: block }
  }
  const row = await db
    .prepare(
      `SELECT i.brewable_id, i.parent_id, c.photo_key, c.photo_crop
       FROM iterations i
       JOIN brewables c ON c.id = i.brewable_id WHERE i.id = ?1`,
    )
    .bind(id)
    .first<{
      brewable_id: string
      parent_id: string | null
      photo_key: string | null
      photo_crop: string | null
    }>()
  if (!row) return { ok: false, reason: 'not-found' }
  const isRoot = row.parent_id === null

  const [{ results: brewPhotos }, count] = await Promise.all([
    db
      .prepare(
        `${SUBTREE} SELECT w.photo_key FROM brews w
         JOIN tree t ON t.id = w.iteration_id WHERE w.photo_key IS NOT NULL`,
      )
      .bind(id)
      .all<{ photo_key: string }>(),
    db
      .prepare(`${SUBTREE} SELECT count(*) AS n FROM tree`)
      .bind(id)
      .first<{ n: number }>(),
  ])
  const inTree = `(${SUBTREE} SELECT id FROM tree)`
  await db.batch([
    db
      .prepare(
        `DELETE FROM iteration_favourites WHERE iteration_id IN ${inTree}`,
      )
      .bind(id),
    // Likes and comments go with their brew.
    db.prepare(`DELETE FROM brews WHERE iteration_id IN ${inTree}`).bind(id),
    db.prepare(`DELETE FROM iterations WHERE id IN ${inTree}`).bind(id),
    // The root is the whole brewable: aliases, redirects and its change
    // log go with it.
    ...(isRoot
      ? [
          db
            .prepare('DELETE FROM brewables WHERE id = ?1')
            .bind(row.brewable_id),
        ]
      : []),
  ])
  // A brewable that is gone leaves the catalogue too.
  if (isRoot) await syncBrewableEntry(db, row.brewable_id)
  return {
    ok: true,
    photoKeys: [
      ...(isRoot ? photoAndPreview(row) : []),
      ...brewPhotos.map((photo) => photo.photo_key),
    ],
    brewableId: row.brewable_id,
    brewableDeleted: isRoot,
    deleted: count?.n ?? 1,
  }
}

/**
 * Why `userId` cannot delete a brewable, or null if they can: only its
 * owner may, while everything in it (every recipe, every brew) is theirs.
 */
export async function brewableDeleteBlock(
  db: D1Database,
  brewableId: string,
  userId: string | null,
): Promise<MutationBlock> {
  const row = await db
    .prepare(
      `SELECT c.created_by,
         (EXISTS (SELECT 1 FROM iterations i
                  WHERE i.brewable_id = c.id AND i.author_id IS NOT NULL
                    AND i.author_id IS NOT ?2)
          OR EXISTS (SELECT 1 FROM brews w
                     WHERE w.brewable_id = c.id AND w.user_id IS NOT ?2))
           AS others
       FROM brewables c WHERE c.id = ?1`,
    )
    .bind(brewableId, userId)
    .first<{ created_by: string | null; others: number }>()
  if (!row || userId === null || row.created_by !== userId) return 'forbidden'
  return row.others ? 'others-depend' : null
}

/**
 * Delete a brewable with every recipe for it. Its owner can while nobody
 * else has a recipe for it or has brewed one; an operator (`userId` null)
 * always can.
 */
export async function deleteBrewable(
  db: D1Database,
  userId: string | null,
  brewableId: string,
): Promise<DeleteResult> {
  const brewable = await db
    .prepare('SELECT photo_key, photo_crop FROM brewables WHERE id = ?1')
    .bind(brewableId)
    .first<{ photo_key: string | null; photo_crop: string | null }>()
  if (!brewable) return { ok: false, reason: 'not-found' }
  if (userId !== null) {
    const block = await brewableDeleteBlock(db, brewableId, userId)
    if (block) return { ok: false, reason: block }
  }
  const root = await rootOf(db, brewableId)
  if (root) return deleteIteration(db, null, root)
  // A brewable with no recipe at all (there should be none).
  await db.prepare('DELETE FROM brewables WHERE id = ?1').bind(brewableId).run()
  return {
    ok: true,
    photoKeys: photoAndPreview(brewable),
    brewableId,
    brewableDeleted: true,
    deleted: 0,
  }
}

export type IngestResult =
  | { ok: true; iterationId: string; brewableId: string }
  | { ok: false; reason: IngestFailure }

/** The iteration stored from an xBloom recipe, if it has been. */
async function storedIteration(
  db: D1Database,
  where: 'catalog_entry_id = ?1' | 'source_recipe_id = ?1',
  value: string | number,
): Promise<{ iterationId: string; brewableId: string } | null> {
  const row = await db
    .prepare(
      `SELECT id AS iterationId, brewable_id AS brewableId FROM iterations
       WHERE ${where} AND source_recipe_id IS NOT NULL ORDER BY id LIMIT 1`,
    )
    .bind(value)
    .first<{ iterationId: string; brewableId: string }>()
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
 * Load one recipe from its xBloom share link and store it, owned by the
 * person whose action stores it. Its coffee becomes a brewable (also
 * theirs, and marked as imported so its details stay xBloom's) with the
 * recipe as its root. If that coffee is here already, the recipe is an
 * iteration based on its root; a community recipe that names the official
 * recipe it relates to is based on that one.
 */
async function ingestShare(
  db: D1Database,
  user: SessionUser,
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

  const existing = await storedIteration(
    db,
    'source_recipe_id = ?1',
    shared.externalId,
  )
  if (existing) return { ok: true, ...existing }

  let brewableId: string | null = null
  let baseId: string | null = null
  let createdBrewable = false
  if (context.followRelated && shared.relatedOfficial) {
    // A related recipe that cannot be loaded just leaves this one unlinked.
    const related = await ensureStoredRecipe(
      db,
      user,
      shared.relatedOfficial,
      fetcher,
    )
    if (related?.ok) {
      // A community recipe for an official one is for the same coffee,
      // whatever it calls it.
      brewableId = related.brewableId
      baseId = related.iterationId
    }
  }
  if (!brewableId) {
    const found = await findOrCreateBrewable(
      db,
      {
        ...shared.coffee,
        // A recipe that names no coffee is filed under its own title.
        name: shared.coffee.name?.trim() || shared.title,
        kind: shared.recipe.cupType === 'tea' ? 'tea' : 'coffee',
      },
      user.id,
      { imported: true },
    )
    brewableId = found.id
    baseId = found.created ? null : await rootOf(db, found.id)
    createdBrewable = found.created
  }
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

  try {
    const iterationId = await insertIteration(db, {
      brewableId,
      baseId,
      authorId: user.id,
      authorName: shared.author ?? context.fallbackAuthor ?? 'Unknown',
      name: shared.title,
      message: 'As published on xBloom',
      recipe: shared.recipe,
      catalogEntryId,
      sourceRecipeId: shared.externalId,
      sourceUrl: context.sourceUrl ?? shareUrl,
    })
    // A recipe xBloom's catalogue does not list (a pasted link) is listed
    // as a coffee here; one it does list already stands for itself.
    if (createdBrewable) await syncBrewableEntry(db, brewableId)
    return { ok: true, iterationId, brewableId }
  } catch (error) {
    // Two people acting on the same recipe at once: the other one's copy.
    const stored = await storedIteration(
      db,
      'source_recipe_id = ?1',
      shared.externalId,
    )
    if (stored) return { ok: true, ...stored }
    throw error
  }
}

interface EntryRef {
  id: number
  source_id: string
  external_id: string
  title: string
  author: string
  machine: Machine | null
  share_url: string
  source_url: string
}

const ENTRY_REF =
  'SELECT id, source_id, external_id, title, author, machine, share_url, source_url FROM catalog_entries'

/**
 * The stored recipe a catalogue entry stands for, if it has one. An entry
 * for a coffee made on ReBloomify stands for that brewable's root.
 */
async function storedForEntry(db: D1Database, entry: EntryRef) {
  if (entry.source_id !== REBLOOM_SOURCE_ID) {
    return storedIteration(db, 'catalog_entry_id = ?1', entry.id)
  }
  const root = await rootOf(db, entry.external_id)
  return root ? { iterationId: root, brewableId: entry.external_id } : null
}

async function ingestEntry(
  db: D1Database,
  user: SessionUser,
  entry: EntryRef,
  followRelated: boolean,
  fetcher: typeof fetch,
): Promise<IngestResult> {
  const existing = await storedForEntry(db, entry)
  if (existing) return { ok: true, ...existing }
  // A coffee made here has nothing to fetch: without its root it is gone.
  if (entry.source_id === REBLOOM_SOURCE_ID) {
    return { ok: false, reason: 'not-found' }
  }
  return ingestShare(
    db,
    user,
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
async function ensureStoredRecipe(
  db: D1Database,
  user: SessionUser,
  related: { recipeId: string; shareUrl: string | null },
  fetcher: typeof fetch,
): Promise<IngestResult | null> {
  const existing = await storedIteration(
    db,
    'source_recipe_id = ?1',
    related.recipeId,
  )
  if (existing) return { ok: true, ...existing }
  const entry = await db
    .prepare(`${ENTRY_REF} WHERE recipe_id = ?1 LIMIT 1`)
    .bind(related.recipeId)
    .first<EntryRef>()
  if (entry) return ingestEntry(db, user, entry, false, fetcher)
  if (!related.shareUrl) return null
  return ingestShare(
    db,
    user,
    related.shareUrl,
    { followRelated: false },
    fetcher,
  )
}

/**
 * Make sure a catalogue recipe's full parameters are stored, fetching them
 * from xBloom the first time. Called when `user` favourites, brews, keeps
 * or iterates on it; they own what is stored.
 */
export async function ensureStoredEntry(
  db: D1Database,
  user: SessionUser,
  entryId: number,
  fetcher: typeof fetch = fetch,
): Promise<IngestResult> {
  const entry = await db
    .prepare(`${ENTRY_REF} WHERE id = ?1`)
    .bind(entryId)
    .first<EntryRef>()
  if (!entry) return { ok: false, reason: 'not-found' }
  return ingestEntry(db, user, entry, true, fetcher)
}

/**
 * Store the recipe behind an xBloom share link as it is (or find the copy
 * already stored). Called when `user` keeps, brews or iterates on it.
 */
export async function ensureStoredShareLink(
  db: D1Database,
  user: SessionUser,
  shareUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<IngestResult> {
  if (!parseShareLink(shareUrl)) {
    return { ok: false, reason: 'not-a-share-link' }
  }
  return ingestShare(
    db,
    user,
    shareUrl.trim(),
    { followRelated: true },
    fetcher,
  )
}

/** A brewable's details in the shape a recipe preview carries. */
const coffeeOf = (brewable: Brewable | null): Coffee =>
  coffeeSchema.parse({
    name: brewable?.name ?? null,
    origin: brewable?.origin ?? null,
    process: brewable?.process ?? null,
    varietal: brewable?.varietal ?? null,
    roast: brewable?.roast ?? null,
    flavor: brewable?.flavor ?? null,
    roaster: brewable?.roaster ?? null,
    roasterRegion: brewable?.roasterRegion ?? null,
    pageUrl: brewable?.pageUrl ?? null,
  })

export type PreviewResult =
  { ok: true; preview: RecipePreview } | { ok: false; reason: IngestFailure }

/**
 * A catalogue recipe's parameters for viewing or the editor, without
 * storing anything: the stored copy if there is one, otherwise fetched
 * from xBloom just for this request.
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

  const existing = await storedForEntry(db, entry)
  const stored = existing ? await getIteration(db, existing.iterationId) : null
  if (existing && stored) {
    return {
      ok: true,
      preview: {
        entryId: entry.id,
        title: entry.title,
        authorName: stored.authorName,
        recipe: stored.recipe,
        coffee: coffeeOf(await getBrewable(db, existing.brewableId)),
        existing: { iterationId: existing.iterationId },
      },
    }
  }

  if (entry.source_id === REBLOOM_SOURCE_ID) {
    return { ok: false, reason: 'not-found' }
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
 * The recipe behind a pasted xBloom share link, for the editor. Stores
 * nothing; if the recipe is already stored, that copy is pointed at.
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
  const existing = await storedIteration(
    db,
    'source_recipe_id = ?1',
    shared.externalId,
  )
  return {
    ok: true,
    preview: {
      shareUrl: shareUrl.trim(),
      title: shared.title,
      authorName: shared.author ?? 'Unknown',
      recipe: shared.recipe,
      coffee: coffeeSchema.parse(shared.coffee),
      existing: existing ? { iterationId: existing.iterationId } : null,
    },
  }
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
 * Link an iteration to the xBloom recipe its owner recreated from it. The
 * share link is fetched and compared, so a recipe typed in wrongly is caught
 * before it is shared further (unless the owner insists with `force`).
 */
export async function publishIteration(
  db: D1Database,
  user: SessionUser,
  iterationId: string,
  input: { shareUrl: string; force: boolean },
  fetcher: typeof fetch = fetch,
): Promise<PublishResult> {
  const row = await db
    .prepare('SELECT recipe, author_id FROM iterations WHERE id = ?1')
    .bind(iterationId)
    .first<{ recipe: string; author_id: string | null }>()
  if (!row) return { ok: false, reason: 'not-found' }
  if (row.author_id !== user.id) return { ok: false, reason: 'forbidden' }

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
      `SELECT i.id AS iterationId, i.name, i.parent_id IS NULL AS root,
         i.author_name AS authorName, c.name AS coffee, c.roaster
       FROM iteration_favourites f
       JOIN iterations i ON i.id = f.iteration_id
       JOIN brewables c ON c.id = i.brewable_id
       WHERE f.user_id = ?1 ORDER BY f.created_at DESC LIMIT 200`,
    )
    .bind(userId)
    .all<{
      iterationId: string
      name: string
      root: number
      authorName: string
      coffee: string
      roaster: string | null
    }>()
  return results.map((row) => ({
    iterationId: row.iterationId,
    name: row.name,
    root: row.root === 1,
    authorName: row.authorName,
    brewableLabel: brewableLabel({ name: row.coffee, roaster: row.roaster }),
  }))
}
