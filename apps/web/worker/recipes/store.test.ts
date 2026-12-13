// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { STARTER_RECIPE, type CoffeeDetails } from '@rebloomify/core'
import type { SessionUser } from '../auth/sessions'
import { editBrewable, getBrewable, mergeBrewable } from '../brewables/store'
import { catalogFacets, searchCatalog } from '../catalog/search'
import { logBrew } from '../brews/store'
import { testDatabase, testUser } from '../testing/d1'
import { devShareFetcher } from './devShareFetcher'
import {
  createIteration,
  deleteBrewable,
  deleteIteration,
  ensureStoredEntry,
  ensureStoredShareLink,
  getIteration,
  getRecipeDetail,
  listIterationsForBrewable,
  listIterationsForUser,
  previewEntryRecipe,
  searchIterations,
  updateIteration,
} from './store'

const LINK = 'https://share-h5.xbloom.com/?id=TESTDYN4242'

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

const coffee = (
  name: string,
  more: Partial<CoffeeDetails> = {},
): CoffeeDetails => ({
  name,
  roaster: null,
  roasterRegion: null,
  origin: null,
  process: null,
  varietal: null,
  ...more,
})

/** Save a recipe and return its ids; fails the test if it is refused. */
async function save(
  owner: SessionUser,
  input: Partial<Parameters<typeof createIteration>[2]>,
) {
  const result = await createIteration(db, owner, {
    name: '',
    message: '',
    recipe: STARTER_RECIPE,
    ...input,
  })
  if (!result.ok) throw new Error(`refused: ${result.reason}`)
  return result
}

beforeEach(async () => {
  db = await testDatabase()
  alex = await person('Alex')
  sam = await person('Sam')
})

describe('a brewable and its recipes', () => {
  it('starts with one root recipe, owned by whoever saved it', async () => {
    const made = await save(alex, {
      name: 'House',
      coffee: coffee('Harvest Moon', { roaster: 'Agro', roast: 4 }),
    })
    const root = await getIteration(db, made.iterationId)
    expect(root).toMatchObject({
      brewableId: made.brewableId,
      baseId: null,
      ownerId: alex.id,
      authorName: 'Alex',
      name: 'House',
      imported: false,
      coffee: { name: 'Harvest Moon', roaster: 'Agro', kind: 'coffee' },
    })
    expect(await getBrewable(db, made.brewableId)).toMatchObject({
      name: 'Harvest Moon',
      roast: 4,
      createdBy: alex.id,
      imported: false,
      rootIterationId: made.iterationId,
      recipes: 1,
    })
  })

  it('needs a coffee name when it is not based on anything', async () => {
    expect(
      await createIteration(db, alex, {
        name: '',
        message: '',
        recipe: STARTER_RECIPE,
      }),
    ).toEqual({ ok: false, reason: 'coffee-required' })
    expect(
      await createIteration(db, alex, {
        name: '',
        message: '',
        recipe: STARTER_RECIPE,
        coffee: coffee('  '),
      }),
    ).toEqual({ ok: false, reason: 'coffee-required' })
  })

  it('bases a second from-scratch recipe for the same coffee on the root', async () => {
    const first = await save(alex, { coffee: coffee('Harvest Moon') })
    // Another spelling of the same coffee, by someone else.
    const second = await save(sam, { coffee: coffee('  harvest MOON ') })
    expect(second.brewableId).toBe(first.brewableId)
    expect((await getIteration(db, second.iterationId))?.baseId).toBe(
      first.iterationId,
    )
    // The coffee stays the first person's, with its details untouched.
    expect((await getBrewable(db, first.brewableId))?.createdBy).toBe(alex.id)
    const all = await listIterationsForBrewable(db, first.brewableId)
    expect(all.map((item) => item.id)).toEqual([
      first.iterationId,
      second.iterationId,
    ])
    expect(all.filter((item) => item.baseId === null)).toHaveLength(1)
  })

  it('puts an iteration in its base’s brewable, and a new recipe for a brewable on its root', async () => {
    const root = await save(alex, { coffee: coffee('Harvest Moon') })
    const child = await save(sam, { baseId: root.iterationId, name: 'Finer' })
    const grandchild = await save(alex, { baseId: child.iterationId })
    const fresh = await save(sam, { brewableId: root.brewableId })
    expect(child.brewableId).toBe(root.brewableId)
    expect((await getIteration(db, grandchild.iterationId))?.baseId).toBe(
      child.iterationId,
    )
    expect((await getIteration(db, fresh.iterationId))?.baseId).toBe(
      root.iterationId,
    )
    expect(
      await createIteration(db, alex, {
        name: '',
        message: '',
        recipe: STARTER_RECIPE,
        baseId: 'nope',
      }),
    ).toEqual({ ok: false, reason: 'not-found' })
  })

  it('shows a recipe with its lineage and what was based on it', async () => {
    const root = await save(alex, { coffee: coffee('Harvest Moon') })
    const child = await save(sam, { baseId: root.iterationId })
    const grandchild = await save(alex, { baseId: child.iterationId })
    const sibling = await save(alex, { baseId: root.iterationId })

    const detail = await getRecipeDetail(db, grandchild.iterationId, null)
    expect(detail?.lineage.map((item) => item.id)).toEqual([
      root.iterationId,
      child.iterationId,
      grandchild.iterationId,
    ])
    expect(detail?.brewable.id).toBe(root.brewableId)
    const top = await getRecipeDetail(db, root.iterationId, null)
    expect(top?.lineage.map((item) => item.id)).toEqual([root.iterationId])
    expect(top?.children.map((item) => item.id).sort()).toEqual(
      [child.iterationId, sibling.iterationId].sort(),
    )
    expect(await getRecipeDetail(db, 'nope', null)).toBeNull()
  })

  it('gives every recipe a code, which finds it however it is typed', async () => {
    const root = await save(alex, { name: 'Coded', coffee: coffee('Moon') })
    const child = await save(sam, { baseId: root.iterationId })
    const code = (await getRecipeDetail(db, root.iterationId, null))!.iteration
      .code
    const other = (await getRecipeDetail(db, child.iterationId, null))!
      .iteration.code
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/)
    expect(other).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/)
    expect(other).not.toBe(code)

    const typed = `${code.slice(0, 4).toLowerCase()}-${code.slice(4)}`
    for (const ref of [code, code.toLowerCase(), typed]) {
      expect((await getRecipeDetail(db, ref, null))?.iteration.id).toBe(
        root.iterationId,
      )
    }
    expect(await getRecipeDetail(db, 'ZZZZZZZZ', null)).toBeNull()
    // Searching for a whole code finds exactly that recipe.
    expect((await searchIterations(db, typed)).map((item) => item.id)).toEqual([
      root.iterationId,
    ])
  })

  it('lists a person’s own recipes and finds recipes by name, author or coffee', async () => {
    const mine = await save(alex, {
      name: 'Slow bloom',
      coffee: coffee('Harvest Moon', { roaster: 'Agro' }),
    })
    await save(sam, { baseId: mine.iterationId, name: 'Quicker' })
    expect(
      (await listIterationsForUser(db, alex.id)).map((item) => item.id),
    ).toEqual([mine.iterationId])
    const found = async (text: string) =>
      (await searchIterations(db, text)).map((item) => item.name).sort()
    expect(await found('slow')).toEqual(['Slow bloom'])
    expect(await found('sam')).toEqual(['Quicker'])
    expect(await found('agro harvest')).toEqual(['Quicker', 'Slow bloom'])
    expect(await found('nothing like this')).toEqual([])
  })
})

describe('changing a recipe', () => {
  it('is its owner’s to do, in place', async () => {
    const made = await save(alex, { coffee: coffee('Harvest Moon') })
    expect(
      await updateIteration(db, alex, made.iterationId, {
        name: 'Renamed',
        recipe: { ...STARTER_RECIPE, grindSize: 50 },
      }),
    ).toEqual({ ok: true })
    const changed = await getIteration(db, made.iterationId)
    expect(changed?.name).toBe('Renamed')
    expect(changed?.recipe.grindSize).toBe(50)
    // What was not mentioned is kept.
    expect(changed?.message).toBe('')

    expect(
      await updateIteration(db, sam, made.iterationId, { name: 'Mine now' }),
    ).toEqual({ ok: false, reason: 'forbidden' })
    expect(await updateIteration(db, alex, 'nope', { name: 'x' })).toEqual({
      ok: false,
      reason: 'not-found',
    })
  })

  it('stops once someone else has brewed it or based a recipe on it', async () => {
    const brewed = await save(alex, { coffee: coffee('Brewed') })
    // Your own brews and your own iterations do not lock it.
    await logBrew(db, alex, brewed.iterationId, { rating: 4, notes: '' })
    await save(alex, { baseId: brewed.iterationId })
    expect(
      await updateIteration(db, alex, brewed.iterationId, {
        name: 'Still mine',
      }),
    ).toEqual({ ok: true })
    await logBrew(db, sam, brewed.iterationId, { rating: 4, notes: '' })
    expect(
      await updateIteration(db, alex, brewed.iterationId, { name: 'Too late' }),
    ).toEqual({ ok: false, reason: 'others-depend' })

    const based = await save(alex, { coffee: coffee('Based on') })
    const mine = await save(alex, { baseId: based.iterationId })
    // Someone else's recipe further down the line counts too.
    await save(sam, { baseId: mine.iterationId })
    expect(
      await updateIteration(db, alex, based.iterationId, { name: 'Too late' }),
    ).toEqual({ ok: false, reason: 'others-depend' })
    const detail = await getRecipeDetail(db, based.iterationId, alex.id)
    expect(detail).toMatchObject({
      editBlock: 'others-depend',
      deleteBlock: 'others-depend',
    })
    expect(await getRecipeDetail(db, based.iterationId, sam.id)).toMatchObject({
      editBlock: 'forbidden',
      deleteBlock: 'forbidden',
    })
  })
})

describe('deleting a recipe', () => {
  it('takes your recipes based on it, and your brews, along', async () => {
    const root = await save(alex, { coffee: coffee('Harvest Moon') })
    const child = await save(alex, { baseId: root.iterationId })
    const grandchild = await save(alex, { baseId: child.iterationId })
    const sibling = await save(sam, { baseId: root.iterationId })
    await logBrew(db, alex, grandchild.iterationId, { rating: 5, notes: '' })
    await db
      .prepare('UPDATE brews SET photo_key = ?1')
      .bind('brews/x/cup.jpg')
      .run()

    expect(await deleteIteration(db, alex.id, child.iterationId)).toEqual({
      ok: true,
      photoKeys: ['brews/x/cup.jpg'],
      brewableId: root.brewableId,
      brewableDeleted: false,
      deleted: 2,
    })
    expect(await getIteration(db, child.iterationId)).toBeNull()
    expect(await getIteration(db, grandchild.iterationId)).toBeNull()
    // What it was not the base of is untouched.
    expect(await getIteration(db, sibling.iterationId)).not.toBeNull()
    expect(await getBrewable(db, root.brewableId)).not.toBeNull()
  })

  it('deletes the brewable when the recipe is its root', async () => {
    const root = await save(alex, { coffee: coffee('Harvest Moon') })
    await save(alex, { baseId: root.iterationId })
    await db
      .prepare('UPDATE brewables SET photo_key = ?1')
      .bind('reblooms/x/bag.jpg')
      .run()
    expect(await deleteIteration(db, alex.id, root.iterationId)).toEqual({
      ok: true,
      photoKeys: ['reblooms/x/bag.jpg'],
      brewableId: root.brewableId,
      brewableDeleted: true,
      deleted: 2,
    })
    expect(await getBrewable(db, root.brewableId)).toBeNull()
    expect(await listIterationsForBrewable(db, root.brewableId)).toEqual([])
  })

  it('is refused for anyone else, and once someone else depends on it', async () => {
    const root = await save(alex, { coffee: coffee('Harvest Moon') })
    expect(await deleteIteration(db, sam.id, root.iterationId)).toEqual({
      ok: false,
      reason: 'forbidden',
    })
    const theirs = await save(sam, { baseId: root.iterationId })
    expect(await deleteIteration(db, alex.id, root.iterationId)).toEqual({
      ok: false,
      reason: 'others-depend',
    })
    // The other person's own recipe is theirs to delete, which frees it.
    expect(await deleteIteration(db, sam.id, theirs.iterationId)).toMatchObject(
      { ok: true, deleted: 1 },
    )
    const brewed = await save(alex, { baseId: root.iterationId })
    await logBrew(db, sam, brewed.iterationId, { rating: 3, notes: '' })
    expect(await deleteIteration(db, alex.id, brewed.iterationId)).toEqual({
      ok: false,
      reason: 'others-depend',
    })
    expect(await deleteIteration(db, alex.id, 'nope')).toEqual({
      ok: false,
      reason: 'not-found',
    })
  })

  it('lets an operator delete anything, whoever depends on it', async () => {
    const root = await save(alex, { coffee: coffee('Harvest Moon') })
    const theirs = await save(sam, { baseId: root.iterationId })
    await logBrew(db, sam, theirs.iterationId, { rating: 3, notes: '' })
    expect(await deleteIteration(db, null, root.iterationId)).toMatchObject({
      ok: true,
      brewableDeleted: true,
      deleted: 2,
    })
    expect(
      await db
        .prepare('SELECT count(*) AS n FROM brews')
        .first<{ n: number }>(),
    ).toEqual({ n: 0 })
  })
})

describe('deleting a brewable', () => {
  it('is its owner’s to do while everything in it is theirs', async () => {
    const root = await save(alex, { coffee: coffee('Harvest Moon') })
    await save(alex, { baseId: root.iterationId })
    expect(await deleteBrewable(db, sam.id, root.brewableId)).toEqual({
      ok: false,
      reason: 'forbidden',
    })
    const theirs = await save(sam, { brewableId: root.brewableId })
    expect(await deleteBrewable(db, alex.id, root.brewableId)).toEqual({
      ok: false,
      reason: 'others-depend',
    })
    await deleteIteration(db, sam.id, theirs.iterationId)
    expect(await deleteBrewable(db, alex.id, root.brewableId)).toMatchObject({
      ok: true,
      brewableDeleted: true,
      deleted: 2,
    })
    expect(await deleteBrewable(db, alex.id, root.brewableId)).toEqual({
      ok: false,
      reason: 'not-found',
    })
  })
})

describe('recipes stored from xBloom', () => {
  it('belong to whoever stored them, with a brewable that keeps xBloom’s details', async () => {
    const stored = await ensureStoredShareLink(db, alex, LINK, devShareFetcher)
    if (!stored.ok) throw new Error(stored.reason)
    const iteration = await getIteration(db, stored.iterationId)
    expect(iteration).toMatchObject({
      ownerId: alex.id,
      baseId: null,
      imported: true,
      message: 'As published on xBloom',
    })
    // Credited to its author on xBloom, not to the person who stored it.
    expect(iteration?.authorName).not.toBe('Alex')
    expect(await getBrewable(db, stored.brewableId)).toMatchObject({
      createdBy: alex.id,
      imported: true,
    })
    // Storing it again, by anyone, finds the same copy.
    expect(await ensureStoredShareLink(db, sam, LINK, devShareFetcher)).toEqual(
      stored,
    )
  })

  it('cannot be changed, only iterated on or deleted', async () => {
    const stored = await ensureStoredShareLink(db, alex, LINK, devShareFetcher)
    if (!stored.ok) throw new Error(stored.reason)
    expect(
      await updateIteration(db, alex, stored.iterationId, { name: 'Mine' }),
    ).toEqual({ ok: false, reason: 'imported' })
    expect(
      await getRecipeDetail(db, stored.iterationId, alex.id),
    ).toMatchObject({ editBlock: 'imported', deleteBlock: null })

    const mine = await save(sam, { baseId: stored.iterationId })
    expect(mine.brewableId).toBe(stored.brewableId)
    // Someone else's iteration now depends on it.
    expect(await deleteIteration(db, alex.id, stored.iterationId)).toEqual({
      ok: false,
      reason: 'others-depend',
    })
    await deleteIteration(db, sam.id, mine.iterationId)
    expect(
      await deleteIteration(db, alex.id, stored.iterationId),
    ).toMatchObject({ ok: true, brewableDeleted: true })
  })

  it('become an iteration on the root when the coffee is already here', async () => {
    // The stand-in's recipe 4242 is for "Dynamic coffee 4242".
    const first = await ensureStoredShareLink(db, alex, LINK, devShareFetcher)
    if (!first.ok) throw new Error(first.reason)
    const name = (await getBrewable(db, first.brewableId))!.name
    await deleteIteration(db, alex.id, first.iterationId)

    const mine = await save(sam, { coffee: coffee(name) })
    const stored = await ensureStoredShareLink(db, alex, LINK, devShareFetcher)
    if (!stored.ok) throw new Error(stored.reason)
    expect(stored.brewableId).toBe(mine.brewableId)
    expect((await getIteration(db, stored.iterationId))?.baseId).toBe(
      mine.iterationId,
    )
    // The coffee is Sam's and was not created from xBloom.
    expect(await getBrewable(db, mine.brewableId)).toMatchObject({
      createdBy: sam.id,
      imported: false,
    })
  })
})

describe('coffees made here are listed in the catalogue', () => {
  const listed = async () =>
    (
      await searchCatalog(db, {
        author: 'rebloom',
        tags: [],
        notTags: [],
        page: 1,
      })
    ).items

  it('lists a new coffee as a ReBloom, standing for its root recipe', async () => {
    const made = await save(alex, {
      coffee: coffee('Harvest Moon', {
        roaster: 'Agro',
        origin: 'Peru, Sumatra',
        process: 'Washed',
        roast: 4,
      }),
    })
    await save(sam, { baseId: made.iterationId })
    const [entry] = await listed()
    expect(entry).toMatchObject({
      sourceId: 'rebloomify',
      title: 'Agro · Harvest Moon',
      author: 'Alex',
      official: false,
      recipeType: 'coffee',
      machine: 'studio',
      roast: 4,
      origins: ['Peru', 'Sumatra'],
      processes: ['Washed'],
      regions: expect.arrayContaining(['Peru', 'Indonesia']) as string[],
      brewableId: made.brewableId,
      iterationId: made.iterationId,
      // Every recipe for the coffee.
      iterations: 2,
    })
    // It is found by searching, and by its tags, like any catalogue entry.
    const found = await searchCatalog(db, {
      q: 'harvest agro',
      tags: ['Washed', 'roast:medium-dark'],
      notTags: [],
      page: 1,
    })
    expect(found.items.map((item) => item.id)).toEqual([entry!.id])
    // xBloom's own recipes are told apart from it.
    for (const author of ['official', 'community'] as const) {
      expect(
        (await searchCatalog(db, { author, tags: [], notTags: [], page: 1 }))
          .items,
      ).toEqual([])
    }
    expect((await catalogFacets(db)).authors).toEqual([
      { value: 'rebloom', count: 1 },
    ])
  })

  it('follows the coffee as it is corrected, merged and deleted', async () => {
    const first = await save(alex, { coffee: coffee('Guij Natural') })
    const second = await save(alex, { coffee: coffee('Guji Lot 4') })
    await editBrewable(db, alex.id, first.brewableId, {
      name: 'Guji Natural',
      roaster: null,
      roasterRegion: null,
      origin: 'Ethiopia',
      process: null,
      varietal: null,
      roast: null,
      pageUrl: null,
    })
    expect((await listed()).map((item) => item.title).sort()).toEqual([
      'Guji Lot 4',
      'Guji Natural',
    ])
    await mergeBrewable(db, alex.id, second.brewableId, first.brewableId)
    expect(await listed()).toMatchObject([
      { title: 'Guji Natural', origins: ['Ethiopia'], iterations: 2 },
    ])
    await deleteBrewable(db, alex.id, first.brewableId)
    expect(await listed()).toEqual([])
  })

  it('acts on the root recipe when its card is favourited, brewed or iterated on', async () => {
    const made = await save(alex, { coffee: coffee('Harvest Moon') })
    const [entry] = await listed()
    expect(await ensureStoredEntry(db, sam, entry!.id)).toEqual({
      ok: true,
      iterationId: made.iterationId,
      brewableId: made.brewableId,
    })
    expect(await previewEntryRecipe(db, entry!.id)).toMatchObject({
      ok: true,
      preview: { existing: { iterationId: made.iterationId } },
    })
  })

  it('leaves a coffee out when xBloom’s own listing already stands for it', async () => {
    await db
      .prepare(
        `INSERT INTO sources (id, name, url) VALUES ('h', 'H', 'https://h.test')`,
      )
      .run()
    await db
      .prepare(
        `INSERT INTO catalog_entries (source_id, external_id, recipe_id, title,
           author, official, recipe_type, machine, origins, varietals,
           processes, flavors, share_url, source_url)
         VALUES ('h', '1', '4243', 'Listed', 'xBloom', 1, 'coffee', 'studio',
           '[]', '[]', '[]', '[]',
           'https://share-h5.xbloom.com/?id=TESTDYN4243', 'https://h.test/1')`,
      )
      .run()
    const entryId = (await db
      .prepare('SELECT id FROM catalog_entries')
      .first<{ id: number }>())!.id
    const stored = await ensureStoredEntry(db, alex, entryId, devShareFetcher)
    expect(stored.ok).toBe(true)
    // The recipe is stored and counted on xBloom's listing…
    const all = await searchCatalog(db, { tags: [], notTags: [], page: 1 })
    expect(all.items).toHaveLength(1)
    expect(all.items[0]).toMatchObject({
      sourceId: 'h',
      brewableId: null,
      iterations: 1,
    })
    expect(all.items[0]!.iterationId).not.toBeNull()
    // …and its coffee is not listed a second time as a ReBloom.
    expect(await listed()).toEqual([])
    // A recipe pasted by link, which xBloom's catalogue does not list, is.
    const pasted = await ensureStoredShareLink(db, alex, LINK, devShareFetcher)
    expect(pasted.ok).toBe(true)
    expect(await listed()).toHaveLength(1)
  })

  it('counts an xBloom recipe nobody has stored as one recipe', async () => {
    await db
      .prepare(
        `INSERT INTO sources (id, name, url) VALUES ('h', 'H', 'https://h.test')`,
      )
      .run()
    await db
      .prepare(
        `INSERT INTO catalog_entries (source_id, external_id, title, author,
           official, recipe_type, origins, varietals, processes, flavors,
           share_url, source_url)
         VALUES ('h', '1', 'Unstored', 'xBloom', 1, 'coffee', '[]', '[]', '[]',
           '[]', 'https://share-h5.xbloom.com/?id=TESTAAAA', 'https://h.test/1')`,
      )
      .run()
    const { items } = await searchCatalog(db, {
      tags: [],
      notTags: [],
      page: 1,
    })
    expect(items[0]).toMatchObject({ iterationId: null, iterations: 1 })
  })
})
