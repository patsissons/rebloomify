import { Hono, type Context } from 'hono'
import { getCookie } from 'hono/cookie'
import { hubShareSchema, type HubCriteria } from '@rebloomify/core'
import {
  getSessionUser,
  SESSION_COOKIE,
  type SessionUser,
} from '../auth/sessions'
import {
  createQrLogin,
  fetchHubCriteria,
  HubError,
  qrLoginStatus,
  shareOnHub,
} from './client'
import { seal, unseal } from './crypto'

type Bindings = { Bindings: Env }

let cachedCriteria: { at: number; value: HubCriteria } | null = null
const CRITERIA_TTL_MS = 60 * 60 * 1000

/**
 * Sharing recipes on xBloom's Recipe Hub with the user's own hub account.
 * `hubFetcher` is how the hub is reached and `sessionKey` encrypts stored
 * sessions; without a key the feature is switched off (404).
 */
export function hubRoutes(
  hubFetcher: typeof fetch,
  sessionKey: (env: Env) => string | undefined,
) {
  const routes = new Hono<Bindings>()

  const currentUser = (c: Context<Bindings>): Promise<SessionUser | null> =>
    getSessionUser(c.env.DB, getCookie(c, SESSION_COOKIE))

  routes.use('/hub/*', async (c, next) => {
    if (!sessionKey(c.env)) return c.notFound()
    await next()
    c.header('Cache-Control', 'no-store')
  })

  const loadToken = async (
    c: Context<Bindings>,
    userId: string,
  ): Promise<string | null> => {
    const row = await c.env.DB.prepare(
      'SELECT token_cipher, token_nonce FROM hub_sessions WHERE user_id = ?1',
    )
      .bind(userId)
      .first<{ token_cipher: string; token_nonce: string }>()
    if (!row) return null
    return unseal(sessionKey(c.env)!, {
      cipher: row.token_cipher,
      nonce: row.token_nonce,
    })
  }
  const forget = (c: Context<Bindings>, userId: string) =>
    c.env.DB.prepare('DELETE FROM hub_sessions WHERE user_id = ?1')
      .bind(userId)
      .run()

  routes.get('/hub/connection', async (c) => {
    const user = await currentUser(c)
    if (!user) return c.json({ connected: false, userName: null })
    const row = await c.env.DB.prepare(
      'SELECT hub_user_name FROM hub_sessions WHERE user_id = ?1',
    )
      .bind(user.id)
      .first<{ hub_user_name: string | null }>()
    return c.json({ connected: !!row, userName: row?.hub_user_name ?? null })
  })

  /** Start connecting: returns the code to show as a QR for the xBloom app. */
  routes.post('/hub/connect', async (c) => {
    if (!(await currentUser(c)))
      return c.json({ error: 'Sign in required' }, 401)
    try {
      return c.json({ code: await createQrLogin(hubFetcher) })
    } catch {
      return c.json({ error: 'hub-unavailable' }, 502)
    }
  })

  /** Poll a connection; on approval the hub session is stored, encrypted. */
  routes.post('/hub/connect/status', async (c) => {
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    const body = (await c.req.json().catch(() => null)) as {
      code?: unknown
    } | null
    if (
      typeof body?.code !== 'string' ||
      !body.code ||
      body.code.length > 200
    ) {
      return c.json({ error: 'Invalid code' }, 400)
    }
    let result
    try {
      result = await qrLoginStatus(hubFetcher, body.code)
    } catch {
      return c.json({ error: 'hub-unavailable' }, 502)
    }
    if (result.status !== 'approved') return c.json({ status: result.status })

    const sealed = await seal(sessionKey(c.env)!, result.token)
    await c.env.DB.prepare(
      `INSERT INTO hub_sessions
         (user_id, token_cipher, token_nonce, hub_user_name, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (user_id) DO UPDATE SET
         token_cipher = excluded.token_cipher,
         token_nonce = excluded.token_nonce,
         hub_user_name = excluded.hub_user_name,
         created_at = excluded.created_at`,
    )
      .bind(user.id, sealed.cipher, sealed.nonce, result.userName, Date.now())
      .run()
    return c.json({ status: 'approved', userName: result.userName })
  })

  routes.delete('/hub/connect', async (c) => {
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    await forget(c, user.id)
    return c.json({ connected: false })
  })

  /** The hub's form choices. Public data, cached for an hour. */
  routes.get('/hub/criteria', async (c) => {
    if (!cachedCriteria || Date.now() - cachedCriteria.at > CRITERIA_TTL_MS) {
      try {
        cachedCriteria = {
          at: Date.now(),
          value: await fetchHubCriteria(hubFetcher),
        }
      } catch {
        return c.json({ error: 'hub-unavailable' }, 502)
      }
    }
    return c.json(cachedCriteria.value)
  })

  /**
   * Share an iteration on the hub. It must be the user's own and already
   * linked to its xBloom recipe (the hub reads the brew parameters from
   * that link); the body carries only the bean details.
   */
  routes.post('/iterations/:id/hub-share', async (c) => {
    if (!sessionKey(c.env)) return c.notFound()
    c.header('Cache-Control', 'no-store')
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    const details = hubShareSchema.safeParse(
      await c.req.json().catch(() => null),
    )
    if (!details.success) return c.json({ error: 'invalid-details' }, 400)

    const iteration = await c.env.DB.prepare(
      `SELECT i.published_share_url, i.author_id, b.owner_id
       FROM iterations i JOIN branches b ON b.id = i.branch_id WHERE i.id = ?1`,
    )
      .bind(c.req.param('id'))
      .first<{
        published_share_url: string | null
        author_id: string | null
        owner_id: string | null
      }>()
    if (!iteration) return c.json({ error: 'not-found' }, 404)
    if (iteration.owner_id !== user.id || iteration.author_id !== user.id) {
      return c.json({ error: 'forbidden' }, 403)
    }
    if (!iteration.published_share_url) {
      return c.json({ error: 'not-linked' }, 409)
    }
    const token = await loadToken(c, user.id)
    if (!token) return c.json({ error: 'not-connected' }, 409)

    try {
      await shareOnHub(
        hubFetcher,
        token,
        iteration.published_share_url,
        details.data,
      )
    } catch (error) {
      if (!(error instanceof HubError)) throw error
      if (error.code === 401) {
        // The hub session has ended: forget it so the user reconnects.
        await forget(c, user.id)
        return c.json({ error: 'not-connected' }, 409)
      }
      return c.json({ error: 'hub-refused', message: error.message }, 502)
    }
    return c.json({ shared: true })
  })

  return routes
}
