import { Hono } from 'hono'
import { catalogQuerySchema } from '@rebloomify/core'
import { auth, setSessionCookie } from './auth/routes'
import { createSession, upsertUser } from './auth/sessions'
import { HUB_SOURCE_ID, mapHubItem } from './catalog/hub'
import { catalogFacets, searchCatalog } from './catalog/search'
import { syncHubCatalog, upsertCatalogEntries } from './catalog/sync'

const app = new Hono<{ Bindings: Env }>().basePath('/api')

app.get('/health', (c) => c.json({ ok: true, service: 'rebloomify' }))

app.get('/catalog', async (c) => {
  const query = catalogQuerySchema.safeParse(c.req.query())
  if (!query.success) {
    return c.json({ error: 'Invalid catalogue query' }, 400)
  }
  c.header('Cache-Control', 'public, max-age=60')
  return c.json(await searchCatalog(c.env.DB, query.data))
})

app.get('/catalog/facets', async (c) => {
  c.header('Cache-Control', 'public, max-age=300')
  return c.json(await catalogFacets(c.env.DB))
})

app.route('/auth', auth)

if (import.meta.env.DEV) {
  // Local development and e2e only: load hub-shaped items without calling
  // xBloom. Goes through the same mapper and upsert as the real sync.
  app.post('/dev/seed', async (c) => {
    const items = await c.req.json<unknown[]>()
    const entries = items.flatMap((item) => mapHubItem(item, 'coffee') ?? [])
    await upsertCatalogEntries(c.env.DB, HUB_SOURCE_ID, entries)
    return c.json({ stored: entries.length })
  })

  // Local development and e2e only: sign in as a fixture user without the
  // identity broker. Uses the same user and session code as a real sign-in.
  app.post('/dev/login', async (c) => {
    const userId = await upsertUser(c.env.DB, {
      sub: 'dev:tester',
      provider: 'dev',
      email: 'tester@example.com',
      emailVerified: true,
      name: 'Test Brewer',
      picture: null,
    })
    setSessionCookie(c, await createSession(c.env.DB, userId))
    return c.json({ ok: true })
  })

  // Local development only: run the real hub sync on demand.
  app.post('/dev/sync', async (c) => c.json(await syncHubCatalog(c.env.DB)))
}

export default {
  fetch: app.fetch,
  async scheduled(_controller, env) {
    const result = await syncHubCatalog(env.DB)
    console.log('catalogue sync', JSON.stringify(result))
  },
} satisfies ExportedHandler<Env>

export { app }
