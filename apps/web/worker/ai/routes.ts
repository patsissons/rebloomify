import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { scanLabelRequestSchema } from '@rebloomify/core'
import { randomToken, safeReturnTo, sha256Base64Url } from '../auth/oidc'
import {
  getSessionUser,
  SESSION_COOKIE,
  type SessionUser,
} from '../auth/sessions'
import { seal, unseal } from '../hub/crypto'
import { AiError, connectUrl, exchangeCode, scanLabel } from './openrouter'

type Bindings = { Bindings: Env }
const PENDING_COOKIE = 'rb_ai_connect'

/**
 * AI features with the user's own OpenRouter account. `aiFetcher` is how
 * OpenRouter is reached and `secretKey` encrypts stored keys; without it
 * the feature is switched off (404).
 */
export function aiRoutes(
  aiFetcher: typeof fetch,
  secretKey: (env: Env) => string | undefined,
) {
  const routes = new Hono<Bindings>()
  const currentUser = (c: Context<Bindings>): Promise<SessionUser | null> =>
    getSessionUser(c.env.DB, getCookie(c, SESSION_COOKIE))
  const isHttps = (c: Context<Bindings>) =>
    new URL(c.req.url).protocol === 'https:'

  routes.use('/ai/*', async (c, next) => {
    if (!secretKey(c.env)) return c.notFound()
    await next()
    c.header('Cache-Control', 'no-store')
  })

  routes.get('/ai/connection', async (c) => {
    const user = await currentUser(c)
    if (!user) return c.json({ connected: false })
    const row = await c.env.DB.prepare(
      'SELECT 1 AS found FROM ai_keys WHERE user_id = ?1',
    )
      .bind(user.id)
      .first<{ found: number }>()
    return c.json({ connected: !!row })
  })

  /** Send the browser to OpenRouter to approve access (OAuth PKCE). */
  routes.get('/ai/connect', async (c) => {
    if (!(await currentUser(c))) return c.redirect('/?ai=signin')
    const verifier = randomToken(48)
    setCookie(
      c,
      PENDING_COOKIE,
      JSON.stringify({
        verifier,
        returnTo: safeReturnTo(c.req.query('return_to')),
      }),
      {
        path: '/api/ai',
        httpOnly: true,
        secure: isHttps(c),
        sameSite: 'Lax',
        maxAge: 600,
      },
    )
    const callback = `${new URL(c.req.url).origin}/api/ai/callback`
    return c.redirect(connectUrl(callback, await sha256Base64Url(verifier)))
  })

  routes.get('/ai/callback', async (c) => {
    const user = await currentUser(c)
    const raw = getCookie(c, PENDING_COOKIE)
    deleteCookie(c, PENDING_COOKIE, { path: '/api/ai' })
    const code = c.req.query('code')
    interface Pending {
      verifier: string
      returnTo: string
    }
    let pending: Pending | null = null
    try {
      pending = raw ? (JSON.parse(raw) as Pending) : null
    } catch {
      pending = null
    }
    if (!user || !pending || !code) return c.redirect('/?ai=failed')

    try {
      const key = await exchangeCode(aiFetcher, code, pending.verifier)
      const sealed = await seal(secretKey(c.env)!, key)
      await c.env.DB.prepare(
        `INSERT INTO ai_keys (user_id, key_cipher, key_nonce, created_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (user_id) DO UPDATE SET key_cipher = excluded.key_cipher,
           key_nonce = excluded.key_nonce, created_at = excluded.created_at`,
      )
        .bind(user.id, sealed.cipher, sealed.nonce, Date.now())
        .run()
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      return c.redirect('/?ai=failed')
    }
    const separator = pending.returnTo.includes('?') ? '&' : '?'
    return c.redirect(`${pending.returnTo}${separator}ai=connected`)
  })

  routes.delete('/ai/connect', async (c) => {
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    await c.env.DB.prepare('DELETE FROM ai_keys WHERE user_id = ?1')
      .bind(user.id)
      .run()
    return c.json({ connected: false })
  })

  /**
   * Read a coffee bag photo. The photo is sent to the model with the user's
   * own key and is not stored.
   */
  routes.post('/ai/scan-label', async (c) => {
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    const body = scanLabelRequestSchema.safeParse(
      await c.req.json().catch(() => null),
    )
    if (!body.success) return c.json({ error: 'invalid-image' }, 400)

    const row = await c.env.DB.prepare(
      'SELECT key_cipher, key_nonce FROM ai_keys WHERE user_id = ?1',
    )
      .bind(user.id)
      .first<{ key_cipher: string; key_nonce: string }>()
    const key = row
      ? await unseal(secretKey(c.env)!, {
          cipher: row.key_cipher,
          nonce: row.key_nonce,
        })
      : null
    if (!key) return c.json({ error: 'not-connected' }, 409)

    try {
      return c.json(await scanLabel(aiFetcher, key, body.data.image))
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      if (error.status === 401 || error.status === 403) {
        // The key was revoked or has expired: forget it.
        await c.env.DB.prepare('DELETE FROM ai_keys WHERE user_id = ?1')
          .bind(user.id)
          .run()
        return c.json({ error: 'not-connected' }, 409)
      }
      if (error.status === 402) return c.json({ error: 'no-credit' }, 402)
      return c.json({ error: 'scan-failed' }, 502)
    }
  })

  return routes
}
