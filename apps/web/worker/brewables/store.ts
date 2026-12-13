import {
  parsePhotoCrop,
  brewableKey,
  isPageUrl,
  type Coffee,
  type Brewable,
  type BrewableChange,
  type EditBrewable,
} from '@rebloomify/core'
import { syncBrewableEntry } from '../catalog/reblooms'
import { ulid } from '../lib/id'

/**
 * Brewables: coffees and teas. Each has an owner (who created it), exactly
 * one root recipe, and every other recipe for it based on another of its
 * recipes. See `worker/recipes/store.ts` for the recipes themselves.
 *
 * What is known about one when it is created.
 */
export type BrewableFacts = Partial<
  Pick<
    Coffee,
    | 'name'
    | 'roaster'
    | 'roasterRegion'
    | 'origin'
    | 'process'
    | 'varietal'
    | 'roast'
    | 'flavor'
    | 'pageUrl'
  >
> & {
  /** Set from the recipe: tea recipes make tea records. */
  kind?: 'coffee' | 'tea'
}

/** Only a public https address is kept as a coffee's page. */
const usablePage = (value: string | null | undefined) =>
  value && isPageUrl(value.trim()) ? value.trim() : null

interface BrewableRow {
  id: string
  name: string
  roaster: string | null
  roaster_region: string | null
  origin: string | null
  process: string | null
  varietal: string | null
  roast: number | null
  page_url: string | null
  flavor: string | null
  photo_key: string | null
  photo_crop: string | null
  imported: number
  root_iteration_id: string | null
  kind: 'coffee' | 'tea'
  recipes: number
  brews: number
  rating: number | null
  created_by: string | null
  created_by_name: string | null
}

const mediaUrl = (key: string | null) => (key ? `/api/media/${key}` : null)

/**
 * Where the cropped copy of a photo is kept, if one has been made. It is
 * recorded inside the stored crop (`preview`), so it goes wherever the
 * crop goes and is forgotten whenever the crop changes.
 */
export function cropPreviewKey(stored: string | null | undefined) {
  if (!stored) return null
  try {
    const preview = (JSON.parse(stored) as { preview?: unknown }).preview
    return typeof preview === 'string' && preview ? preview : null
  } catch {
    return null
  }
}

/** Coffee columns plus how many recipes and brews hang from it. */
const BREWABLE_SELECT = `
  SELECT c.id, c.name, c.roaster, c.roaster_region, c.origin, c.process,
    c.varietal, c.roast, c.page_url, c.flavor, c.photo_key, c.photo_crop, c.imported,
    c.kind, c.created_by,
    (SELECT u.name FROM users u WHERE u.id = c.created_by) AS created_by_name,
    (SELECT i.id FROM iterations i
     WHERE i.brewable_id = c.id AND i.parent_id IS NULL) AS root_iteration_id,
    (SELECT count(*) FROM iterations i WHERE i.brewable_id = c.id) AS recipes,
    (SELECT count(*) FROM brews w WHERE w.brewable_id = c.id) AS brews,
    (SELECT avg(w.rating) FROM brews w WHERE w.brewable_id = c.id) AS rating
  FROM brewables c`

const toBrewable = (row: BrewableRow): Brewable => ({
  id: row.id,
  name: row.name,
  roaster: row.roaster,
  roasterRegion: row.roaster_region,
  origin: row.origin,
  process: row.process,
  varietal: row.varietal,
  roast: row.roast,
  kind: row.kind,
  recipes: row.recipes,
  brews: row.brews,
  rating: row.rating,
  pageUrl: row.page_url,
  flavor: row.flavor,
  photoUrl: row.photo_key ? `/api/media/${row.photo_key}` : null,
  photoCrop: row.photo_key ? parsePhotoCrop(row.photo_crop) : null,
  photoPreviewUrl: mediaUrl(
    row.photo_key ? cropPreviewKey(row.photo_crop) : null,
  ),
  imported: row.imported === 1,
  rootIterationId: row.root_iteration_id,
  createdBy: row.created_by,
  createdByName: row.created_by_name,
})

export async function getBrewable(
  db: D1Database,
  id: string,
): Promise<Brewable | null> {
  const row = await db
    .prepare(`${BREWABLE_SELECT} WHERE c.id = ?1`)
    .bind(id)
    .first<BrewableRow>()
  return row ? toBrewable(row) : null
}

/**
 * Coffees whose name, roaster or growing region contains every word typed,
 * the ones with the most recipes first. With nothing typed, the most-used
 * coffees.
 */
export async function searchBrewables(
  db: D1Database,
  text: string,
  limit = 30,
): Promise<Brewable[]> {
  const words = brewableKey(text).split(' ').filter(Boolean).slice(0, 6)
  const where = words
    .map(
      (_, index) =>
        `(c.name_key LIKE ?${index + 1} OR c.roaster_key LIKE ?${index + 1}
          OR lower(coalesce(c.origin, '')) LIKE ?${index + 1})`,
    )
    .join(' AND ')
  const { results } = await db
    .prepare(
      `${BREWABLE_SELECT} ${where ? `WHERE ${where}` : ''}
       ORDER BY recipes DESC, c.name_key LIMIT ${Math.min(limit, 100)}`,
    )
    .bind(...words.map((word) => `%${word}%`))
    .all<BrewableRow>()
  return results.map(toBrewable)
}

/**
 * Coffees that a name (and roaster) read from a bag most likely mean: the
 * one with exactly that name and roaster first (under any spelling it has
 * had), then others whose name or roaster contains every word of the name.
 */
export async function matchBrewables(
  db: D1Database,
  name: string,
  roaster: string | null,
  limit = 3,
): Promise<Brewable[]> {
  const nameKey = brewableKey(name)
  if (!nameKey) return []
  const exact = await db
    .prepare(
      `SELECT id FROM brewables WHERE name_key = ?1 AND roaster_key = ?2
       UNION ALL
       SELECT brewable_id FROM brewable_aliases
       WHERE name_key = ?1 AND roaster_key = ?2
       LIMIT 1`,
    )
    .bind(nameKey, brewableKey(roaster))
    .first<{ id: string }>()
  const first = exact ? await getBrewable(db, exact.id) : null
  const similar = await searchBrewables(db, name, limit + 1)
  return [
    ...(first ? [first] : []),
    ...similar.filter((brewable) => brewable.id !== first?.id),
  ].slice(0, limit)
}

/**
 * The brewable for a coffee: the one with this name and roaster (under any
 * spelling it has had), or a new one owned by `ownerId`. Two spellings
 * that normalise the same are the same coffee. `created` says which.
 */
export async function findOrCreateBrewable(
  db: D1Database,
  facts: BrewableFacts & { name: string },
  ownerId: string | null,
  options: { imported?: boolean } = {},
): Promise<{ id: string; created: boolean }> {
  const nameKey = brewableKey(facts.name)
  const roasterKey = brewableKey(facts.roaster)
  const find = () =>
    db
      .prepare(
        // A spelling that was corrected, or belonged to a coffee since
        // merged into another, leads to the record that replaced it.
        `SELECT id FROM brewables WHERE name_key = ?1 AND roaster_key = ?2
         UNION ALL
         SELECT brewable_id FROM brewable_aliases
         WHERE name_key = ?1 AND roaster_key = ?2
         LIMIT 1`,
      )
      .bind(nameKey, roasterKey)
      .first<{ id: string }>()
  const known = await find()
  if (known) return { id: known.id, created: false }
  const now = Date.now()
  const id = ulid(now)
  const result = await db
    .prepare(
      `INSERT OR IGNORE INTO brewables (id, name, name_key, roaster,
         roaster_key, roaster_region, origin, process, varietal, roast,
         created_by, created_at, updated_at, kind, page_url, flavor, imported)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?13,
         ?14, ?15, ?16)`,
    )
    .bind(
      id,
      facts.name.trim(),
      nameKey,
      facts.roaster?.trim() || null,
      roasterKey,
      facts.roasterRegion ?? null,
      facts.origin ?? null,
      facts.process ?? null,
      facts.varietal ?? null,
      typeof facts.roast === 'number' &&
        Number.isInteger(facts.roast) &&
        facts.roast >= 1 &&
        facts.roast <= 5
        ? facts.roast
        : null,
      ownerId,
      now,
      facts.kind ?? 'coffee',
      usablePage(facts.pageUrl),
      facts.flavor?.trim() || null,
      options.imported ? 1 : 0,
    )
    .run()
  if (result.meta.changes > 0) return { id, created: true }
  // Someone else made it in the same moment.
  return { id: (await find())!.id, created: false }
}

/** The brewable a merged-away id now points to, if it was merged. */
export async function redirectedBrewableId(
  db: D1Database,
  id: string,
): Promise<string | null> {
  const row = await db
    .prepare('SELECT to_id FROM brewable_redirects WHERE from_id = ?1')
    .bind(id)
    .first<{ to_id: string }>()
  return row?.to_id ?? null
}

/** The whole stored record, as kept in the change log. */
interface StoredBrewable {
  id: string
  name: string
  name_key: string
  roaster: string | null
  roaster_key: string
  roaster_region: string | null
  origin: string | null
  process: string | null
  varietal: string | null
  roast: number | null
  /** Missing on records kept in the change log before the page was. */
  page_url?: string | null
  flavor?: string | null
  photo_key?: string | null
  photo_crop?: string | null
  imported?: number | null
  kind: 'coffee' | 'tea'
  created_by: string | null
  created_at: number
  updated_at: number
}

const storedBrewable = (db: D1Database, id: string) =>
  db
    .prepare('SELECT * FROM brewables WHERE id = ?1')
    .bind(id)
    .first<StoredBrewable>()

const editable = (row: StoredBrewable): EditBrewable => ({
  name: row.name,
  roaster: row.roaster,
  roasterRegion: row.roaster_region,
  origin: row.origin,
  process: row.process,
  varietal: row.varietal,
  roast: row.roast,
  pageUrl: row.page_url ?? null,
})

export type EditResult =
  | { ok: true }
  /** Not its owner's, or kept as xBloom published it. */
  | { ok: false; reason: 'not-found' | 'forbidden' | 'imported' }
  /** Another coffee already has that name and roaster. */
  | { ok: false; reason: 'duplicate'; brewableId: string }

/**
 * Why this person cannot change a brewable's details, or null if they
 * can: only its owner may, and one created from an xBloom recipe keeps
 * xBloom's details. An operator (`userId` null) always can.
 */
export function brewableEditBlock(
  row: { created_by: string | null; imported?: number | null },
  userId: string | null,
): 'forbidden' | 'imported' | null {
  if (userId === null) return null
  if (row.created_by !== userId) return 'forbidden'
  return row.imported ? 'imported' : null
}

/**
 * Change a brewable's details. Only its owner may; what it said before is
 * kept in the change log. The old name and roaster stay known as an alias,
 * so recipes that arrive under them still attach here.
 */
export async function editBrewable(
  db: D1Database,
  userId: string | null,
  id: string,
  input: EditBrewable,
): Promise<EditResult> {
  const row = await storedBrewable(db, id)
  if (!row) return { ok: false, reason: 'not-found' }
  const block = brewableEditBlock(row, userId)
  if (block) return { ok: false, reason: block }
  const nameKey = brewableKey(input.name)
  const roasterKey = brewableKey(input.roaster)
  if (!nameKey) return { ok: false, reason: 'not-found' }
  const renamed = nameKey !== row.name_key || roasterKey !== row.roaster_key
  if (renamed) {
    const other = await db
      .prepare(
        `SELECT id FROM brewables
         WHERE name_key = ?1 AND roaster_key = ?2 AND id != ?3`,
      )
      .bind(nameKey, roasterKey, id)
      .first<{ id: string }>()
    if (other) return { ok: false, reason: 'duplicate', brewableId: other.id }
  }
  const before = editable(row)
  const fields = (Object.keys(before) as (keyof EditBrewable)[]).filter(
    (key) => (before[key] ?? null) !== (input[key] ?? null),
  )
  if (fields.length === 0) return { ok: true }
  const now = Date.now()
  await db.batch([
    db
      .prepare(
        `UPDATE brewables SET name = ?2, name_key = ?3, roaster = ?4,
           roaster_key = ?5, roaster_region = ?6, origin = ?7, process = ?8,
           varietal = ?9, roast = ?10, updated_at = ?11, page_url = ?12
         WHERE id = ?1`,
      )
      .bind(
        id,
        input.name,
        nameKey,
        input.roaster,
        roasterKey,
        input.roasterRegion,
        input.origin,
        input.process,
        input.varietal,
        input.roast,
        now,
        input.pageUrl ?? null,
      ),
    // The new spelling is this coffee's own now, whatever it pointed to.
    db
      .prepare(
        'DELETE FROM brewable_aliases WHERE name_key = ?1 AND roaster_key = ?2',
      )
      .bind(nameKey, roasterKey),
    ...(renamed
      ? [
          db
            .prepare(
              `INSERT OR REPLACE INTO brewable_aliases
                 (name_key, roaster_key, brewable_id) VALUES (?1, ?2, ?3)`,
            )
            .bind(row.name_key, row.roaster_key, id),
        ]
      : []),
    db
      .prepare(
        `INSERT INTO brewable_changes
           (id, brewable_id, user_id, kind, before, fields, created_at)
         VALUES (?1, ?2, ?3, 'edit', ?4, ?5, ?6)`,
      )
      .bind(
        ulid(now),
        id,
        userId,
        JSON.stringify(before),
        JSON.stringify(fields),
        now,
      ),
  ])
  await syncBrewableEntry(db, id)
  return { ok: true }
}

export type MergeResult =
  | { ok: true }
  | {
      ok: false
      reason: 'not-found' | 'same' | 'kind-mismatch' | 'forbidden'
    }

/**
 * Merge one brewable into another: its recipes move to `intoId`, with its
 * root now based on `intoId`'s root (a brewable has one root), `intoId`
 * takes any details it was missing, and the merged record is removed. Its
 * page address and its spelling keep leading to `intoId`.
 *
 * Only the owner of one of the two can merge them. A null `userId` is an
 * operator, who can merge any two.
 */
export async function mergeBrewable(
  db: D1Database,
  userId: string | null,
  fromId: string,
  intoId: string,
): Promise<MergeResult> {
  if (fromId === intoId) return { ok: false, reason: 'same' }
  const [from, into] = await Promise.all([
    storedBrewable(db, fromId),
    storedBrewable(db, intoId),
  ])
  if (!from || !into) return { ok: false, reason: 'not-found' }
  if (from.kind !== into.kind) return { ok: false, reason: 'kind-mismatch' }
  if (
    userId !== null &&
    from.created_by !== userId &&
    into.created_by !== userId
  ) {
    return { ok: false, reason: 'forbidden' }
  }
  const root = (id: string) =>
    db
      .prepare(
        'SELECT id FROM iterations WHERE brewable_id = ?1 AND parent_id IS NULL',
      )
      .bind(id)
      .first<{ id: string }>()
  const [fromRoot, intoRoot] = await Promise.all([root(fromId), root(intoId)])
  const now = Date.now()
  await db.batch([
    // The merged coffee's root is no longer a root: it hangs from the
    // other's. Done before the move so there is never a second root.
    ...(fromRoot && intoRoot
      ? [
          db
            .prepare('UPDATE iterations SET parent_id = ?2 WHERE id = ?1')
            .bind(fromRoot.id, intoRoot.id),
        ]
      : []),
    db
      .prepare('UPDATE iterations SET brewable_id = ?2 WHERE brewable_id = ?1')
      .bind(fromId, intoId),
    db
      .prepare('UPDATE brews SET brewable_id = ?2 WHERE brewable_id = ?1')
      .bind(fromId, intoId),
    db
      .prepare(
        `UPDATE brewables SET
           roaster_region = coalesce(roaster_region, ?2),
           origin = coalesce(origin, ?3),
           process = coalesce(process, ?4),
           varietal = coalesce(varietal, ?5),
           roast = coalesce(roast, ?6),
           updated_at = ?7,
           page_url = coalesce(page_url, ?8),
           flavor = coalesce(flavor, ?9),
           -- A photo that comes across brings its crop with it.
           photo_crop = CASE WHEN photo_key IS NULL THEN ?11 ELSE photo_crop END,
           photo_key = coalesce(photo_key, ?10)
         WHERE id = ?1`,
      )
      .bind(
        intoId,
        from.roaster_region,
        from.origin,
        from.process,
        from.varietal,
        from.roast,
        now,
        from.page_url ?? null,
        from.flavor ?? null,
        from.photo_key ?? null,
        from.photo_crop ?? null,
      ),
    // Everything that led to the merged coffee now leads to the other one.
    db
      .prepare(
        'UPDATE brewable_aliases SET brewable_id = ?2 WHERE brewable_id = ?1',
      )
      .bind(fromId, intoId),
    db
      .prepare('UPDATE brewable_redirects SET to_id = ?2 WHERE to_id = ?1')
      .bind(fromId, intoId),
    db
      .prepare(
        'UPDATE brewable_changes SET brewable_id = ?2 WHERE brewable_id = ?1',
      )
      .bind(fromId, intoId),
    db.prepare('DELETE FROM brewables WHERE id = ?1').bind(fromId),
    db
      .prepare(
        `INSERT OR REPLACE INTO brewable_aliases
           (name_key, roaster_key, brewable_id) VALUES (?1, ?2, ?3)`,
      )
      .bind(from.name_key, from.roaster_key, intoId),
    db
      .prepare(
        'INSERT OR REPLACE INTO brewable_redirects (from_id, to_id) VALUES (?1, ?2)',
      )
      .bind(fromId, intoId),
    db
      .prepare(
        `INSERT INTO brewable_changes
           (id, brewable_id, user_id, kind, before, fields, created_at)
         VALUES (?1, ?2, ?3, 'merge', ?4, '[]', ?5)`,
      )
      .bind(
        ulid(now),
        intoId,
        userId,
        JSON.stringify({ row: from, rootId: fromRoot?.id ?? null }),
        now,
      ),
  ])
  // The merged coffee leaves the catalogue; the other may have changed.
  await syncBrewableEntry(db, fromId)
  await syncBrewableEntry(db, intoId)
  return { ok: true }
}

/** The latest corrections to a coffee, newest first. */
export async function listBrewableChanges(
  db: D1Database,
  brewableId: string,
  limit = 20,
): Promise<BrewableChange[]> {
  const { results } = await db
    .prepare(
      `SELECT h.id, h.kind, h.user_id, h.fields, h.created_at,
         coalesce(u.name, 'Someone') AS user_name,
         CASE WHEN h.kind = 'merge'
           THEN json_extract(h.before, '$.row.name') END AS merged_name
       FROM brewable_changes h LEFT JOIN users u ON u.id = h.user_id
       WHERE h.brewable_id = ?1 AND h.reverted_at IS NULL
       ORDER BY h.id DESC LIMIT ${Math.min(limit, 100)}`,
    )
    .bind(brewableId)
    .all<{
      id: string
      kind: 'edit' | 'merge'
      user_id: string | null
      fields: string
      created_at: number
      user_name: string
      merged_name: string | null
    }>()
  return results.map((row) => ({
    id: row.id,
    kind: row.kind,
    userId: row.user_id,
    userName: row.user_name,
    createdAt: row.created_at,
    fields: JSON.parse(row.fields) as string[],
    mergedName: row.merged_name,
  }))
}

export type RevertResult =
  | { ok: true; brewableId: string }
  | { ok: false; reason: 'not-found' | 'already-reverted' | 'conflict' }

/**
 * Put one change back (operators only). An edit gets its earlier details
 * again. A merge is undone: the merged record returns under its old id
 * and takes back the recipes that moved with it and are still there.
 */
export async function revertBrewableChange(
  db: D1Database,
  changeId: string,
): Promise<RevertResult> {
  const change = await db
    .prepare(
      `SELECT brewable_id, kind, before, reverted_at FROM brewable_changes
       WHERE id = ?1`,
    )
    .bind(changeId)
    .first<{
      brewable_id: string
      kind: 'edit' | 'merge'
      before: string
      reverted_at: number | null
    }>()
  if (!change) return { ok: false, reason: 'not-found' }
  if (change.reverted_at !== null) {
    return { ok: false, reason: 'already-reverted' }
  }
  const now = Date.now()
  const mark = db
    .prepare('UPDATE brewable_changes SET reverted_at = ?2 WHERE id = ?1')
    .bind(changeId, now)

  if (change.kind === 'edit') {
    const before = JSON.parse(change.before) as EditBrewable
    const nameKey = brewableKey(before.name)
    const roasterKey = brewableKey(before.roaster)
    const taken = await db
      .prepare(
        `SELECT id FROM brewables
         WHERE name_key = ?1 AND roaster_key = ?2 AND id != ?3`,
      )
      .bind(nameKey, roasterKey, change.brewable_id)
      .first<{ id: string }>()
    if (taken) return { ok: false, reason: 'conflict' }
    await db.batch([
      db
        .prepare(
          `UPDATE brewables SET name = ?2, name_key = ?3, roaster = ?4,
             roaster_key = ?5, roaster_region = ?6, origin = ?7,
             process = ?8, varietal = ?9, roast = ?10, updated_at = ?11,
             page_url = CASE WHEN ?12 = 1 THEN ?13 ELSE page_url END
           WHERE id = ?1`,
        )
        .bind(
          change.brewable_id,
          before.name,
          nameKey,
          before.roaster,
          roasterKey,
          before.roasterRegion,
          before.origin,
          before.process,
          before.varietal,
          before.roast,
          now,
          // Changes logged before the page was kept say nothing about it.
          'pageUrl' in before ? 1 : 0,
          before.pageUrl ?? null,
        ),
      db
        .prepare(
          'DELETE FROM brewable_aliases WHERE name_key = ?1 AND roaster_key = ?2',
        )
        .bind(nameKey, roasterKey),
      mark,
    ])
    await syncBrewableEntry(db, change.brewable_id)
    return { ok: true, brewableId: change.brewable_id }
  }

  const { row, rootId } = JSON.parse(change.before) as {
    row: StoredBrewable
    /** Missing on merges logged before recipes stood on their own. */
    rootId?: string | null
  }
  // A merge from before then cannot be told apart from what came after.
  if (!rootId) return { ok: false, reason: 'conflict' }
  const taken = await db
    .prepare(
      `SELECT id FROM brewables
       WHERE id = ?1 OR (name_key = ?2 AND roaster_key = ?3)`,
    )
    .bind(row.id, row.name_key, row.roaster_key)
    .first<{ id: string }>()
  if (taken) return { ok: false, reason: 'conflict' }
  // What was the merged coffee's root, and everything based on it since,
  // goes back; only if it is still where the merge put it.
  const moved = `WITH RECURSIVE tree(id) AS (
      SELECT id FROM iterations WHERE id = ?1 AND brewable_id = ?2
      UNION ALL
      SELECT i.id FROM iterations i JOIN tree t ON i.parent_id = t.id
    ) SELECT id FROM tree`
  await db.batch([
    db
      .prepare(
        'DELETE FROM brewable_aliases WHERE name_key = ?1 AND roaster_key = ?2',
      )
      .bind(row.name_key, row.roaster_key),
    db
      .prepare('DELETE FROM brewable_redirects WHERE from_id = ?1')
      .bind(row.id),
    db
      .prepare(
        `INSERT INTO brewables (id, name, name_key, roaster, roaster_key,
           roaster_region, origin, process, varietal, roast, kind,
           created_by, created_at, updated_at, page_url, flavor, photo_key,
           imported, photo_crop)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14,
           ?15, ?16, ?17, ?18, ?19)`,
      )
      .bind(
        row.id,
        row.name,
        row.name_key,
        row.roaster,
        row.roaster_key,
        row.roaster_region,
        row.origin,
        row.process,
        row.varietal,
        row.roast,
        row.kind,
        row.created_by,
        row.created_at,
        now,
        row.page_url ?? null,
        row.flavor ?? null,
        row.photo_key ?? null,
        row.imported ?? 0,
        row.photo_crop ?? null,
      ),
    db
      .prepare(
        `UPDATE brews SET brewable_id = ?3
         WHERE iteration_id IN (${moved})`,
      )
      .bind(rootId, change.brewable_id, row.id),
    db
      .prepare(
        `UPDATE iterations SET brewable_id = ?3,
           parent_id = CASE WHEN id = ?1 THEN NULL ELSE parent_id END
         WHERE id IN (${moved})`,
      )
      .bind(rootId, change.brewable_id, row.id),
    mark,
  ])
  await syncBrewableEntry(db, row.id)
  await syncBrewableEntry(db, change.brewable_id)
  return { ok: true, brewableId: row.id }
}
