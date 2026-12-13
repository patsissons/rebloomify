import {
  brewableKey,
  type Coffee,
  type CoffeeDetails,
  type Brewable,
  type BrewableChange,
  type EditBrewable,
} from '@rebloomify/core'
import { isPageUrl } from '@rebloomify/core'
import { ulid } from '../lib/id'

/**
 * A brewable is the shared record for one coffee or tea (the `brewables`
 * table); every recipe made for it attaches to it.
 *
 * What is known about one when a recipe is attached to it.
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
    | 'pageUrl'
  >
> & {
  /** Set from the recipe being attached: tea recipes make tea records. */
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
  kind: 'coffee' | 'tea'
  recipes: number
  brews: number
  rating: number | null
  created_by: string | null
  created_by_name: string | null
}

/** Coffee columns plus how many recipes and brews hang from it. */
const BREWABLE_SELECT = `
  SELECT c.id, c.name, c.roaster, c.roaster_region, c.origin, c.process,
    c.varietal, c.roast, c.page_url, c.kind, c.created_by,
    (SELECT u.name FROM users u WHERE u.id = c.created_by) AS created_by_name,
    (SELECT count(*) FROM branches b WHERE b.brewable_id = c.id) AS recipes,
    (SELECT count(*) FROM brews w JOIN branches b ON b.id = w.branch_id
     WHERE b.brewable_id = c.id) AS brews,
    (SELECT avg(w.rating) FROM brews w JOIN branches b ON b.id = w.branch_id
     WHERE b.brewable_id = c.id) AS rating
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
 * The coffee with this name and roaster, created if it is not there yet.
 * Two spellings that normalise the same are the same coffee.
 */
export async function findOrCreateBrewable(
  db: D1Database,
  facts: BrewableFacts & { name: string },
  createdBy: string | null,
): Promise<string> {
  const nameKey = brewableKey(facts.name)
  const roasterKey = brewableKey(facts.roaster)
  // A spelling that was corrected, or belonged to a coffee since merged
  // into another, leads to the record that replaced it.
  const known = await db
    .prepare(
      `SELECT id FROM brewables WHERE name_key = ?1 AND roaster_key = ?2
       UNION ALL
       SELECT brewable_id FROM brewable_aliases
       WHERE name_key = ?1 AND roaster_key = ?2
       LIMIT 1`,
    )
    .bind(nameKey, roasterKey)
    .first<{ id: string }>()
  if (known) return known.id
  const now = Date.now()
  await db
    .prepare(
      `INSERT OR IGNORE INTO brewables (id, name, name_key, roaster,
         roaster_key, roaster_region, origin, process, varietal, roast,
         created_by, created_at, updated_at, kind, page_url)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?13,
         ?14)`,
    )
    .bind(
      ulid(now),
      facts.name.trim(),
      nameKey,
      facts.roaster?.trim() || null,
      roasterKey,
      facts.roasterRegion ?? null,
      facts.origin ?? null,
      facts.process ?? null,
      facts.varietal ?? null,
      facts.roast ?? null,
      createdBy,
      now,
      facts.kind ?? 'coffee',
      usablePage(facts.pageUrl),
    )
    .run()
  const row = await db
    .prepare(
      'SELECT id FROM brewables WHERE name_key = ?1 AND roaster_key = ?2',
    )
    .bind(nameKey, roasterKey)
    .first<{ id: string }>()
  return row!.id
}

/**
 * Fill in whatever the shared coffee does not know yet from a recipe that
 * has just been attached to it. Nothing already recorded is overwritten,
 * and a roaster is only added when that does not make it a duplicate of
 * another coffee.
 */
async function enrichBrewable(
  db: D1Database,
  id: string,
  facts: BrewableFacts,
): Promise<void> {
  const roasterKey = brewableKey(facts.roaster)
  await db.batch([
    db
      .prepare(
        `UPDATE brewables SET
           roaster_region = coalesce(roaster_region, ?2),
           origin = coalesce(origin, ?3),
           process = coalesce(process, ?4),
           varietal = coalesce(varietal, ?5),
           roast = coalesce(roast, ?6),
           page_url = coalesce(page_url, ?7)
         WHERE id = ?1`,
      )
      .bind(
        id,
        facts.roasterRegion ?? null,
        facts.origin ?? null,
        facts.process ?? null,
        facts.varietal ?? null,
        facts.roast ?? null,
        usablePage(facts.pageUrl),
      ),
    ...(roasterKey
      ? [
          db
            .prepare(
              `UPDATE OR IGNORE brewables SET roaster = ?2, roaster_key = ?3
               WHERE id = ?1 AND roaster_key = ''`,
            )
            .bind(id, facts.roaster!.trim(), roasterKey),
        ]
      : []),
  ])
}

/**
 * Decide which shared coffee a recipe belongs to.
 *
 * 1. A coffee chosen by hand (`chosenId`) wins.
 * 2. A remix stays on the coffee of the recipe it came from, unless its
 *    coffee has been given a different name.
 * 3. Otherwise a named coffee is matched by name and roaster, and created
 *    if it is new.
 * 4. A recipe with no coffee name is left unattached.
 */
export async function resolveBrewableId(
  db: D1Database,
  input: {
    chosenId?: string | null | undefined
    /** The coffee of the recipe this one was made from. */
    inherited?: { brewableId: string | null; name: string | null } | null
    facts: BrewableFacts
    userId: string | null
    /**
     * The roaster's page for the coffee, when the person gave one in this
     * request. It belongs to the shared coffee, so it is set there (and
     * logged as a change when it replaces another).
     */
    pageUrl?: string | null | undefined
  },
): Promise<string | null> {
  const { facts } = input
  let id: string | null = null
  if (input.chosenId) {
    const chosen = await db
      .prepare('SELECT id FROM brewables WHERE id = ?1')
      .bind(input.chosenId)
      .first<{ id: string }>()
    id = chosen?.id ?? null
  }
  if (!id && input.inherited?.brewableId) {
    const nameKey = brewableKey(facts.name)
    const shared = await db
      .prepare('SELECT name_key FROM brewables WHERE id = ?1')
      .bind(input.inherited.brewableId)
      .first<{ name_key: string }>()
    const sameName =
      !nameKey ||
      nameKey === brewableKey(input.inherited.name) ||
      nameKey === shared?.name_key
    if (shared && sameName) id = input.inherited.brewableId
  }
  if (!id && facts.name?.trim() && brewableKey(facts.name)) {
    id = await findOrCreateBrewable(
      db,
      { ...facts, name: facts.name },
      input.userId,
    )
  }
  if (id) {
    const pageUrl = usablePage(input.pageUrl)
    await enrichBrewable(db, id, { ...facts, pageUrl })
    if (pageUrl) await setBrewablePage(db, input.userId, id, pageUrl)
  }
  return id
}

/**
 * Set a shared coffee's page. A no-op when it already has that one;
 * replacing a different one is an edit like any other, kept in the log.
 */
async function setBrewablePage(
  db: D1Database,
  userId: string | null,
  id: string,
  pageUrl: string,
): Promise<void> {
  const row = await storedBrewable(db, id)
  if (!row || row.page_url === pageUrl) return
  await editBrewable(db, userId, id, { ...editable(row), pageUrl })
}

/** The parts of a branch's coffee details that describe the coffee itself. */
export const brewableFacts = (
  coffee: Coffee | CoffeeDetails,
  kind: 'coffee' | 'tea' = 'coffee',
): BrewableFacts => ({
  kind,
  name: coffee.name,
  roaster: coffee.roaster,
  roasterRegion: coffee.roasterRegion,
  origin: coffee.origin,
  process: coffee.process,
  varietal: coffee.varietal,
  ...('roast' in coffee ? { roast: coffee.roast } : {}),
})

export type AttachResult = 'ok' | 'not-found' | 'forbidden'

/**
 * Attach a recipe to a coffee by hand. A recipe's owner can always do this;
 * a recipe that came from xBloom has no owner, so anyone signed in can
 * attach it, but only while it has no coffee yet.
 */
export async function attachBranchToBrewable(
  db: D1Database,
  userId: string,
  branchId: string,
  target: { brewableId: string } | { name: string; roaster: string | null },
): Promise<AttachResult> {
  const branch = await db
    .prepare('SELECT owner_id, brewable_id FROM branches WHERE id = ?1')
    .bind(branchId)
    .first<{ owner_id: string | null; brewable_id: string | null }>()
  if (!branch) return 'not-found'
  const allowed =
    branch.owner_id === userId ||
    (branch.owner_id === null && branch.brewable_id === null)
  if (!allowed) return 'forbidden'

  let brewableId: string
  if ('brewableId' in target) {
    const found = await db
      .prepare('SELECT id FROM brewables WHERE id = ?1')
      .bind(target.brewableId)
      .first<{ id: string }>()
    if (!found) return 'not-found'
    brewableId = found.id
  } else {
    if (!brewableKey(target.name)) return 'not-found'
    brewableId = await findOrCreateBrewable(db, target, userId)
  }
  await db
    .prepare('UPDATE branches SET brewable_id = ?2 WHERE id = ?1')
    .bind(branchId, brewableId)
    .run()
  return 'ok'
}

/**
 * Attach every recipe stored before shared coffees existed, oldest first so
 * a remix can follow the recipe it came from. Safe to run again: only
 * recipes with no coffee are touched.
 */
export async function backfillBrewables(
  db: D1Database,
): Promise<{ checked: number; attached: number }> {
  const { results } = await db
    .prepare(
      `SELECT b.id, b.owner_id, b.coffee, b.forked_from_iteration_id AS origin
       FROM branches b WHERE b.brewable_id IS NULL ORDER BY b.id LIMIT 2000`,
    )
    .all<{
      id: string
      owner_id: string | null
      coffee: string
      origin: string | null
    }>()
  let attached = 0
  for (const branch of results) {
    const coffee = JSON.parse(branch.coffee) as Coffee
    const first = await db
      .prepare(
        `SELECT json_extract(recipe, '$.cupType') AS cup FROM iterations
         WHERE branch_id = ?1 ORDER BY id LIMIT 1`,
      )
      .bind(branch.id)
      .first<{ cup: string | null }>()
    const inherited = branch.origin
      ? await db
          .prepare(
            `SELECT ob.brewable_id AS brewableId, json_extract(ob.coffee, '$.name') AS name
             FROM iterations i JOIN branches ob ON ob.id = i.branch_id
             WHERE i.id = ?1`,
          )
          .bind(branch.origin)
          .first<{ brewableId: string | null; name: string | null }>()
      : null
    const brewableId = await resolveBrewableId(db, {
      inherited,
      facts: brewableFacts(coffee, first?.cup === 'tea' ? 'tea' : 'coffee'),
      userId: branch.owner_id,
    })
    if (!brewableId) continue
    await db
      .prepare(
        'UPDATE branches SET brewable_id = ?2 WHERE id = ?1 AND brewable_id IS NULL',
      )
      .bind(branch.id, brewableId)
      .run()
    attached += 1
  }
  return { checked: results.length, attached }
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
  | { ok: false; reason: 'not-found' }
  /** Another coffee already has that name and roaster. */
  | { ok: false; reason: 'duplicate'; brewableId: string }

/**
 * Correct a shared coffee's details. Anyone signed in may; what it said
 * before is kept in the change log. The old name and roaster stay known as
 * an alias, so recipes that arrive under them still attach here.
 */
export async function editBrewable(
  db: D1Database,
  userId: string | null,
  id: string,
  input: EditBrewable,
): Promise<EditResult> {
  const row = await storedBrewable(db, id)
  if (!row) return { ok: false, reason: 'not-found' }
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
  return { ok: true }
}

export type MergeResult =
  | { ok: true }
  | {
      ok: false
      reason: 'not-found' | 'same' | 'kind-mismatch' | 'forbidden'
    }

/**
 * Merge one shared coffee into another: every recipe moves to `intoId`,
 * which also takes any details it was missing, and the merged record is
 * removed. Its page address and its spelling keep leading to `intoId`.
 *
 * Only someone who added one of the two can merge them. A null `userId` is
 * an operator, who can merge any two.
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
  const { results: moved } = await db
    .prepare('SELECT id FROM branches WHERE brewable_id = ?1')
    .bind(fromId)
    .all<{ id: string }>()
  const now = Date.now()
  await db.batch([
    db
      .prepare('UPDATE branches SET brewable_id = ?2 WHERE brewable_id = ?1')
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
           page_url = coalesce(page_url, ?8)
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
        JSON.stringify({ row: from, branchIds: moved.map((row) => row.id) }),
        now,
      ),
  ])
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
    return { ok: true, brewableId: change.brewable_id }
  }

  const { row, branchIds } = JSON.parse(change.before) as {
    row: StoredBrewable
    branchIds: string[]
  }
  const taken = await db
    .prepare(
      `SELECT id FROM brewables
       WHERE id = ?1 OR (name_key = ?2 AND roaster_key = ?3)`,
    )
    .bind(row.id, row.name_key, row.roaster_key)
    .first<{ id: string }>()
  if (taken) return { ok: false, reason: 'conflict' }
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
           created_by, created_at, updated_at, page_url)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14,
           ?15)`,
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
      ),
    // Only recipes still where the merge put them go back.
    ...branchIds.map((branchId) =>
      db
        .prepare(
          'UPDATE branches SET brewable_id = ?2 WHERE id = ?1 AND brewable_id = ?3',
        )
        .bind(branchId, row.id, change.brewable_id),
    ),
    mark,
  ])
  return { ok: true, brewableId: row.id }
}
