// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { STARTER_RECIPE } from '@rebloomify/core'
import type { SessionUser } from '../auth/sessions'
import { createIteration } from '../recipes/store'
import { testDatabase, testUser } from '../testing/d1'
import {
  addComment,
  deleteBrew,
  deleteComment,
  getBrew,
  getBrewableStats,
  getFollows,
  getUserStats,
  listBrews,
  listComments,
  listFeed,
  logBrew,
  setBrewLike,
  setFollow,
} from './store'

let db: D1Database
let alex: SessionUser
let sam: SessionUser
let kim: SessionUser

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
  kim = await person('Kim')
})

/** A recipe for a coffee (one of its own when none is named). */
let unnamed = 0
async function recipe(owner: SessionUser, coffee: string | null) {
  const made = await createIteration(db, owner, {
    name: `${owner.name}'s ${coffee ?? 'recipe'}`,
    recipe: STARTER_RECIPE,
    message: '',
    coffee: {
      name: coffee ?? `Unnamed coffee ${++unnamed}`,
      roaster: null,
      roasterRegion: null,
      origin: null,
      process: null,
      varietal: null,
    },
  })
  if (!made.ok) throw new Error(made.reason)
  return made
}

/** Log a brew at a time of its own, so "newest first" is unambiguous. */
let clock = 0
async function brew(
  who: SessionUser,
  iterationId: string,
  rating: number | null = null,
) {
  const logged = await logBrew(db, who, iterationId, { rating, notes: '' })
  // Ids carry the time; space them out as real brews are.
  clock += 1
  const id = `${String(clock).padStart(4, '0')}-${logged!.brewId}`
  await db
    .prepare('UPDATE brews SET id = ?2 WHERE id = ?1')
    .bind(logged!.brewId, id)
    .run()
  return id
}

describe('brews as posts', () => {
  it('carries the recipe line, the coffee and the counts', async () => {
    const { iterationId } = await recipe(alex, 'Guji Natural')
    const id = await brew(sam, iterationId, 4)
    await setBrewLike(db, alex.id, id, true)
    await addComment(db, kim, id, 'Looks great')

    expect(await getBrew(db, id, alex.id)).toMatchObject({
      userName: 'Sam',
      recipeLabel: "Alex's Guji Natural",
      iterationId,
      rating: 4,
      headline: '15 g, 1:16, grind 55, 240 ml of water, 3 pours',
      brewableLabel: 'Guji Natural',
      likes: 1,
      comments: 1,
      liked: true,
      photoUrl: null,
    })
    // Someone else, and someone signed out, have not liked it.
    expect((await getBrew(db, id, kim.id))!.liked).toBe(false)
    expect((await getBrew(db, id))!.liked).toBe(false)
    expect(await getBrew(db, 'nope')).toBeNull()
  })

  it('likes once however often it is asked, and unlikes', async () => {
    const { iterationId } = await recipe(alex, null)
    const id = await brew(alex, iterationId)
    expect(await setBrewLike(db, sam.id, id, true)).toBe(true)
    expect(await setBrewLike(db, sam.id, id, true)).toBe(true)
    expect((await getBrew(db, id))!.likes).toBe(1)
    await setBrewLike(db, sam.id, id, false)
    expect((await getBrew(db, id))!.likes).toBe(0)
    expect(await setBrewLike(db, sam.id, 'nope', true)).toBe(false)
  })

  it('removing a brew takes its likes and comments with it', async () => {
    const { iterationId } = await recipe(alex, null)
    const id = await brew(alex, iterationId)
    await setBrewLike(db, sam.id, id, true)
    await addComment(db, sam, id, 'Nice')

    expect(await deleteBrew(db, sam.id, id)).toBe(false)
    expect(await deleteBrew(db, alex.id, id)).toEqual({ photoKey: null })
    expect(await listComments(db, id)).toEqual([])
    const left = await db
      .prepare('SELECT count(*) AS likes FROM brew_likes')
      .first<{ likes: number }>()
    expect(left!.likes).toBe(0)
  })

  it('lets an operator remove any brew', async () => {
    const { iterationId } = await recipe(alex, null)
    const id = await brew(alex, iterationId)
    expect(await deleteBrew(db, null, id)).toEqual({ photoKey: null })
  })
})

describe('comments', () => {
  it('lists oldest first; the author or the brewer can remove one', async () => {
    const { iterationId } = await recipe(alex, null)
    const id = await brew(alex, iterationId)
    const first = await addComment(db, sam, id, 'First')
    const second = await addComment(db, kim, id, 'Second')
    expect(await addComment(db, sam, 'nope', 'Lost')).toBeNull()
    expect((await listComments(db, id)).map((item) => item.userName)).toEqual(
      expect.arrayContaining(['Sam', 'Kim']),
    )

    // Kim did not write Sam's comment and it is not on Kim's brew.
    expect(await deleteComment(db, kim.id, first!.id)).toBe(false)
    expect(await deleteComment(db, sam.id, first!.id)).toBe(true)
    // Alex owns the brew, so can remove Kim's comment on it.
    expect(await deleteComment(db, alex.id, second!.id)).toBe(true)
    expect(await listComments(db, id)).toEqual([])
  })
})

describe('following and the feed', () => {
  it('follows, counts and lists people', async () => {
    expect(await setFollow(db, alex.id, alex.id, true)).toBe('self')
    expect(await setFollow(db, alex.id, 'nope', true)).toBe('not-found')
    expect(await setFollow(db, alex.id, sam.id, true)).toBe('ok')
    expect(await setFollow(db, alex.id, sam.id, true)).toBe('ok')
    await setFollow(db, kim.id, sam.id, true)

    const seenByAlex = await getFollows(db, sam.id, alex.id)
    expect(seenByAlex.followerCount).toBe(2)
    expect(seenByAlex.followingCount).toBe(0)
    expect(seenByAlex.followedByViewer).toBe(true)
    expect(seenByAlex.followers.map((item) => item.name).sort()).toEqual([
      'Alex',
      'Kim',
    ])
    expect((await getFollows(db, alex.id, null)).following).toEqual([
      { id: sam.id, name: 'Sam', picture: null },
    ])

    await setFollow(db, alex.id, sam.id, false)
    expect((await getFollows(db, sam.id, alex.id)).followedByViewer).toBe(false)
  })

  it('shows everyone, or only the people you follow and yourself', async () => {
    const { iterationId } = await recipe(alex, null)
    const byAlex = await brew(alex, iterationId)
    const bySam = await brew(sam, iterationId)
    const byKim = await brew(kim, iterationId)
    await setFollow(db, alex.id, sam.id, true)

    const everyone = await listFeed(db, { scope: 'everyone', viewerId: null })
    expect(everyone.brews.map((item) => item.id)).toEqual([
      byKim,
      bySam,
      byAlex,
    ])
    expect(everyone.nextBefore).toBeNull()

    const following = await listFeed(db, {
      scope: 'following',
      viewerId: alex.id,
    })
    expect(following.brews.map((item) => item.id)).toEqual([bySam, byAlex])
  })

  it('pages with a cursor', async () => {
    const { iterationId } = await recipe(alex, null)
    const ids: string[] = []
    for (let index = 0; index < 5; index++) {
      ids.push(await brew(alex, iterationId))
    }
    const first = await listFeed(db, {
      scope: 'everyone',
      viewerId: null,
      limit: 2,
    })
    expect(first.brews.map((item) => item.id)).toEqual([ids[4], ids[3]])
    expect(first.nextBefore).toBe(ids[3])
    const second = await listFeed(db, {
      scope: 'everyone',
      viewerId: null,
      limit: 2,
      before: first.nextBefore,
    })
    expect(second.brews.map((item) => item.id)).toEqual([ids[2], ids[1]])
    const last = await listFeed(db, {
      scope: 'everyone',
      viewerId: null,
      limit: 2,
      before: second.nextBefore,
    })
    expect(last.brews.map((item) => item.id)).toEqual([ids[0]])
    expect(last.nextBefore).toBeNull()
  })
})

describe('stats', () => {
  it('sums up what a person has brewed', async () => {
    const guji = await recipe(alex, 'Guji Natural')
    const kenya = await recipe(alex, 'Kenya AA')
    const plain = await recipe(alex, null)
    await brew(sam, guji.iterationId, 5)
    await brew(sam, guji.iterationId, 4)
    await brew(sam, kenya.iterationId, 3)
    await brew(sam, plain.iterationId)

    const stats = await getUserStats(db, sam.id)
    expect(stats).toMatchObject({
      brews: 4,
      rating: 4,
      // Every recipe has a coffee now, so three recipes are three coffees.
      brewables: 3,
      recipes: 3,
    })
    // The most brewed first.
    expect(stats.top[0]).toMatchObject({
      label: 'Guji Natural',
      brews: 2,
      rating: 4.5,
    })
    expect(stats.top).toContainEqual(
      expect.objectContaining({ label: 'Kenya AA', brews: 1, rating: 3 }),
    )
    expect(await getUserStats(db, kim.id)).toEqual({
      brews: 0,
      rating: null,
      brewables: 0,
      recipes: 0,
      top: [],
    })
  })

  it('lists one person’s brews of a recipe on their own', async () => {
    const guji = await recipe(alex, 'Guji Natural')
    const other = await recipe(alex, 'Kenya AA')
    await brew(sam, guji.iterationId, 2)
    await brew(kim, guji.iterationId, 5)
    await brew(sam, guji.iterationId, 4)
    await brew(sam, other.iterationId, 1)

    const mine = await listBrews(
      db,
      { iterationId: guji.iterationId },
      { byUserId: sam.id },
    )
    // Newest first, and neither Kim's nor those of another recipe.
    expect(mine.map((item) => [item.userId, item.rating])).toEqual([
      [sam.id, 4],
      [sam.id, 2],
    ])
    expect(await listBrews(db, { iterationId: guji.iterationId })).toHaveLength(
      3,
    )
    expect(
      await listBrews(
        db,
        { iterationId: guji.iterationId },
        { byUserId: alex.id },
      ),
    ).toEqual([])
  })

  it('counts who brewed a coffee and how they rated it', async () => {
    const guji = await recipe(alex, 'Guji Natural')
    const remix = await recipe(sam, 'Guji Natural')
    await brew(sam, guji.iterationId, 5)
    await brew(sam, remix.iterationId, 5)
    await brew(kim, guji.iterationId, 2)
    await brew(kim, guji.iterationId)
    const [first] = await listBrews(db, { iterationId: guji.iterationId })

    expect(await getBrewableStats(db, first!.brewableId)).toEqual({
      brewers: 2,
      ratings: [0, 1, 0, 0, 2],
    })
    expect(await getBrewableStats(db, 'nope')).toEqual({
      brewers: 0,
      ratings: [0, 0, 0, 0, 0],
    })
  })
})
