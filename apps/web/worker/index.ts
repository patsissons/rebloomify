import { Hono } from 'hono'
import {
  catalogQuerySchema,
  editBrewableSchema,
  mergeBrewableSchema,
} from '@rebloomify/core'
import { devAiFetcher } from './ai/devAiFetcher'
import { aiRoutes } from './ai/routes'
import { auth, setSessionCookie } from './auth/routes'
import { sha256Base64Url } from './auth/oidc'
import { createSession, upsertUser } from './auth/sessions'
import { devShareFetcher } from './recipes/devShareFetcher'
import { recipeRoutes } from './recipes/routes'
import { deleteBrewable, deleteIteration } from './recipes/store'
import { brewRoutes } from './brews/routes'
import { deleteBrew, deleteComment } from './brews/store'
import {
  editBrewable,
  mergeBrewable,
  revertBrewableChange,
} from './brewables/store'
import { devHubFetcher, devHubShares } from './hub/devHubFetcher'
import { hubRoutes } from './hub/routes'
import { mediaRoutes } from './media/routes'
import { applyPage, pageFor, ROBOTS, sitemap } from './seo'
import { HUB_SOURCE_ID, mapHubItem } from './catalog/hub'
import {
  catalogFacets,
  rebuildCatalogTags,
  searchCatalog,
  searchTags,
} from './catalog/search'
import { syncAllBrewableEntries } from './catalog/reblooms'
import { syncHubCatalog, upsertCatalogEntries } from './catalog/sync'

const app = new Hono<{ Bindings: Env }>().basePath('/api')

app.get('/health', (c) => c.json({ ok: true, service: 'rebloomify' }))

app.get('/catalog', async (c) => {
  const query = catalogQuerySchema.safeParse(c.req.query())
  if (!query.success) {
    return c.json({ error: 'Invalid catalogue query' }, 400)
  }
  // Results carry live counts (favourites, iterations), so they must not
  // be served stale after someone favourites or remixes a recipe.
  c.header('Cache-Control', 'no-cache')
  return c.json(await searchCatalog(c.env.DB, query.data))
})

app.get('/catalog/facets', async (c) => {
  c.header('Cache-Control', 'public, max-age=300')
  return c.json(await catalogFacets(c.env.DB))
})

app.get('/catalog/tags', async (c) => {
  c.header('Cache-Control', 'public, max-age=300')
  const text = (c.req.query('q') ?? '').slice(0, 60)
  return c.json(await searchTags(c.env.DB, text))
})

app.route('/auth', auth)
// Photos are registered before the route groups below, whose blanket
// "no-store" header would otherwise make every photo uncacheable.
app.route('/', mediaRoutes())
// The fixture-backed fetcher is compiled out of production builds.
app.route('/', recipeRoutes(import.meta.env.DEV ? devShareFetcher : fetch))
app.route('/', brewRoutes(import.meta.env.DEV ? devShareFetcher : fetch))

/**
 * The key that encrypts stored third-party credentials (xBloom hub
 * sessions, AI provider keys). Development and e2e use a fixed key and
 * stand-in services; production needs the HUB_SESSION_KEY secret, and both
 * features are off without it.
 */
const DEV_SECRET_KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='
const secretKey = (env: Env) =>
  import.meta.env.DEV ? DEV_SECRET_KEY : env.HUB_SESSION_KEY
app.route(
  '/',
  hubRoutes(import.meta.env.DEV ? devHubFetcher : fetch, secretKey),
)
app.route('/', aiRoutes(import.meta.env.DEV ? devAiFetcher : fetch, secretKey))

/**
 * Operator-only routes, guarded by the ADMIN_TOKEN secret. Hidden (404)
 * when the secret is not configured.
 */
app.use('/admin/*', async (c, next) => {
  const expected = c.env.ADMIN_TOKEN
  if (!expected) return c.notFound()
  const given = c.req.header('Authorization')?.replace(/^Bearer /, '') ?? ''
  // Compare digests so the check does not leak how much of the token matched.
  const [a, b] = await Promise.all([
    sha256Base64Url(given),
    sha256Base64Url(expected),
  ])
  if (a !== b) return c.json({ error: 'Unauthorized' }, 401)
  await next()
})

// Run the catalogue sync now instead of waiting for the daily schedule.
app.post('/admin/sync', async (c) =>
  c.json({
    ...(await syncHubCatalog(c.env.DB)),
    // Also bring the listing of coffees made here up to date.
    reblooms: await syncAllBrewableEntries(c.env.DB),
  }),
)

// Change a brewable's details on someone's behalf: only its owner can
// otherwise, and not at all when it came from xBloom.
app.patch('/admin/reblooms/:id', async (c) => {
  const body = editBrewableSchema.safeParse(
    await c.req.json().catch(() => null),
  )
  if (!body.success) return c.json({ error: 'Invalid details' }, 400)
  const result = await editBrewable(
    c.env.DB,
    null,
    c.req.param('id'),
    body.data,
  )
  if (result.ok) return c.json({ ok: true })
  return c.json(
    { error: result.reason },
    result.reason === 'duplicate' ? 409 : 404,
  )
})

// Put back one correction to a shared coffee (an edit or a merge).
app.post('/admin/brewable-changes/:id/revert', async (c) => {
  const result = await revertBrewableChange(c.env.DB, c.req.param('id'))
  if (result.ok) return c.json(result)
  return c.json(
    { error: result.reason },
    result.reason === 'not-found' ? 404 : 409,
  )
})

// Merge one shared coffee into another on someone's behalf: people can
// only merge a coffee they added themselves.
app.post('/admin/reblooms/:id/merge', async (c) => {
  const body = mergeBrewableSchema.safeParse(
    await c.req.json().catch(() => null),
  )
  if (!body.success) return c.json({ error: 'Invalid merge' }, 400)
  const result = await mergeBrewable(
    c.env.DB,
    null,
    c.req.param('id'),
    body.data.intoId,
  )
  if (result.ok) return c.json({ brewableId: body.data.intoId })
  return c.json(
    { error: result.reason },
    result.reason === 'not-found' ? 404 : 400,
  )
})

// Take down a recipe (with everything based on it) or a whole brewable,
// whoever owns them and whatever hangs from them.
app.delete('/admin/iterations/:id', async (c) => {
  const result = await deleteIteration(c.env.DB, null, c.req.param('id'))
  if (!result.ok) return c.json({ error: result.reason }, 404)
  const media = (c.env as Partial<Env>).MEDIA
  await Promise.all(result.photoKeys.map((key) => media?.delete(key)))
  return c.json({
    ok: true,
    deleted: result.deleted,
    brewableDeleted: result.brewableDeleted,
  })
})
app.delete('/admin/reblooms/:id', async (c) => {
  const result = await deleteBrewable(c.env.DB, null, c.req.param('id'))
  if (!result.ok) return c.json({ error: result.reason }, 404)
  const media = (c.env as Partial<Env>).MEDIA
  await Promise.all(result.photoKeys.map((key) => media?.delete(key)))
  return c.json({ ok: true, deleted: result.deleted })
})

// Take down a brew (with its photo, likes and comments) or one comment.
app.delete('/admin/brews/:id', async (c) => {
  const removed = await deleteBrew(c.env.DB, null, c.req.param('id'))
  if (!removed) return c.json({ error: 'not-found' }, 404)
  if (removed.photoKey) {
    await (c.env as Partial<Env>).MEDIA?.delete(removed.photoKey)
  }
  return c.json({ ok: true })
})
app.delete('/admin/comments/:id', async (c) =>
  (await deleteComment(c.env.DB, null, c.req.param('id')))
    ? c.json({ ok: true })
    : c.json({ error: 'not-found' }, 404),
)

if (import.meta.env.DEV) {
  // Local development and e2e only: load hub-shaped items without calling
  // xBloom. Goes through the same mapper and upsert as the real sync.
  app.post('/dev/seed', async (c) => {
    const items = await c.req.json<unknown[]>()
    const entries = items.flatMap((item) => mapHubItem(item, 'coffee') ?? [])
    await upsertCatalogEntries(c.env.DB, HUB_SOURCE_ID, entries)
    // Coffees made in a database from before they were listed.
    await syncAllBrewableEntries(c.env.DB)
    await rebuildCatalogTags(c.env.DB)
    return c.json({ stored: entries.length })
  })

  // Local development and e2e only: sign in as a fixture user without the
  // identity broker. Uses the same user and session code as a real sign-in.
  app.post('/dev/login', async (c) => {
    // `?as=name` signs in a different fixture user (for multi-user tests).
    const who = (c.req.query('as') ?? 'tester').replace(/[^a-z0-9]/gi, '')
    const userId = await upsertUser(c.env.DB, {
      sub: `dev:${who}`,
      provider: 'dev',
      email: `${who}@example.com`,
      emailVerified: true,
      name: who === 'tester' ? 'Test Brewer' : `Test ${who}`,
      picture: null,
    })
    setSessionCookie(c, await createSession(c.env.DB, userId))
    return c.json({ ok: true })
  })

  // Stands in for xBloom's recipe endpoint when the browser fetches a
  // recipe itself (evidence for a draft), so tests never contact xBloom.
  app.post('/dev/xbloom/RecipeDetail.html', async (c) =>
    devShareFetcher('https://client-api.xbloom.com/RecipeDetail.html', {
      method: 'POST',
      body: await c.req.text(),
    }),
  )

  // E2e only: what has been submitted to the stand-in hub.
  app.get('/dev/hub-shares', (c) => c.json(devHubShares()))

  // Local development only: run the real hub sync on demand.
  app.post('/dev/sync', async (c) => c.json(await syncHubCatalog(c.env.DB)))
}

export const CANONICAL_HOST = 'rebloomify.com'
const REDIRECTED_HOSTS = new Set([
  'www.rebloomify.com',
  'rebloomify.app',
  'www.rebloomify.app',
])

/** Where a request for a non-canonical hostname should go, if anywhere. */
export function canonicalRedirect(requestUrl: string): string | null {
  const url = new URL(requestUrl)
  if (!REDIRECTED_HOSTS.has(url.hostname)) return null
  url.protocol = 'https:'
  url.hostname = CANONICAL_HOST
  url.port = ''
  return url.toString()
}

export default {
  async fetch(request, env, ctx) {
    // Sign-in only works on the canonical origin, so everything else
    // redirects there first.
    const redirect = canonicalRedirect(request.url)
    if (redirect) return Response.redirect(redirect, 301)

    const { pathname } = new URL(request.url)
    if (pathname.startsWith('/api/')) return app.fetch(request, env, ctx)
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return env.ASSETS.fetch(request)
    }
    if (pathname === '/robots.txt') {
      return new Response(ROBOTS, {
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      })
    }
    if (pathname === '/sitemap.xml') {
      return new Response(await sitemap(env.DB), {
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        },
      })
    }
    // Recipes, coffees and profiles are sent with their own title, summary
    // and content, for search engines and link previews (see worker/seo).
    const page = await pageFor(env.DB, pathname).catch(() => null)
    if (!page) return env.ASSETS.fetch(request)
    if (page.redirect) {
      return Response.redirect(
        new URL(page.redirect, request.url).toString(),
        301,
      )
    }
    // Ask for the app's HTML afresh: a "not modified" answer has no body
    // to put the page into.
    const headers = new Headers(request.headers)
    headers.delete('If-None-Match')
    headers.delete('If-Modified-Since')
    const html = await env.ASSETS.fetch(new Request(request.url, { headers }))
    const type = html.headers.get('Content-Type') ?? ''
    return html.ok && type.includes('text/html') ? applyPage(html, page) : html
  },
  async scheduled(_controller, env) {
    const result = await syncHubCatalog(env.DB)
    // A safety net: coffees made here are listed as they change.
    const reblooms = await syncAllBrewableEntries(env.DB)
    console.log('catalogue sync', JSON.stringify({ ...result, reblooms }))
  },
} satisfies ExportedHandler<Env>

export { app }
