import { Hono, type Context } from 'hono'
import { getCookie } from 'hono/cookie'
import {
  createIterationSchema,
  publishIterationSchema,
  shareLinkSchema,
  updateIterationSchema,
} from '@rebloomify/core'
import {
  getSessionUser,
  SESSION_COOKIE,
  type SessionUser,
} from '../auth/sessions'
import { listFavouriteEntries } from '../catalog/search'
import {
  createIteration,
  deleteIteration,
  ensureStoredEntry,
  ensureStoredShareLink,
  getRecipeDetail,
  listFavouriteIds,
  listFavouriteIterations,
  listIterationsForUser,
  previewEntryRecipe,
  previewShareLink,
  publishIteration,
  redirectedBranch,
  searchIterations,
  setFavourite,
  setIterationFavourite,
  unpublishIteration,
  updateIteration,
} from './store'

type Bindings = { Bindings: Env }

/** HTTP status for each reason a change or deletion is refused. */
export const MUTATION_STATUS = {
  'not-found': 404,
  forbidden: 403,
  imported: 409,
  'others-depend': 409,
} as const

export const INGEST_STATUS = {
  'not-found': 404,
  'not-a-share-link': 400,
  'source-unavailable': 502,
  malformed: 502,
  'no-pours': 422,
  'invalid-recipe': 422,
} as const

/**
 * Build the recipe routes. `shareFetcher` is how recipe records are fetched
 * from xBloom; development and tests substitute fixtures.
 */
export function recipeRoutes(shareFetcher: typeof fetch = fetch) {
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
    const result = await ensureStoredEntry(c.env.DB, user, id, shareFetcher)
    if (!result.ok && result.reason === 'not-found') {
      return c.json({ error: 'not-found' }, 404)
    }
    await setFavourite(c.env.DB, user.id, id, true)
    return c.json({
      favourite: true,
      iterationId: result.ok ? result.iterationId : null,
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

  /** The signed-in person's own recipes. */
  routes.get('/me/iterations', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    return c.json({
      iterations: await listIterationsForUser(c.env.DB, user.id),
    })
  })

  /** Search every stored recipe by name, author, coffee or roaster. */
  routes.get('/recipes', async (c) =>
    c.json({
      recipes: await searchIterations(
        c.env.DB,
        (c.req.query('q') ?? '').slice(0, 80),
      ),
    }),
  )

  /** A recipe's page: it, its brewable, its lineage and what followed. */
  routes.get('/iterations/:id', async (c) => {
    const viewer = await currentUser(c)
    const detail = await getRecipeDetail(
      c.env.DB,
      c.req.param('id'),
      viewer?.id ?? null,
    )
    return detail ? c.json(detail) : c.json({ error: 'not-found' }, 404)
  })

  /** Where a recipe page from before iterations stood alone now leads. */
  routes.get('/branches/:id', async (c) => {
    const iterationId = await redirectedBranch(c.env.DB, c.req.param('id'))
    return iterationId
      ? c.json({ iterationId })
      : c.json({ error: 'not-found' }, 404)
  })

  /** Save a recipe: see `createIterationSchema` for the forms it takes. */
  routes.post('/iterations', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const body = createIterationSchema.safeParse(
      await c.req.json().catch(() => null),
    )
    if (!body.success) return c.json({ error: 'Invalid recipe' }, 400)
    const { fromEntryId, fromShareUrl, ...rest } = body.data

    // Basing a recipe on a catalogue recipe or a share link is the moment
    // that recipe is stored, as the iteration the new one is based on.
    let baseId = rest.baseId
    if (fromEntryId !== undefined || fromShareUrl !== undefined) {
      const stored =
        fromEntryId !== undefined
          ? await ensureStoredEntry(c.env.DB, user, fromEntryId, shareFetcher)
          : await ensureStoredShareLink(
              c.env.DB,
              user,
              fromShareUrl!,
              shareFetcher,
            )
      if (!stored.ok) {
        return c.json({ error: stored.reason }, INGEST_STATUS[stored.reason])
      }
      baseId = stored.iterationId
    }
    const created = await createIteration(c.env.DB, user, {
      ...rest,
      ...(baseId ? { baseId } : {}),
    })
    if (created.ok) {
      return c.json(
        { iterationId: created.iterationId, brewableId: created.brewableId },
        201,
      )
    }
    return c.json(
      { error: created.reason },
      created.reason === 'not-found' ? 404 : 400,
    )
  })

  /** Change your own recipe in place, while nobody else depends on it. */
  routes.patch('/iterations/:id', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const body = updateIterationSchema.safeParse(
      await c.req.json().catch(() => null),
    )
    if (!body.success) return c.json({ error: 'Invalid recipe' }, 400)
    const result = await updateIteration(
      c.env.DB,
      user,
      c.req.param('id'),
      body.data,
    )
    if (result.ok) return c.json({ ok: true })
    return c.json({ error: result.reason }, MUTATION_STATUS[result.reason])
  })

  /**
   * Delete your own recipe and everything based on it, while nobody else
   * depends on it. Deleting a brewable's root deletes the brewable.
   */
  routes.delete('/iterations/:id', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const result = await deleteIteration(c.env.DB, user.id, c.req.param('id'))
    if (!result.ok) {
      return c.json({ error: result.reason }, MUTATION_STATUS[result.reason])
    }
    const media = (c.env as Partial<Env>).MEDIA
    await Promise.all(result.photoKeys.map((key) => media?.delete(key)))
    return c.json({
      brewableId: result.brewableDeleted ? null : result.brewableId,
      deleted: result.deleted,
    })
  })

  /**
   * The recipe behind a pasted xBloom share link, to open in the editor.
   * Stores nothing.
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

  /** Keep the recipe behind a share link as it is, without changing it. */
  routes.post('/share-link/import', async (c) => {
    const user = await currentUser(c)
    if (!user) return signInRequired(c)
    const body = shareLinkSchema.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'not-a-share-link' }, 400)
    const result = await ensureStoredShareLink(
      c.env.DB,
      user,
      body.data.shareUrl,
      shareFetcher,
    )
    if (!result.ok) {
      return c.json({ error: result.reason }, INGEST_STATUS[result.reason])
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
