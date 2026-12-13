// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import {
  STARTER_RECIPE,
  type CoffeeDetails,
  type EditBrewable,
} from '@rebloomify/core'
import type { SessionUser } from '../auth/sessions'
import { logBrew } from '../brews/store'
import {
  createIteration,
  getIteration,
  listIterationsForBrewable,
} from '../recipes/store'
import { testDatabase, testUser } from '../testing/d1'
import {
  editBrewable,
  findOrCreateBrewable,
  getBrewable,
  listBrewableChanges,
  matchBrewables,
  mergeBrewable,
  redirectedBrewableId,
  revertBrewableChange,
  searchBrewables,
} from './store'

let db: D1Database
let alex: SessionUser
let sam: SessionUser

const person = async (name: string): Promise<SessionUser> => ({
  id: await testUser(db, name),
  username: null,
  name,
  picture: null,
  provider: 'dev',
})

beforeEach(async () => {
  db = await testDatabase()
  alex = await person('Alex')
  sam = await person('Sam')
})

const details = (changes: Partial<EditBrewable>): EditBrewable => ({
  name: 'Guji Natural',
  roaster: null,
  roasterRegion: null,
  origin: null,
  process: null,
  varietal: null,
  roast: null,
  pageUrl: null,
  ...changes,
})

/** A brewable made the way people make one: by saving a recipe for it. */
async function coffeeFor(
  owner: SessionUser,
  name: string,
  more: Partial<CoffeeDetails> = {},
) {
  const made = await createIteration(db, owner, {
    name: '',
    message: '',
    recipe: STARTER_RECIPE,
    coffee: {
      name,
      roaster: null,
      roasterRegion: null,
      origin: null,
      process: null,
      varietal: null,
      ...more,
    },
  })
  if (!made.ok) throw new Error(made.reason)
  return made
}

describe('findOrCreateBrewable', () => {
  it('finds one coffee under any spelling of its name and roaster', async () => {
    const made = await findOrCreateBrewable(
      db,
      { name: 'Guji Natural', roaster: 'Bright Side', roast: 2 },
      alex.id,
    )
    expect(made.created).toBe(true)
    expect(
      await findOrCreateBrewable(
        db,
        { name: ' guji  NATURAL ', roaster: 'Bright-Side' },
        sam.id,
      ),
    ).toEqual({ id: made.id, created: false })
    // A different roaster is a different coffee.
    const other = await findOrCreateBrewable(
      db,
      { name: 'Guji Natural', roaster: 'Other Roaster' },
      sam.id,
    )
    expect(other.created).toBe(true)
    expect(other.id).not.toBe(made.id)
  })

  it('keeps what it is told, including where it came from', async () => {
    const { id } = await findOrCreateBrewable(
      db,
      {
        name: 'Harvest Moon',
        flavor: 'Hazelnut',
        pageUrl: 'https://roaster.test/harvest-moon',
        kind: 'coffee',
      },
      alex.id,
      { imported: true },
    )
    expect(await getBrewable(db, id)).toMatchObject({
      flavor: 'Hazelnut',
      pageUrl: 'https://roaster.test/harvest-moon',
      imported: true,
      createdBy: alex.id,
      createdByName: 'Alex',
      // Nothing saved for it yet.
      rootIterationId: null,
      recipes: 0,
    })
    // Only a public https page is kept as its page.
    const plain = await findOrCreateBrewable(
      db,
      { name: 'Plain', pageUrl: 'http://roaster.test/x' },
      alex.id,
    )
    expect((await getBrewable(db, plain.id))?.pageUrl).toBeNull()
  })
})

describe('editBrewable', () => {
  it('is its owner’s to do, and is recorded', async () => {
    const { brewableId } = await coffeeFor(alex, 'Guij Natural')
    expect(
      await editBrewable(
        db,
        alex.id,
        brewableId,
        details({ origin: 'Ethiopia', roast: 2 }),
      ),
    ).toEqual({ ok: true })
    expect(await getBrewable(db, brewableId)).toMatchObject({
      name: 'Guji Natural',
      origin: 'Ethiopia',
      roast: 2,
    })
    const [change] = await listBrewableChanges(db, brewableId)
    expect(change).toMatchObject({ kind: 'edit', userName: 'Alex' })
    expect(change!.fields.sort()).toEqual(['name', 'origin', 'roast'])
    // The old spelling still leads here.
    expect(
      await findOrCreateBrewable(db, { name: 'Guij Natural' }, sam.id),
    ).toEqual({ id: brewableId, created: false })
  })

  it('is refused for anyone else, whatever they have saved for it', async () => {
    const { brewableId } = await coffeeFor(alex, 'Guji Natural')
    await createIteration(db, sam, {
      name: '',
      message: '',
      recipe: STARTER_RECIPE,
      brewableId,
    })
    expect(
      await editBrewable(db, sam.id, brewableId, details({ origin: 'Peru' })),
    ).toEqual({ ok: false, reason: 'forbidden' })
    // Others depending on it do not stop its owner correcting it.
    expect(
      await editBrewable(db, alex.id, brewableId, details({ origin: 'Peru' })),
    ).toEqual({ ok: true })
  })

  it('is refused for a coffee that came from xBloom, except by an operator', async () => {
    const { id } = await findOrCreateBrewable(
      db,
      { name: 'Guji Natural' },
      alex.id,
      { imported: true },
    )
    expect(
      await editBrewable(db, alex.id, id, details({ origin: 'Ethiopia' })),
    ).toEqual({ ok: false, reason: 'imported' })
    expect(
      await editBrewable(db, null, id, details({ origin: 'Ethiopia' })),
    ).toEqual({ ok: true })
    expect((await getBrewable(db, id))?.origin).toBe('Ethiopia')
  })

  it('refuses a name and roaster another coffee has, saying which', async () => {
    const taken = await coffeeFor(alex, 'Guji Natural')
    const other = await coffeeFor(alex, 'Guji Natural Lot 4')
    expect(
      await editBrewable(db, alex.id, other.brewableId, details({})),
    ).toEqual({ ok: false, reason: 'duplicate', brewableId: taken.brewableId })
    expect(await editBrewable(db, alex.id, 'nope', details({}))).toEqual({
      ok: false,
      reason: 'not-found',
    })
  })

  it('can be put back by an operator', async () => {
    const { brewableId } = await coffeeFor(alex, 'Guji Natural', {
      pageUrl: 'https://roaster.test/guji',
    })
    await editBrewable(
      db,
      alex.id,
      brewableId,
      details({ name: 'Renamed', pageUrl: null }),
    )
    const [change] = await listBrewableChanges(db, brewableId)
    expect(await revertBrewableChange(db, change!.id)).toMatchObject({
      ok: true,
    })
    expect(await getBrewable(db, brewableId)).toMatchObject({
      name: 'Guji Natural',
      pageUrl: 'https://roaster.test/guji',
    })
  })
})

describe('mergeBrewable', () => {
  it('moves the recipes under one root, fills in blanks and leaves a forwarding address', async () => {
    const kept = await coffeeFor(alex, 'Guji Natural', {
      roaster: 'Bright Side',
    })
    const merged = await coffeeFor(alex, 'Guji Natural Lot 4', {
      origin: 'Ethiopia',
      pageUrl: 'https://roaster.test/guji',
    })
    const child = await createIteration(db, sam, {
      name: '',
      message: '',
      recipe: STARTER_RECIPE,
      baseId: merged.iterationId,
    })
    if (!child.ok) throw new Error(child.reason)
    await logBrew(db, sam, child.iterationId, { rating: 4, notes: '' })

    expect(
      await mergeBrewable(db, alex.id, merged.brewableId, kept.brewableId),
    ).toEqual({ ok: true })

    expect(await getBrewable(db, merged.brewableId)).toBeNull()
    expect(await redirectedBrewableId(db, merged.brewableId)).toBe(
      kept.brewableId,
    )
    expect(await getBrewable(db, kept.brewableId)).toMatchObject({
      origin: 'Ethiopia',
      pageUrl: 'https://roaster.test/guji',
      recipes: 3,
      brews: 1,
      rootIterationId: kept.iterationId,
    })
    // Still exactly one root: the merged coffee's first recipe now hangs
    // from the other's, and what was based on it follows.
    const all = await listIterationsForBrewable(db, kept.brewableId)
    expect(all.filter((item) => item.baseId === null)).toHaveLength(1)
    expect((await getIteration(db, merged.iterationId))?.baseId).toBe(
      kept.iterationId,
    )
    expect((await getIteration(db, child.iterationId))?.baseId).toBe(
      merged.iterationId,
    )
    // The merged coffee's name leads to the one that is left.
    expect(
      await findOrCreateBrewable(db, { name: 'Guji Natural Lot 4' }, sam.id),
    ).toEqual({ id: kept.brewableId, created: false })
    expect((await listBrewableChanges(db, kept.brewableId))[0]).toMatchObject({
      kind: 'merge',
      mergedName: 'Guji Natural Lot 4',
    })
  })

  it('needs the owner of one of the two, or an operator', async () => {
    const alexA = await coffeeFor(alex, 'Alex A')
    const alexB = await coffeeFor(alex, 'Alex B')
    const samA = await coffeeFor(sam, 'Sam A')
    const kim = await person('Kim')
    expect(
      await mergeBrewable(db, kim.id, alexA.brewableId, samA.brewableId),
    ).toEqual({ ok: false, reason: 'forbidden' })
    // Owning either side is enough.
    expect(
      await mergeBrewable(db, sam.id, alexA.brewableId, samA.brewableId),
    ).toEqual({ ok: true })
    expect(
      await mergeBrewable(db, kim.id, alexB.brewableId, samA.brewableId),
    ).toMatchObject({ reason: 'forbidden' })
    expect(
      await mergeBrewable(db, null, alexB.brewableId, samA.brewableId),
    ).toEqual({ ok: true })
  })

  it('refuses to merge a coffee with itself, with a tea, or with nothing', async () => {
    const coffee = await coffeeFor(alex, 'Coffee')
    const tea = await findOrCreateBrewable(
      db,
      { name: 'Tea', kind: 'tea' },
      alex.id,
    )
    expect(
      await mergeBrewable(db, alex.id, coffee.brewableId, coffee.brewableId),
    ).toEqual({ ok: false, reason: 'same' })
    expect(await mergeBrewable(db, alex.id, coffee.brewableId, tea.id)).toEqual(
      { ok: false, reason: 'kind-mismatch' },
    )
    expect(await mergeBrewable(db, alex.id, coffee.brewableId, 'nope')).toEqual(
      { ok: false, reason: 'not-found' },
    )
  })

  it('follows a chain of merges to the last coffee', async () => {
    const a = await coffeeFor(alex, 'A')
    const b = await coffeeFor(alex, 'B')
    const c = await coffeeFor(alex, 'C')
    await mergeBrewable(db, alex.id, a.brewableId, b.brewableId)
    await mergeBrewable(db, alex.id, b.brewableId, c.brewableId)
    expect(await redirectedBrewableId(db, a.brewableId)).toBe(c.brewableId)
    expect(await redirectedBrewableId(db, b.brewableId)).toBe(c.brewableId)
    expect(await findOrCreateBrewable(db, { name: 'a' }, null)).toEqual({
      id: c.brewableId,
      created: false,
    })
  })

  it('can be undone by an operator: the merged coffee and its recipes come back', async () => {
    const kept = await coffeeFor(alex, 'Guji Natural')
    const merged = await coffeeFor(sam, 'Guji Natural Lot 4')
    await mergeBrewable(db, alex.id, merged.brewableId, kept.brewableId)
    // A recipe based on the moved one after the merge goes back with it.
    const later = await createIteration(db, alex, {
      name: '',
      message: '',
      recipe: STARTER_RECIPE,
      baseId: merged.iterationId,
    })
    if (!later.ok) throw new Error(later.reason)
    await logBrew(db, alex, later.iterationId, { rating: 5, notes: '' })

    const [change] = await listBrewableChanges(db, kept.brewableId)
    expect(await revertBrewableChange(db, change!.id)).toEqual({
      ok: true,
      brewableId: merged.brewableId,
    })
    expect(await getBrewable(db, merged.brewableId)).toMatchObject({
      name: 'Guji Natural Lot 4',
      createdBy: sam.id,
      recipes: 2,
      brews: 1,
      rootIterationId: merged.iterationId,
    })
    expect(await getBrewable(db, kept.brewableId)).toMatchObject({
      recipes: 1,
      brews: 0,
    })
    expect(await redirectedBrewableId(db, merged.brewableId)).toBeNull()
  })
})

describe('finding coffees', () => {
  it('searches by name, roaster and growing region, the most used first', async () => {
    const guji = await coffeeFor(alex, 'Guji Natural', {
      roaster: 'Bright Side',
      origin: 'Ethiopia',
    })
    await createIteration(db, sam, {
      name: '',
      message: '',
      recipe: STARTER_RECIPE,
      brewableId: guji.brewableId,
    })
    await coffeeFor(alex, 'Kenya AA', { roaster: 'Bright Side' })
    expect(
      (await searchBrewables(db, 'bright')).map((item) => item.name),
    ).toEqual(['Guji Natural', 'Kenya AA'])
    expect(
      (await searchBrewables(db, 'ethiopia guji')).map((item) => item.name),
    ).toEqual(['Guji Natural'])
  })

  it('matches a bag to the exact coffee first, then ones with a similar name', async () => {
    const other = await coffeeFor(alex, 'Guji Natural Lot 4')
    const exact = await coffeeFor(alex, 'Guji Natural', {
      roaster: 'Bright Side',
    })
    await coffeeFor(alex, 'Kenya AA')
    const matches = await matchBrewables(db, 'Guji Natural', 'Bright Side')
    expect(matches.map((match) => match.id)).toEqual([
      exact.brewableId,
      other.brewableId,
    ])
    expect(await matchBrewables(db, '  ', null)).toEqual([])
  })

  it('matches a coffee under a name it used to have', async () => {
    const { brewableId } = await coffeeFor(alex, 'Guij Natural')
    await editBrewable(db, alex.id, brewableId, details({}))
    const matches = await matchBrewables(db, 'Guij Natural', null)
    expect(matches[0]?.id).toBe(brewableId)
  })
})
