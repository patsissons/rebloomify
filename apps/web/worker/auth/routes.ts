import {
  normalizeUsername,
  setUsernameSchema,
  usernameProblem,
} from '@rebloomify/core'
import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import {
  beginSignIn,
  brokerLogoutUrl,
  completeSignIn,
  providerSchema,
  SignInError,
  type PendingSignIn,
} from './oidc'
import {
  createSession,
  deleteSession,
  getSessionUser,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  setUsername,
  upsertUser,
} from './sessions'

const PENDING_COOKIE = 'rb_signin'

type AppContext = Context<{ Bindings: Env }>

const isHttps = (c: AppContext) => new URL(c.req.url).protocol === 'https:'
const callbackUrl = (c: AppContext) =>
  `${new URL(c.req.url).origin}/api/auth/callback`

export function setSessionCookie(c: AppContext, token: string) {
  setCookie(c, SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    secure: isHttps(c),
    sameSite: 'Lax',
    maxAge: SESSION_TTL_SECONDS,
  })
}

export const auth = new Hono<{ Bindings: Env }>()

// Identity responses are per-person: never cache them.
auth.use('*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
})

auth.get('/login', async (c) => {
  const provider = providerSchema.safeParse(c.req.query('provider'))
  const { url, pending } = await beginSignIn({
    redirectUri: callbackUrl(c),
    provider: provider.success ? provider.data : undefined,
    returnTo: c.req.query('return_to'),
  })
  setCookie(c, PENDING_COOKIE, JSON.stringify(pending), {
    path: '/api/auth',
    httpOnly: true,
    secure: isHttps(c),
    sameSite: 'Lax',
    maxAge: 600,
  })
  return c.redirect(url)
})

auth.get('/callback', async (c) => {
  const raw = getCookie(c, PENDING_COOKIE)
  deleteCookie(c, PENDING_COOKIE, { path: '/api/auth' })
  const code = c.req.query('code')
  const state = c.req.query('state')

  let pending: PendingSignIn | null = null
  try {
    pending = raw ? (JSON.parse(raw) as PendingSignIn) : null
  } catch {
    pending = null
  }
  if (!pending || !code || !state || state !== pending.state) {
    return c.redirect('/?signin=failed')
  }

  try {
    const identity = await completeSignIn({
      code,
      redirectUri: callbackUrl(c),
      pending,
    })
    const userId = await upsertUser(c.env.DB, identity)
    setSessionCookie(c, await createSession(c.env.DB, userId))
  } catch (error) {
    if (!(error instanceof SignInError)) throw error
    console.warn('sign-in failed:', error.message)
    return c.redirect('/?signin=failed')
  }
  return c.redirect(pending.returnTo)
})

auth.get('/me', async (c) =>
  c.json({
    user: await getSessionUser(c.env.DB, getCookie(c, SESSION_COOKIE)),
  }),
)

/** Choose the username in your address (`/u/<username>`), or remove it. */
auth.put('/username', async (c) => {
  const user = await getSessionUser(c.env.DB, getCookie(c, SESSION_COOKIE))
  if (!user) return c.json({ error: 'sign-in-required' }, 401)
  const body = setUsernameSchema.safeParse(await c.req.json().catch(() => null))
  if (!body.success) return c.json({ error: 'invalid' }, 400)
  const username =
    body.data.username === null ? null : normalizeUsername(body.data.username)
  const problem = username === null ? null : usernameProblem(username)
  if (problem) return c.json({ error: 'invalid', problem }, 400)
  if (!(await setUsername(c.env.DB, user.id, username))) {
    return c.json({ error: 'taken' }, 409)
  }
  return c.json({ username })
})

auth.post('/logout', async (c) => {
  await deleteSession(c.env.DB, getCookie(c, SESSION_COOKIE))
  deleteCookie(c, SESSION_COOKIE, { path: '/' })
  // The browser should visit this so the broker's own session ends too;
  // otherwise the next sign-in silently reuses the same account.
  return c.json({ logoutUrl: brokerLogoutUrl(new URL(c.req.url).origin) })
})
