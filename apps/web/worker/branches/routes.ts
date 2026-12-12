import { Hono, type Context } from 'hono'
import { getCookie } from 'hono/cookie'
import {
  createBranchSchema,
  createIterationSchema,
  publishIterationSchema,
  shareLinkSchema,
  updateBranchSchema,
} from '@rebloomify/core'
import {
  getSessionUser,
  SESSION_COOKIE,
  type SessionUser,
} from '../auth/sessions'
import { listFavouriteEntries } from '../catalog/search'
import {
  addIteration,
  createBranch,
  ensureUpstreamForEntry,
  ensureUpstreamForShareLink,
  previewShareLink,
  getBranchDetail,
  getBranchSummary,
  getIteration,
  listBranchesForUser,
  searchBranches,
  listFavouriteIds,
  listFavouriteIterations,
  previewEntryRecipe,
  publishIteration,
  setFavourite,
  setIterationFavourite,
  unpublishIteration,
  updateBranch,
} from './store'

type Bindings = { Bindings: Env }

export const INGEST_STATUS = {
  'not-found': 404,
  'not-a-share-link': 400,
  'source-unavailable': 502,
  malformed: 502,
  'no-pours': 422,
  'invalid-recipe': 422,
} as const

/**
 * Build the branch routes. `shareFetcher` is how recipe records are fetched
 * from xBloom; development and tests substitute fixtures.
 */
export function branchRoutes(shareFetcher: typeof fetch = fetch) {
  const routes = new Hono<Bindings>()

  const currentUser = (c: Context<Bindings>): Promise<SessionUser | null> =>
    getSessionUser(c.env.DB, getCookie(c, SESSION_COOKIE))
  const signInRequired = (c: Context<Bindings>) =>
    c.json({ error: 'Sign in required' }, 401)
  const entryId = (c: Context<Bindings>): number | null => {
    const id = Number(c.req.param('id'))
    return Number.isInteger(id) && id > 0 ? id : null
  }

  // Everything here is per-person or changes with every save.
  routes.use('*', async (c, next) => {
    await next()
    c.header('Cache-Control', 'no-store')
  })

  /**
   * A catalogue recipe's parameters, to open in the remix editor. Stores
   * nothing: the recipe is only kept if the user saves a remix of it.
   */
  routes.get('/catalog/:id/recipe', async (c) => {
    if (!(await currentUser(c))) return signInRequired(c)
    const id = entryId(c)
    if (!id) return c.json({ error: 'not-found' }, 404)
    const result = await previewEntryRecipe(c.env.DB, id, shareFetcher)
    if (!result.ok) {
      return c.json({ error: result.reason }, INGEST_STATUS[result.reason])
    }
    return c.json(result.preview)
  })

  routes.put('/catalog/:id/favourite', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const id = entryId(c)
    if (!id) return c.json({ error: 'not-found' }, 404)
    // Favouriting also stores the recipe, so it can be brewed or remixed
    // later. A recipe that cannot be loaded can still be a favourite.
    const result = await ensureUpstreamForEntry(c.env.DB, id, shareFetcher)
    if (!result.ok && result.reason === 'not-found') {
      return c.json({ error: 'not-found' }, 404)
    }
    await setFavourite(c.env.DB, user.id, id, true)
    return c.json({
      favourite: true,
      branchId: result.ok ? result.branchId : null,
    })
  })

  routes.delete('/catalog/:id/favourite', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const id = entryId(c)
    if (!id) return c.json({ error: 'not-found' }, 404)
    await setFavourite(c.env.DB, user.id, id, false)
    return c.json({ favourite: false })
  })

  routes.get('/me/favourites', async (c) => {
    const user = await currentUser(c)
    if (!user) return c.json({ ids: [], items: [], iterations: [] })
    const [ids, items, iterations] = await Promise.all([
      listFavouriteIds(c.env.DB, user.id),
      c.req.query('items') ? listFavouriteEntries(c.env.DB, user.id) : [],
      listFavouriteIterations(c.env.DB, user.id),
    ])
    return c.json({ ids, items, iterations })
  })

  /** Favourite one exact iteration (PUT) or undo it (DELETE). */
  routes.on(['PUT', 'DELETE'], '/iterations/:id/favourite', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const favourite = c.req.method === 'PUT'
    const found = await setIterationFavourite(
      c.env.DB,
      user.id,
      c.req.param('id'),
      favourite,
    )
    return found ? c.json({ favourite }) : c.json({ error: 'not-found' }, 404)
  })

  routes.get('/me/branches', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    return c.json({ branches: await listBranchesForUser(c.env.DB, user.id) })
  })

  /** Search every stored recipe by title, author, coffee or roaster. */
  routes.get('/recipes', async (c) =>
    c.json({
      recipes: await searchBranches(
        c.env.DB,
        (c.req.query('q') ?? '').slice(0, 80),
      ),
    }),
  )

  routes.get('/branches/:id', async (c) => {
    const branch = await getBranchDetail(c.env.DB, c.req.param('id'))
    return branch ? c.json(branch) : c.json({ error: 'not-found' }, 404)
  })

  routes.get('/iterations/:id', async (c) => {
    const iteration = await getIteration(c.env.DB, c.req.param('id'))
    if (!iteration) return c.json({ error: 'not-found' }, 404)
    const branch = await getBranchSummary(c.env.DB, iteration.branchId)
    return c.json({ iteration, branch })
  })

  routes.post('/branches', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const body = createBranchSchema.safeParse(
      await c.req.json().catch(() => null),
    )
    if (!body.success) return c.json({ error: 'Invalid recipe' }, 400)
    const { fromEntryId, fromIterationId, fromShareUrl, ...rest } = body.data

    // Saving a remix of a catalogue recipe or a share link is the moment
    // that recipe is stored, as the origin the new branch is forked from.
    let origin = fromIterationId
    if (fromEntryId !== undefined || fromShareUrl !== undefined) {
      const upstream =
        fromEntryId !== undefined
          ? await ensureUpstreamForEntry(c.env.DB, fromEntryId, shareFetcher)
          : await ensureUpstreamForShareLink(
              c.env.DB,
              fromShareUrl!,
              shareFetcher,
            )
      if (!upstream.ok) {
        return c.json(
          { error: upstream.reason },
          INGEST_STATUS[upstream.reason],
        )
      }
      origin = upstream.iterationId
    }
    const created = await createBranch(c.env.DB, user, {
      ...rest,
      // No origin at all means a recipe written from scratch.
      ...(origin ? { fromIterationId: origin } : {}),
    })
    return created ? c.json(created, 201) : c.json({ error: 'not-found' }, 404)
  })

  /**
   * The recipe behind a pasted xBloom share link, to open in the remix
   * editor. Stores nothing.
   */
  routes.post('/share-link/preview', async (c) => {
    if (!(await currentUser(c))) return signInRequired(c)
    const body = shareLinkSchema.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'not-a-share-link' }, 400)
    const result = await previewShareLink(
      c.env.DB,
      body.data.shareUrl,
      shareFetcher,
    )
    if (!result.ok) {
      return c.json({ error: result.reason }, INGEST_STATUS[result.reason])
    }
    return c.json(result.preview)
  })

  /** Keep the recipe behind a share link as it is, without remixing it. */
  routes.post('/share-link/import', async (c) => {
    if (!(await currentUser(c))) return signInRequired(c)
    const body = shareLinkSchema.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'not-a-share-link' }, 400)
    const result = await ensureUpstreamForShareLink(
      c.env.DB,
      body.data.shareUrl,
      shareFetcher,
    )
    if (!result.ok) {
      return c.json({ error: result.reason }, INGEST_STATUS[result.reason])
    }
    return c.json({ branchId: result.branchId }, 201)
  })

  /** Change a branch's title or coffee details (roaster, regions). */
  routes.patch('/branches/:id', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const body = updateBranchSchema.safeParse(
      await c.req.json().catch(() => null),
    )
    if (!body.success) return c.json({ error: 'Invalid details' }, 400)
    const result = await updateBranch(
      c.env.DB,
      user,
      c.req.param('id'),
      body.data,
    )
    if (result === 'ok') return c.json({ ok: true })
    return c.json({ error: result }, result === 'forbidden' ? 403 : 404)
  })

  routes.post('/branches/:id/iterations', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const body = createIterationSchema.safeParse(
      await c.req.json().catch(() => null),
    )
    if (!body.success) return c.json({ error: 'Invalid recipe' }, 400)
    const result = await addIteration(
      c.env.DB,
      user,
      c.req.param('id'),
      body.data,
    )
    if (!result.ok) {
      return c.json(
        { error: result.reason },
        result.reason === 'forbidden' ? 403 : 404,
      )
    }
    return c.json({ iterationId: result.iterationId }, 201)
  })

  /** Link an iteration to the xBloom recipe its author recreated from it. */
  routes.post('/iterations/:id/publish', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const body = publishIterationSchema.safeParse(
      await c.req.json().catch(() => null),
    )
    if (!body.success) return c.json({ error: 'not-a-share-link' }, 400)
    const result = await publishIteration(
      c.env.DB,
      user,
      c.req.param('id'),
      body.data,
      shareFetcher,
    )
    if (result.ok) return c.json({ ok: true })
    if (result.reason === 'mismatch') {
      return c.json(
        { error: 'mismatch', xbloomRecipe: result.xbloomRecipe },
        409,
      )
    }
    const status = {
      'not-found': 404,
      forbidden: 403,
      'not-a-share-link': 400,
      'source-unavailable': 502,
      unreadable: 422,
    } as const
    return c.json({ error: result.reason }, status[result.reason])
  })

  routes.delete('/iterations/:id/publish', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const removed = await unpublishIteration(c.env.DB, user, c.req.param('id'))
    return removed ? c.json({ ok: true }) : c.json({ error: 'not-found' }, 404)
  })

  return routes
}
