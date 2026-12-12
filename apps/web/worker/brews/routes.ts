import { Hono, type Context } from 'hono'
import { getCookie } from 'hono/cookie'
import {
  attachBrewableSchema,
  editBrewableSchema,
  logBrewSchema,
  mergeBrewableSchema,
} from '@rebloomify/core'
import {
  getSessionUser,
  SESSION_COOKIE,
  type SessionUser,
} from '../auth/sessions'
import { INGEST_STATUS } from '../branches/routes'
import {
  ensureUpstreamForEntry,
  listBranchesForBrewable,
  listBranchesForUser,
} from '../branches/store'
import {
  attachBranchToBrewable,
  editBrewable,
  getBrewable,
  listBrewableChanges,
  mergeBrewable,
  redirectedBrewableId,
  searchBrewables,
} from '../brewables/store'
import { deleteBrew, getPublicUser, listBrews, logBrew } from './store'

type Bindings = { Bindings: Env }

/**
 * Brew logging, shared coffees and public profiles. `shareFetcher` is how a
 * catalogue recipe is fetched from xBloom the first time it is brewed.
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
    const upstream = await ensureUpstreamForEntry(c.env.DB, id, shareFetcher)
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
    const removed = await deleteBrew(c.env.DB, user, c.req.param('id'))
    return removed ? c.json({ ok: true }) : c.json({ error: 'not-found' }, 404)
  })

  routes.get('/me/brews', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    return c.json({ brews: await listBrews(c.env.DB, { userId: user.id }) })
  })

  routes.get('/branches/:id/brews', async (c) =>
    c.json({
      brews: await listBrews(c.env.DB, { branchId: c.req.param('id') }),
    }),
  )

  /** A person's public page. */
  routes.get('/users/:id', async (c) => {
    const user = await getPublicUser(c.env.DB, c.req.param('id'))
    if (!user) return c.json({ error: 'not-found' }, 404)
    const [branches, brews] = await Promise.all([
      listBranchesForUser(c.env.DB, user.id),
      listBrews(c.env.DB, { userId: user.id }, 30),
    ])
    return c.json({ user, branches, brews })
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
    const [branches, brews, changes] = await Promise.all([
      listBranchesForBrewable(c.env.DB, brewable.id),
      listBrews(c.env.DB, { brewableId: brewable.id }, 30),
      listBrewableChanges(c.env.DB, brewable.id),
    ])
    return c.json({ brewable, branches, brews, changes })
  })

  /** Correct a shared coffee's details. Open to anyone signed in. */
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
    return result.reason === 'duplicate'
      ? c.json({ error: 'duplicate', brewableId: result.brewableId }, 409)
      : c.json({ error: 'not-found' }, 404)
  })

  /** Merge a shared coffee into another one. Open to anyone signed in. */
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
      result.reason === 'not-found' ? 404 : 400,
    )
  })

  /** Attach a recipe to a coffee by hand. */
  routes.put('/branches/:id/brewable', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const body = attachBrewableSchema.safeParse(
      await c.req.json().catch(() => null),
    )
    if (!body.success) return c.json({ error: 'Invalid brewable' }, 400)
    const result = await attachBranchToBrewable(
      c.env.DB,
      user.id,
      c.req.param('id'),
      body.data,
    )
    if (result === 'ok') return c.json({ ok: true })
    return c.json({ error: result }, result === 'forbidden' ? 403 : 404)
  })

  return routes
}
