// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { STARTER_RECIPE } from '@rebloomify/core'
import type { SessionUser } from '../auth/sessions'
import { getBrewable } from '../brewables/store'
import { logBrew } from '../brews/store'
import { testDatabase, testUser } from '../testing/d1'
import {
  addIteration,
  createBranch,
  deleteBranch,
  getBranchDetail,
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

const make = async (
  owner: SessionUser,
  coffee: string | null,
  fromIterationId?: string,
) => {
  const made = await createBranch(db, owner, {
    title: `${owner.name}'s recipe`,
    recipe: STARTER_RECIPE,
    message: '',
    description: '',
    ...(fromIterationId ? { fromIterationId } : {}),
    coffee: {
      name: coffee,
      roaster: null,
      roasterRegion: null,
      origin: null,
      process: null,
      varietal: null,
    },
  })
  const row = await db
    .prepare('SELECT brewable_id FROM branches WHERE id = ?1')
    .bind(made!.branchId)
    .first<{ brewable_id: string | null }>()
  return { ...made!, brewableId: row!.brewable_id }
}

beforeEach(async () => {
  db = await testDatabase()
  alex = await person('Alex')
  sam = await person('Sam')
})

describe('deleteBranch', () => {
  it('deletes a recipe nothing depends on, and its coffee when it was the only one', async () => {
    const recipe = await make(alex, 'Harvest Moon')
    await db
      .prepare('UPDATE branches SET photo_key = ?2 WHERE id = ?1')
      .bind(recipe.branchId, 'branches/x/photo.jpg')
      .run()

    expect(await deleteBranch(db, alex.id, recipe.branchId)).toEqual({
      ok: true,
      photoKeys: ['branches/x/photo.jpg'],
      brewableId: recipe.brewableId,
      brewableDeleted: true,
    })
    expect(await getBranchDetail(db, recipe.branchId)).toBeNull()
    expect(await getBrewable(db, recipe.brewableId!)).toBeNull()
    // Gone means gone: a second try finds nothing.
    expect(await deleteBranch(db, alex.id, recipe.branchId)).toEqual({
      ok: false,
      reason: 'not-found',
    })
  })

  it('keeps a coffee that has another recipe', async () => {
    const mine = await make(alex, 'Shared Coffee')
    const theirs = await make(sam, 'Shared Coffee')
    expect(theirs.brewableId).toBe(mine.brewableId)

    expect(await deleteBranch(db, alex.id, mine.branchId)).toMatchObject({
      ok: true,
      brewableDeleted: false,
    })
    expect(await getBrewable(db, mine.brewableId!)).not.toBeNull()
    expect(await getBranchDetail(db, theirs.branchId)).not.toBeNull()
  })

  it('is refused for anyone but the owner', async () => {
    const recipe = await make(alex, null)
    expect(await deleteBranch(db, sam.id, recipe.branchId)).toEqual({
      ok: false,
      reason: 'forbidden',
    })
  })

  it('is refused once something depends on the recipe', async () => {
    const edited = await make(alex, null)
    await addIteration(db, alex, edited.branchId, {
      recipe: { ...STARTER_RECIPE, grindSize: 50 },
      message: '',
    })
    expect(await deleteBranch(db, alex.id, edited.branchId)).toMatchObject({
      reason: 'has-iterations',
    })

    const brewed = await make(alex, null)
    await logBrew(db, sam, brewed.iterationId, { rating: 4, notes: '' })
    expect(await deleteBranch(db, alex.id, brewed.branchId)).toMatchObject({
      reason: 'has-brews',
    })

    const remixed = await make(alex, null)
    await make(sam, null, remixed.iterationId)
    expect(await deleteBranch(db, alex.id, remixed.branchId)).toMatchObject({
      reason: 'has-remixes',
    })

    const liked = await make(alex, null)
    const favourite = (userId: string) =>
      db
        .prepare(
          `INSERT INTO iteration_favourites (user_id, iteration_id, created_at)
           VALUES (?1, ?2, 0)`,
        )
        .bind(userId, liked.iterationId)
        .run()
    // Your own favourite does not stand in the way; someone else's does.
    await favourite(alex.id)
    await favourite(sam.id)
    expect(await deleteBranch(db, alex.id, liked.branchId)).toMatchObject({
      reason: 'has-favourites',
    })
    await db
      .prepare('DELETE FROM iteration_favourites WHERE user_id = ?1')
      .bind(sam.id)
      .run()
    expect(await deleteBranch(db, alex.id, liked.branchId)).toMatchObject({
      ok: true,
    })
  })

  it('lets an operator delete any recipe: brews go, remixes stay', async () => {
    const recipe = await make(alex, 'Operator Coffee')
    await logBrew(db, sam, recipe.iterationId, { rating: 4, notes: '' })
    await db
      .prepare('UPDATE brews SET photo_key = ?1')
      .bind('brews/x/cup.jpg')
      .run()
    const remix = await make(sam, 'Operator Coffee', recipe.iterationId)

    expect(await deleteBranch(db, null, recipe.branchId)).toEqual({
      ok: true,
      photoKeys: ['brews/x/cup.jpg'],
      brewableId: recipe.brewableId,
      brewableDeleted: false,
    })
    const kept = await getBranchDetail(db, remix.branchId)
    expect(kept).not.toBeNull()
    expect(
      await db
        .prepare('SELECT count(*) AS n FROM brews')
        .first<{ n: number }>(),
    ).toEqual({ n: 0 })
  })
})
