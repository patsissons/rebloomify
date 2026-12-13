// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { STARTER_RECIPE, type EditBrewable } from '@rebloomify/core'
import { createBranch, getBranchSummary } from '../branches/store'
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
} from './store'

let db: D1Database
let userId: string

beforeEach(async () => {
  db = await testDatabase()
  userId = await testUser(db, 'Alex')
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

async function recipeFor(
  name: string,
  roaster: string | null = null,
  pageUrl?: string | null,
) {
  const made = await createBranch(
    db,
    {
      id: userId,
      username: null,
      name: 'Alex',
      picture: null,
      provider: 'dev',
    },
    {
      title: `Recipe for ${name}`,
      recipe: STARTER_RECIPE,
      message: '',
      description: '',
      coffee: {
        name,
        roaster,
        roasterRegion: null,
        origin: null,
        process: null,
        varietal: null,
        ...(pageUrl === undefined ? {} : { pageUrl }),
      },
    },
  )
  const branch = await getBranchSummary(db, made!.branchId)
  return { branchId: made!.branchId, brewableId: branch!.brewableId! }
}

describe('editBrewable', () => {
  it('changes the details and records who changed what', async () => {
    const id = await findOrCreateBrewable(db, { name: 'Guij Natural' }, userId)
    const result = await editBrewable(
      db,
      userId,
      id,
      details({ origin: 'Guji, Ethiopia', roast: 2 }),
    )
    expect(result).toEqual({ ok: true })
    expect(await getBrewable(db, id)).toMatchObject({
      name: 'Guji Natural',
      origin: 'Guji, Ethiopia',
      roast: 2,
    })
    const changes = await listBrewableChanges(db, id)
    expect(changes).toHaveLength(1)
    expect(changes[0]).toMatchObject({
      kind: 'edit',
      userName: 'Alex',
      fields: ['name', 'origin', 'roast'],
    })
  })

  it('keeps the old spelling leading to the corrected coffee', async () => {
    const id = await findOrCreateBrewable(db, { name: 'Guij Natural' }, userId)
    await editBrewable(db, userId, id, details({}))
    expect(await findOrCreateBrewable(db, { name: 'guij natural' }, null)).toBe(
      id,
    )
    expect(await findOrCreateBrewable(db, { name: 'Guji Natural' }, null)).toBe(
      id,
    )
  })

  it('records nothing when nothing changed', async () => {
    const id = await findOrCreateBrewable(db, { name: 'Guji Natural' }, userId)
    expect(await editBrewable(db, userId, id, details({}))).toEqual({
      ok: true,
    })
    expect(await listBrewableChanges(db, id)).toEqual([])
  })

  it('refuses a name and roaster another coffee already has', async () => {
    const first = await findOrCreateBrewable(db, { name: 'Guji Natural' }, null)
    const second = await findOrCreateBrewable(db, { name: 'Guji Nat' }, null)
    expect(await editBrewable(db, userId, second, details({}))).toEqual({
      ok: false,
      reason: 'duplicate',
      brewableId: first,
    })
    expect(await editBrewable(db, userId, 'nope', details({}))).toEqual({
      ok: false,
      reason: 'not-found',
    })
  })
})

describe('mergeBrewable', () => {
  it('needs the person merging to have added one of the two', async () => {
    const sam = await testUser(db, 'Sam')
    const kim = await testUser(db, 'Kim')
    const alexA = (await recipeFor('Alex A')).brewableId
    const alexB = (await recipeFor('Alex B')).brewableId
    const samA = await findOrCreateBrewable(db, { name: 'Sam A' }, sam)
    const samB = await findOrCreateBrewable(db, { name: 'Sam B' }, sam)
    expect((await getBrewable(db, samA))?.createdBy).toBe(sam)
    expect((await getBrewable(db, samA))?.createdByName).toBe('Sam')

    // Kim added neither.
    expect(await mergeBrewable(db, kim, alexA, samA)).toEqual({
      ok: false,
      reason: 'forbidden',
    })
    expect(await getBrewable(db, alexA)).not.toBeNull()
    // Sam added one side, whichever side it is.
    expect(await mergeBrewable(db, sam, samA, alexA)).toEqual({ ok: true })
    expect(await mergeBrewable(db, sam, alexB, samB)).toEqual({ ok: true })
    // What is left keeps the person who added it, and an operator can
    // merge any two.
    expect((await getBrewable(db, alexA))?.createdBy).toBe(userId)
    expect(await mergeBrewable(db, kim, alexA, samB)).toMatchObject({
      reason: 'forbidden',
    })
    expect(await mergeBrewable(db, null, alexA, samB)).toEqual({ ok: true })
  })

  it('moves the recipes, fills in blanks and leaves a forwarding address', async () => {
    const kept = await recipeFor('Guji Natural', 'Bright Side')
    const merged = await recipeFor('Guji Natural Lot 4')
    await editBrewable(
      db,
      userId,
      merged.brewableId,
      details({ name: 'Guji Natural Lot 4', origin: 'Ethiopia' }),
    )

    expect(
      await mergeBrewable(db, userId, merged.brewableId, kept.brewableId),
    ).toEqual({ ok: true })

    expect(await getBrewable(db, merged.brewableId)).toBeNull()
    expect(await redirectedBrewableId(db, merged.brewableId)).toBe(
      kept.brewableId,
    )
    expect(await getBrewable(db, kept.brewableId)).toMatchObject({
      name: 'Guji Natural',
      roaster: 'Bright Side',
      origin: 'Ethiopia',
      recipes: 2,
    })
    expect((await getBranchSummary(db, merged.branchId))!.brewableId).toBe(
      kept.brewableId,
    )
    // The merged coffee's name now leads to the one it was merged into.
    expect(
      await findOrCreateBrewable(db, { name: 'guji natural lot 4' }, null),
    ).toBe(kept.brewableId)
    // Its history comes along, joined by the merge itself.
    const changes = await listBrewableChanges(db, kept.brewableId)
    expect(changes.map((change) => change.kind).sort()).toEqual([
      'edit',
      'merge',
    ])
    expect(changes.find((change) => change.kind === 'merge')!.mergedName).toBe(
      'Guji Natural Lot 4',
    )
  })

  it('follows a chain of merges to the last coffee', async () => {
    const a = await findOrCreateBrewable(db, { name: 'A' }, userId)
    const b = await findOrCreateBrewable(db, { name: 'B' }, userId)
    const c = await findOrCreateBrewable(db, { name: 'C' }, userId)
    await mergeBrewable(db, userId, a, b)
    await mergeBrewable(db, userId, b, c)
    expect(await redirectedBrewableId(db, a)).toBe(c)
    expect(await redirectedBrewableId(db, b)).toBe(c)
    expect(await findOrCreateBrewable(db, { name: 'a' }, null)).toBe(c)
  })

  it('refuses merging a coffee into itself, a tea, or nothing', async () => {
    const coffee = await findOrCreateBrewable(db, { name: 'Coffee' }, null)
    const tea = await findOrCreateBrewable(
      db,
      { name: 'Tea', kind: 'tea' },
      null,
    )
    expect(await mergeBrewable(db, userId, coffee, coffee)).toEqual({
      ok: false,
      reason: 'same',
    })
    expect(await mergeBrewable(db, userId, coffee, tea)).toEqual({
      ok: false,
      reason: 'kind-mismatch',
    })
    expect(await mergeBrewable(db, userId, coffee, 'nope')).toEqual({
      ok: false,
      reason: 'not-found',
    })
  })
})

describe('revertBrewableChange', () => {
  it('puts an edit back', async () => {
    const id = await findOrCreateBrewable(db, { name: 'Guji Natural' }, userId)
    await editBrewable(db, userId, id, details({ name: 'Vandalised' }))
    const [change] = await listBrewableChanges(db, id)
    expect(await revertBrewableChange(db, change!.id)).toEqual({
      ok: true,
      brewableId: id,
    })
    expect((await getBrewable(db, id))!.name).toBe('Guji Natural')
    expect(await listBrewableChanges(db, id)).toEqual([])
    expect(await revertBrewableChange(db, change!.id)).toEqual({
      ok: false,
      reason: 'already-reverted',
    })
  })

  it('undoes a merge: the coffee returns with its recipes', async () => {
    const kept = await recipeFor('Guji Natural')
    const merged = await recipeFor('Kenya AA')
    await mergeBrewable(db, userId, merged.brewableId, kept.brewableId)
    const [change] = await listBrewableChanges(db, kept.brewableId)

    expect(await revertBrewableChange(db, change!.id)).toEqual({
      ok: true,
      brewableId: merged.brewableId,
    })
    expect(await getBrewable(db, merged.brewableId)).toMatchObject({
      name: 'Kenya AA',
      recipes: 1,
    })
    expect((await getBrewable(db, kept.brewableId))!.recipes).toBe(1)
    expect(await redirectedBrewableId(db, merged.brewableId)).toBeNull()
    expect(await findOrCreateBrewable(db, { name: 'Kenya AA' }, null)).toBe(
      merged.brewableId,
    )
  })

  it('reports a change that does not exist', async () => {
    expect(await revertBrewableChange(db, 'nope')).toEqual({
      ok: false,
      reason: 'not-found',
    })
  })
})

describe('matchBrewables', () => {
  it('puts the exact coffee first, then ones with a similar name', async () => {
    const other = await findOrCreateBrewable(
      db,
      { name: 'La Esperanza Lot 12', roaster: 'Someone Else' },
      null,
    )
    const exact = await findOrCreateBrewable(
      db,
      { name: 'La Esperanza Lot 12', roaster: 'Bright Side Roasters' },
      null,
    )
    await findOrCreateBrewable(db, { name: 'Kenya AA' }, null)

    const matches = await matchBrewables(
      db,
      'la esperanza — lot 12',
      'BRIGHT SIDE roasters',
    )
    expect(matches.map((match) => match.id)).toEqual([exact, other])
  })

  it('finds a coffee under a name it used to have', async () => {
    const id = await findOrCreateBrewable(db, { name: 'Guij Natural' }, userId)
    await editBrewable(db, userId, id, details({}))
    const matches = await matchBrewables(db, 'Guij Natural', null)
    expect(matches.map((match) => match.name)).toEqual(['Guji Natural'])
  })

  it('finds nothing for a name with no letters, or an unknown coffee', async () => {
    expect(await matchBrewables(db, '—', null)).toEqual([])
    expect(await matchBrewables(db, 'Nothing like it', null)).toEqual([])
  })
})

describe('the roaster’s page belongs to the shared coffee', () => {
  const PAGE = 'https://roaster.test/harvest-moon'

  it('is set from the first recipe that gives one, and shown on every recipe for the coffee', async () => {
    const first = await recipeFor('Harvest Moon', 'Agro', PAGE)
    expect((await getBrewable(db, first.brewableId))?.pageUrl).toBe(PAGE)

    // A recipe that says nothing about the page still shows the coffee's.
    const second = await recipeFor('Harvest Moon', 'Agro')
    expect(second.brewableId).toBe(first.brewableId)
    expect((await getBranchSummary(db, second.branchId))?.coffee.pageUrl).toBe(
      PAGE,
    )
    // Filling in a blank is not a correction, so nothing is logged.
    expect(await listBrewableChanges(db, first.brewableId)).toEqual([])
  })

  it('is replaced, with a note in the change log, when a recipe gives another', async () => {
    const first = await recipeFor('Harvest Moon', 'Agro', PAGE)
    const other = 'https://roaster.test/harvest-moon-2026'
    const second = await recipeFor('Harvest Moon', 'Agro', other)
    expect((await getBrewable(db, first.brewableId))?.pageUrl).toBe(other)
    expect((await getBranchSummary(db, first.branchId))?.coffee.pageUrl).toBe(
      other,
    )
    expect(second.brewableId).toBe(first.brewableId)
    const [change] = await listBrewableChanges(db, first.brewableId)
    expect(change).toMatchObject({ kind: 'edit', fields: ['pageUrl'] })
    // Putting that change back restores the page it replaced.
    expect(await revertBrewableChange(db, change!.id)).toMatchObject({
      ok: true,
    })
    expect((await getBrewable(db, first.brewableId))?.pageUrl).toBe(PAGE)
  })

  it('is not removed by a recipe that leaves it empty, nor set to anything but a public page', async () => {
    const first = await recipeFor('Harvest Moon', 'Agro', PAGE)
    await recipeFor('Harvest Moon', 'Agro', null)
    expect((await getBrewable(db, first.brewableId))?.pageUrl).toBe(PAGE)
    const plain = await recipeFor('Plain Coffee', null, 'http://roaster.test/x')
    expect((await getBrewable(db, plain.brewableId))?.pageUrl).toBeNull()
  })

  it('can be corrected or removed from the coffee itself', async () => {
    const { brewableId } = await recipeFor('Harvest Moon', 'Agro', PAGE)
    await editBrewable(
      db,
      userId,
      brewableId,
      details({ name: 'Harvest Moon', roaster: 'Agro', pageUrl: null }),
    )
    expect((await getBrewable(db, brewableId))?.pageUrl).toBeNull()
  })

  it('is taken from a coffee merged in when the other has none', async () => {
    const withPage = await recipeFor('Harvest Moon Lot 2', 'Agro', PAGE)
    const kept = await recipeFor('Harvest Moon', 'Agro')
    await mergeBrewable(db, userId, withPage.brewableId, kept.brewableId)
    expect((await getBrewable(db, kept.brewableId))?.pageUrl).toBe(PAGE)
  })
})
