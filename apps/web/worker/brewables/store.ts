import {
  brewableKey,
  type Coffee,
  type CoffeeDetails,
  type Brewable,
} from '@rebloomify/core'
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
  >
> & {
  /** Set from the recipe being attached: tea recipes make tea records. */
  kind?: 'coffee' | 'tea'
}

interface BrewableRow {
  id: string
  name: string
  roaster: string | null
  roaster_region: string | null
  origin: string | null
  process: string | null
  varietal: string | null
  roast: number | null
  kind: 'coffee' | 'tea'
  recipes: number
  brews: number
  rating: number | null
}

/** Coffee columns plus how many recipes and brews hang from it. */
const BREWABLE_SELECT = `
  SELECT c.id, c.name, c.roaster, c.roaster_region, c.origin, c.process,
    c.varietal, c.roast, c.kind,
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
  const now = Date.now()
  await db
    .prepare(
      `INSERT OR IGNORE INTO brewables (id, name, name_key, roaster,
         roaster_key, roaster_region, origin, process, varietal, roast,
         created_by, created_at, updated_at, kind)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?13)`,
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
           roast = coalesce(roast, ?6)
         WHERE id = ?1`,
      )
      .bind(
        id,
        facts.roasterRegion ?? null,
        facts.origin ?? null,
        facts.process ?? null,
        facts.varietal ?? null,
        facts.roast ?? null,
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
  if (id) await enrichBrewable(db, id, facts)
  return id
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
