import { Hono, type Context } from 'hono'
import { getCookie } from 'hono/cookie'
import {
  editBrewableSchema,
  feedScopeSchema,
  logBrewSchema,
  mergeBrewableSchema,
  postCommentSchema,
} from '@rebloomify/core'
import {
  getSessionUser,
  SESSION_COOKIE,
  type SessionUser,
} from '../auth/sessions'
import { INGEST_STATUS, MUTATION_STATUS } from '../recipes/routes'
import {
  brewableDeleteBlock,
  deleteBrewable,
  ensureStoredEntry,
  listIterationsForBrewable,
  listFavouriteIterations,
  listIterationsForUser,
} from '../recipes/store'
import {
  brewableEditBlock,
  editBrewable,
  getBrewable,
  listBrewableChanges,
  mergeBrewable,
  redirectedBrewableId,
  searchBrewables,
} from '../brewables/store'
import {
  addComment,
  deleteBrew,
  deleteComment,
  getBrew,
  getBrewableStats,
  getFollows,
  getPublicUser,
  getUserStats,
  listBrews,
  listComments,
  listFeed,
  logBrew,
  setBrewLike,
  setFollow,
} from './store'

type Bindings = { Bindings: Env }

/**
 * Brew logging, the feed (likes, comments, follows), shared coffees and
 * public profiles. `shareFetcher` is how a catalogue recipe is fetched from
 * xBloom the first time it is brewed.
 */
export function brewRoutes(shareFetcher: typeof fetch = fetch) {
  const routes = new Hono<Bindings>()

  const currentUser = (c: Context<Bindings>): Promise<SessionUser | null> =>
    getSessionUser(c.env.DB, getCookie(c, SESSION_COOKIE))
  const signInRequired = (c: Context<Bindings>) =>
    c.json({ error: 'Sign in required' }, 401)
  const brewBody = async (c: Context<Bindings>) =>
    logBrewSchema.safeParse(await c.req.json().catch(() => null))

  routes.use('*', async (c, next) => {
    await next()
    c.header('Cache-Control', 'no-store')
  })

  /** Log a brew of one exact iteration. */
  routes.post('/iterations/:id/brews', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const body = await brewBody(c)
    if (!body.success) return c.json({ error: 'Invalid brew' }, 400)
    const logged = await logBrew(c.env.DB, user, c.req.param('id'), body.data)
    return logged ? c.json(logged, 201) : c.json({ error: 'not-found' }, 404)
  })

  /**
   * Log a brew of a catalogue recipe. Brewing it is one of the actions that
   * stores the recipe, so the brew has an exact iteration to refer to.
   */
  routes.post('/catalog/:id/brews', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const id = Number(c.req.param('id'))
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: 'not-found' }, 404)
    }
    const body = await brewBody(c)
    if (!body.success) return c.json({ error: 'Invalid brew' }, 400)
    const upstream = await ensureStoredEntry(c.env.DB, user, id, shareFetcher)
    if (!upstream.ok) {
      return c.json({ error: upstream.reason }, INGEST_STATUS[upstream.reason])
    }
    const logged = await logBrew(
      c.env.DB,
      user,
      upstream.iterationId,
      body.data,
    )
    return logged ? c.json(logged, 201) : c.json({ error: 'not-found' }, 404)
  })

  routes.delete('/brews/:id', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const removed = await deleteBrew(c.env.DB, user.id, c.req.param('id'))
    if (!removed) return c.json({ error: 'not-found' }, 404)
    if (removed.photoKey) {
      await (c.env as Partial<Env>).MEDIA?.delete(removed.photoKey)
    }
    return c.json({ ok: true })
  })

  /** One brew with its comments. */
  routes.get('/brews/:id', async (c) => {
    const viewer = await currentUser(c)
    const brew = await getBrew(c.env.DB, c.req.param('id'), viewer?.id)
    if (!brew) return c.json({ error: 'not-found' }, 404)
    return c.json({ brew, comments: await listComments(c.env.DB, brew.id) })
  })

  /**
   * The feed, newest first. `scope=following` is the brews of the people
   * the viewer follows (and their own), so it needs an account.
   */
  routes.get('/feed', async (c) => {
    const scope = feedScopeSchema.safeParse(c.req.query('scope') ?? 'everyone')
    if (!scope.success) return c.json({ error: 'Invalid scope' }, 400)
    const viewer = await currentUser(c)
    if (scope.data !== 'everyone' && !viewer) return signInRequired(c)
    return c.json(
      await listFeed(c.env.DB, {
        scope: scope.data,
        viewerId: viewer?.id ?? null,
        before: c.req.query('before')?.slice(0, 40) || null,
      }),
    )
  })

  const like = (liked: boolean) => async (c: Context<Bindings>) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const found = await setBrewLike(
      c.env.DB,
      user.id,
      c.req.param('id')!,
      liked,
    )
    return found ? c.json({ liked }) : c.json({ error: 'not-found' }, 404)
  }
  routes.put('/brews/:id/like', like(true))
  routes.delete('/brews/:id/like', like(false))

  routes.post('/brews/:id/comments', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const body = postCommentSchema.safeParse(
      await c.req.json().catch(() => null),
    )
    if (!body.success) return c.json({ error: 'Invalid comment' }, 400)
    const comment = await addComment(
      c.env.DB,
      user,
      c.req.param('id'),
      body.data.body,
    )
    return comment ? c.json(comment, 201) : c.json({ error: 'not-found' }, 404)
  })

  /** Its author can remove a comment, and so can the brew's owner. */
  routes.delete('/comments/:id', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const removed = await deleteComment(c.env.DB, user.id, c.req.param('id'))
    return removed ? c.json({ ok: true }) : c.json({ error: 'not-found' }, 404)
  })

  const follow = (following: boolean) => async (c: Context<Bindings>) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const result = await setFollow(
      c.env.DB,
      user.id,
      c.req.param('id')!,
      following,
    )
    if (result === 'ok') return c.json({ following })
    return c.json({ error: result }, result === 'self' ? 400 : 404)
  }
  routes.put('/users/:id/follow', follow(true))
  routes.delete('/users/:id/follow', follow(false))

  routes.get('/me/brews', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    return c.json({
      brews: await listBrews(
        c.env.DB,
        { userId: user.id },
        { viewerId: user.id },
      ),
    })
  })

  /**
   * Brews of one exact recipe. With `?mine=1`, only the brews of the
   * person asking (none when signed out).
   */
  routes.get('/iterations/:id/brews', async (c) => {
    const viewer = await currentUser(c)
    const mine = c.req.query('mine') === '1'
    if (mine && !viewer) return c.json({ brews: [] })
    return c.json({
      brews: await listBrews(
        c.env.DB,
        { iterationId: c.req.param('id') },
        { viewerId: viewer?.id, ...(mine ? { byUserId: viewer?.id } : {}) },
      ),
    })
  })

  /** A person's public page. */
  routes.get('/users/:id', async (c) => {
    const user = await getPublicUser(c.env.DB, c.req.param('id'))
    if (!user) return c.json({ error: 'not-found' }, 404)
    const viewer = await currentUser(c)
    const [iterations, brews, stats, follows, favourites] = await Promise.all([
      listIterationsForUser(c.env.DB, user.id),
      listBrews(
        c.env.DB,
        { userId: user.id },
        { limit: 30, viewerId: viewer?.id },
      ),
      getUserStats(c.env.DB, user.id),
      getFollows(c.env.DB, user.id, viewer?.id ?? null),
      listFavouriteIterations(c.env.DB, user.id),
    ])
    return c.json({ user, iterations, brews, stats, favourites, ...follows })
  })

  routes.get('/reblooms', async (c) =>
    c.json({
      brewables: await searchBrewables(
        c.env.DB,
        (c.req.query('q') ?? '').slice(0, 80),
      ),
    }),
  )

  /**
   * A coffee that was merged into another answers with the one it was
   * merged into (whose id differs from the one asked for).
   */
  routes.get('/reblooms/:id', async (c) => {
    const asked = c.req.param('id')
    const id = (await redirectedBrewableId(c.env.DB, asked)) ?? asked
    const brewable = await getBrewable(c.env.DB, id)
    if (!brewable) return c.json({ error: 'not-found' }, 404)
    const viewer = await currentUser(c)
    const [iterations, brews, changes, stats, deleteBlock] = await Promise.all([
      listIterationsForBrewable(c.env.DB, brewable.id),
      listBrews(
        c.env.DB,
        { brewableId: brewable.id },
        { limit: 30, viewerId: viewer?.id },
      ),
      listBrewableChanges(c.env.DB, brewable.id),
      getBrewableStats(c.env.DB, brewable.id),
      brewableDeleteBlock(c.env.DB, brewable.id, viewer?.id ?? null),
    ])
    return c.json({
      brewable,
      iterations,
      brews,
      changes,
      stats,
      editBlock: viewer
        ? brewableEditBlock(
            {
              created_by: brewable.createdBy,
              imported: brewable.imported ? 1 : 0,
            },
            viewer.id,
          )
        : 'forbidden',
      deleteBlock,
    })
  })

  /** Change a brewable's details. Only its owner may. */
  routes.patch('/reblooms/:id', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const body = editBrewableSchema.safeParse(
      await c.req.json().catch(() => null),
    )
    if (!body.success) return c.json({ error: 'Invalid details' }, 400)
    const result = await editBrewable(
      c.env.DB,
      user.id,
      c.req.param('id'),
      body.data,
    )
    if (result.ok) return c.json({ ok: true })
    if (result.reason === 'duplicate') {
      return c.json({ error: 'duplicate', brewableId: result.brewableId }, 409)
    }
    return c.json({ error: result.reason }, MUTATION_STATUS[result.reason])
  })

  /**
   * Delete a brewable with every recipe for it. Its owner can while nobody
   * else has a recipe for it or has brewed one.
   */
  routes.delete('/reblooms/:id', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const result = await deleteBrewable(c.env.DB, user.id, c.req.param('id'))
    if (!result.ok) {
      return c.json({ error: result.reason }, MUTATION_STATUS[result.reason])
    }
    const media = (c.env as Partial<Env>).MEDIA
    await Promise.all(result.photoKeys.map((key) => media?.delete(key)))
    return c.json({ ok: true, deleted: result.deleted })
  })

  /** Merge a brewable into another. The owner of either one may. */
  routes.post('/reblooms/:id/merge', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const body = mergeBrewableSchema.safeParse(
      await c.req.json().catch(() => null),
    )
    if (!body.success) return c.json({ error: 'Invalid merge' }, 400)
    const result = await mergeBrewable(
      c.env.DB,
      user.id,
      c.req.param('id'),
      body.data.intoId,
    )
    if (result.ok) return c.json({ brewableId: body.data.intoId })
    return c.json(
      { error: result.reason },
      result.reason === 'not-found'
        ? 404
        : result.reason === 'forbidden'
          ? 403
          : 400,
    )
  })

  return routes
}
