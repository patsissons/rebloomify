import {
  coffeeKey,
  type Coffee,
  type CoffeeDetails,
  type SharedCoffee,
} from '@rebloomify/core'
import { ulid } from '../lib/id'

/** What is known about a coffee when a recipe is attached to it. */
export type CoffeeFacts = Partial<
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

interface CoffeeRow {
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
const COFFEE_SELECT = `
  SELECT c.id, c.name, c.roaster, c.roaster_region, c.origin, c.process,
    c.varietal, c.roast, c.kind,
    (SELECT count(*) FROM branches b WHERE b.coffee_id = c.id) AS recipes,
    (SELECT count(*) FROM brews w JOIN branches b ON b.id = w.branch_id
     WHERE b.coffee_id = c.id) AS brews,
    (SELECT avg(w.rating) FROM brews w JOIN branches b ON b.id = w.branch_id
     WHERE b.coffee_id = c.id) AS rating
  FROM coffees c`

const toCoffee = (row: CoffeeRow): SharedCoffee => ({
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

export async function getCoffee(
  db: D1Database,
  id: string,
): Promise<SharedCoffee | null> {
  const row = await db
    .prepare(`${COFFEE_SELECT} WHERE c.id = ?1`)
    .bind(id)
    .first<CoffeeRow>()
  return row ? toCoffee(row) : null
}

/**
 * Coffees whose name, roaster or growing region contains every word typed,
 * the ones with the most recipes first. With nothing typed, the most-used
 * coffees.
 */
export async function searchCoffees(
  db: D1Database,
  text: string,
  limit = 30,
): Promise<SharedCoffee[]> {
  const words = coffeeKey(text).split(' ').filter(Boolean).slice(0, 6)
  const where = words
    .map(
      (_, index) =>
        `(c.name_key LIKE ?${index + 1} OR c.roaster_key LIKE ?${index + 1}
          OR lower(coalesce(c.origin, '')) LIKE ?${index + 1})`,
    )
    .join(' AND ')
  const { results } = await db
    .prepare(
      `${COFFEE_SELECT} ${where ? `WHERE ${where}` : ''}
       ORDER BY recipes DESC, c.name_key LIMIT ${Math.min(limit, 100)}`,
    )
    .bind(...words.map((word) => `%${word}%`))
    .all<CoffeeRow>()
  return results.map(toCoffee)
}

/**
 * The coffee with this name and roaster, created if it is not there yet.
 * Two spellings that normalise the same are the same coffee.
 */
export async function findOrCreateCoffee(
  db: D1Database,
  facts: CoffeeFacts & { name: string },
  createdBy: string | null,
): Promise<string> {
  const nameKey = coffeeKey(facts.name)
  const roasterKey = coffeeKey(facts.roaster)
  const now = Date.now()
  await db
    .prepare(
      `INSERT OR IGNORE INTO coffees (id, name, name_key, roaster,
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
    .prepare('SELECT id FROM coffees WHERE name_key = ?1 AND roaster_key = ?2')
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
async function enrichCoffee(
  db: D1Database,
  id: string,
  facts: CoffeeFacts,
): Promise<void> {
  const roasterKey = coffeeKey(facts.roaster)
  await db.batch([
    db
      .prepare(
        `UPDATE coffees SET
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
              `UPDATE OR IGNORE coffees SET roaster = ?2, roaster_key = ?3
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
export async function resolveCoffeeId(
  db: D1Database,
  input: {
    chosenId?: string | null | undefined
    /** The coffee of the recipe this one was made from. */
    inherited?: { coffeeId: string | null; name: string | null } | null
    facts: CoffeeFacts
    userId: string | null
  },
): Promise<string | null> {
  const { facts } = input
  let id: string | null = null
  if (input.chosenId) {
    const chosen = await db
      .prepare('SELECT id FROM coffees WHERE id = ?1')
      .bind(input.chosenId)
      .first<{ id: string }>()
    id = chosen?.id ?? null
  }
  if (!id && input.inherited?.coffeeId) {
    const nameKey = coffeeKey(facts.name)
    const shared = await db
      .prepare('SELECT name_key FROM coffees WHERE id = ?1')
      .bind(input.inherited.coffeeId)
      .first<{ name_key: string }>()
    const sameName =
      !nameKey ||
      nameKey === coffeeKey(input.inherited.name) ||
      nameKey === shared?.name_key
    if (shared && sameName) id = input.inherited.coffeeId
  }
  if (!id && facts.name?.trim() && coffeeKey(facts.name)) {
    id = await findOrCreateCoffee(
      db,
      { ...facts, name: facts.name },
      input.userId,
    )
  }
  if (id) await enrichCoffee(db, id, facts)
  return id
}

/** The parts of a branch's coffee details that describe the coffee itself. */
export const coffeeFacts = (
  coffee: Coffee | CoffeeDetails,
  kind: 'coffee' | 'tea' = 'coffee',
): CoffeeFacts => ({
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
export async function attachBranchToCoffee(
  db: D1Database,
  userId: string,
  branchId: string,
  target: { coffeeId: string } | { name: string; roaster: string | null },
): Promise<AttachResult> {
  const branch = await db
    .prepare('SELECT owner_id, coffee_id FROM branches WHERE id = ?1')
    .bind(branchId)
    .first<{ owner_id: string | null; coffee_id: string | null }>()
  if (!branch) return 'not-found'
  const allowed =
    branch.owner_id === userId ||
    (branch.owner_id === null && branch.coffee_id === null)
  if (!allowed) return 'forbidden'

  let coffeeId: string
  if ('coffeeId' in target) {
    const coffee = await db
      .prepare('SELECT id FROM coffees WHERE id = ?1')
      .bind(target.coffeeId)
      .first<{ id: string }>()
    if (!coffee) return 'not-found'
    coffeeId = coffee.id
  } else {
    if (!coffeeKey(target.name)) return 'not-found'
    coffeeId = await findOrCreateCoffee(db, target, userId)
  }
  await db
    .prepare('UPDATE branches SET coffee_id = ?2 WHERE id = ?1')
    .bind(branchId, coffeeId)
    .run()
  return 'ok'
}

/**
 * Attach every recipe stored before shared coffees existed, oldest first so
 * a remix can follow the recipe it came from. Safe to run again: only
 * recipes with no coffee are touched.
 */
export async function backfillCoffees(
  db: D1Database,
): Promise<{ checked: number; attached: number }> {
  const { results } = await db
    .prepare(
      `SELECT b.id, b.owner_id, b.coffee, b.forked_from_iteration_id AS origin
       FROM branches b WHERE b.coffee_id IS NULL ORDER BY b.id LIMIT 2000`,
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
            `SELECT ob.coffee_id AS coffeeId, json_extract(ob.coffee, '$.name') AS name
             FROM iterations i JOIN branches ob ON ob.id = i.branch_id
             WHERE i.id = ?1`,
          )
          .bind(branch.origin)
          .first<{ coffeeId: string | null; name: string | null }>()
      : null
    const coffeeId = await resolveCoffeeId(db, {
      inherited,
      facts: coffeeFacts(coffee, first?.cup === 'tea' ? 'tea' : 'coffee'),
      userId: branch.owner_id,
    })
    if (!coffeeId) continue
    await db
      .prepare(
        'UPDATE branches SET coffee_id = ?2 WHERE id = ?1 AND coffee_id IS NULL',
      )
      .bind(branch.id, coffeeId)
      .run()
    attached += 1
  }
  return { checked: results.length, attached }
}
