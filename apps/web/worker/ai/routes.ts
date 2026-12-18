import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { z } from 'zod'
import {
  aiModelChoiceSchema,
  DRAFT_EVIDENCE_MAX,
  isPageUrl,
  aiProviderIdSchema,
  setAiModelsSchema,
  draftRecipeRequestSchema,
  saveAiKeySchema,
  scanLabelRequestSchema,
  type AiProviderId,
} from '@rebloomify/core'
import { randomToken, safeReturnTo, sha256Base64Url } from '../auth/oidc'
import {
  getSessionUser,
  SESSION_COOKIE,
  type SessionUser,
} from '../auth/sessions'
import { matchBrewables } from '../brewables/store'
import { seal, unseal } from '../hub/crypto'
import {
  officialLines,
  readPage,
  readPagePhoto,
  similarCatalogEntries,
  similarRecipes,
} from './context'
import { AiError, modelSetting } from './openrouter'
import { PROVIDERS } from './providers'

type Bindings = { Bindings: Env }
const PENDING_COOKIE = 'rb_ai_connect'

interface Pending {
  provider: AiProviderId
  verifier: string
  returnTo: string
}

/**
 * AI features with the user's own provider account ("bring your own key").
 * `aiFetcher` is how providers are reached and `secretKey` encrypts stored
 * keys; without it the feature is switched off (404).
 *
 * A user has at most one connected provider at a time; connecting another
 * replaces it.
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

  const store = async (
    c: Context<Bindings>,
    userId: string,
    provider: AiProviderId,
    key: string,
  ) => {
    const sealed = await seal(secretKey(c.env)!, key)
    await c.env.DB.prepare(
      `INSERT INTO ai_keys (user_id, provider, key_cipher, key_nonce, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (user_id) DO UPDATE SET provider = excluded.provider,
         key_cipher = excluded.key_cipher, key_nonce = excluded.key_nonce,
         created_at = excluded.created_at`,
    )
      .bind(userId, provider, sealed.cipher, sealed.nonce, Date.now())
      .run()
  }
  const forget = (c: Context<Bindings>, userId: string) =>
    c.env.DB.prepare('DELETE FROM ai_keys WHERE user_id = ?1')
      .bind(userId)
      .run()

  /** The user's connected provider and decrypted key, if they have one. */
  const connected = async (c: Context<Bindings>, userId: string) => {
    const row = await c.env.DB.prepare(
      `SELECT provider, key_cipher, key_nonce, scan_model, draft_model
       FROM ai_keys WHERE user_id = ?1`,
    )
      .bind(userId)
      .first<{
        provider: string
        key_cipher: string
        key_nonce: string
        scan_model: string | null
        draft_model: string | null
      }>()
    const provider = aiProviderIdSchema.safeParse(row?.provider)
    if (!row || !provider.success) return null
    const key = await unseal(secretKey(c.env)!, {
      cipher: row.key_cipher,
      nonce: row.key_nonce,
    })
    if (!key) return null
    // A stored model that is no longer offered falls back to the default.
    const models = aiModelChoiceSchema.parse({
      scan: row.scan_model,
      draft: row.draft_model,
    })
    return {
      provider: provider.data,
      key,
      scanModel: modelSetting(models.scan),
      draftModel: modelSetting(models.draft),
    }
  }

  /** Turn a provider failure into the reply the app understands. */
  const failure = async (
    c: Context<Bindings>,
    userId: string,
    error: unknown,
    fallback: 'scan-failed' | 'draft-failed',
  ) => {
    if (!(error instanceof AiError)) throw error
    if (error.status === 401 || error.status === 403) {
      // The key was revoked or has expired: forget it.
      await forget(c, userId)
      return c.json({ error: 'not-connected' }, 409)
    }
    if (error.status === 402) return c.json({ error: 'no-credit' }, 402)
    // What went wrong, for the person (it is their own account) and for
    // the logs. Provider messages do not contain the key.
    console.warn(`${fallback}: ${error.message}`)
    return c.json({ error: fallback, detail: error.message.slice(0, 500) }, 502)
  }

  routes.use('/ai/*', async (c, next) => {
    if (!secretKey(c.env)) return c.notFound()
    await next()
    c.header('Cache-Control', 'no-store')
  })

  routes.get('/ai/connection', async (c) => {
    const user = await currentUser(c)
    const row = user
      ? await c.env.DB.prepare(
          'SELECT provider, scan_model, draft_model FROM ai_keys WHERE user_id = ?1',
        )
          .bind(user.id)
          .first<{
            provider: string
            scan_model: string | null
            draft_model: string | null
          }>()
      : null
    const provider = aiProviderIdSchema.safeParse(row?.provider)
    return c.json({
      connected: provider.success,
      provider: provider.success ? provider.data : null,
      models: aiModelChoiceSchema.parse({
        scan: row?.scan_model,
        draft: row?.draft_model,
      }),
    })
  })

  /** Send the browser to the provider to approve access (OAuth PKCE). */
  routes.get('/ai/connect/:provider', async (c) => {
    const provider = aiProviderIdSchema.safeParse(c.req.param('provider'))
    const oauth = provider.success ? PROVIDERS[provider.data].oauth : undefined
    if (!provider.success || !oauth) return c.notFound()
    if (!(await currentUser(c))) return c.redirect('/settings')

    const pending: Pending = {
      provider: provider.data,
      verifier: randomToken(48),
      returnTo: safeReturnTo(c.req.query('return_to') ?? '/settings'),
    }
    setCookie(c, PENDING_COOKIE, JSON.stringify(pending), {
      path: '/api/ai',
      httpOnly: true,
      secure: isHttps(c),
      sameSite: 'Lax',
      maxAge: 600,
    })
    const callback = `${new URL(c.req.url).origin}/api/ai/callback`
    return c.redirect(
      oauth.connectUrl(callback, await sha256Base64Url(pending.verifier)),
    )
  })

  routes.get('/ai/callback', async (c) => {
    const user = await currentUser(c)
    const raw = getCookie(c, PENDING_COOKIE)
    deleteCookie(c, PENDING_COOKIE, { path: '/api/ai' })
    const code = c.req.query('code')
    let pending: Pending | null = null
    try {
      pending = raw ? (JSON.parse(raw) as Pending) : null
    } catch {
      pending = null
    }
    const provider = aiProviderIdSchema.safeParse(pending?.provider)
    const oauth = provider.success ? PROVIDERS[provider.data].oauth : undefined
    if (!user || !pending || !code || !provider.success || !oauth) {
      return c.redirect('/settings?ai=failed')
    }

    try {
      const key = await oauth.exchangeCode(aiFetcher, code, pending.verifier)
      await store(c, user.id, provider.data, key)
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      return c.redirect('/settings?ai=failed')
    }
    const separator = pending.returnTo.includes('?') ? '&' : '?'
    return c.redirect(`${pending.returnTo}${separator}ai=connected`)
  })

  /** Connect by pasting an existing API key; it is checked before saving. */
  routes.put('/ai/key', async (c) => {
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    const body = saveAiKeySchema.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'invalid-key' }, 400)
    const verdict = await PROVIDERS[body.data.provider].checkKey(
      aiFetcher,
      body.data.key,
    )
    if (verdict === 'invalid') return c.json({ error: 'invalid-key' }, 400)
    if (verdict === 'unknown') return c.json({ error: 'unavailable' }, 502)
    await store(c, user.id, body.data.provider, body.data.key)
    return c.json({ connected: true, provider: body.data.provider })
  })

  /** Choose which model reads bags and which drafts recipes. */
  routes.put('/ai/models', async (c) => {
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    const body = setAiModelsSchema.safeParse(
      await c.req.json().catch(() => null),
    )
    if (!body.success) return c.json({ error: 'invalid-model' }, 400)
    const result = await c.env.DB.prepare(
      'UPDATE ai_keys SET scan_model = ?2, draft_model = ?3 WHERE user_id = ?1',
    )
      .bind(user.id, body.data.scan, body.data.draft)
      .run()
    if (result.meta.changes === 0) {
      return c.json({ error: 'not-connected' }, 409)
    }
    return c.json({ models: body.data })
  })

  routes.delete('/ai/connect', async (c) => {
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    await forget(c, user.id)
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

    const connection = await connected(c, user.id)
    if (!connection) return c.json({ error: 'not-connected' }, 409)
    try {
      const scan = await PROVIDERS[connection.provider].scanLabel(
        aiFetcher,
        connection.key,
        body.data.image,
        connection.scanModel,
      )
      // Coffees already here that the bag looks like, so the recipe can be
      // kept with them (or one of their recipes used instead).
      const matches = scan.name
        ? await matchBrewables(c.env.DB, scan.name, scan.roaster)
        : []
      return c.json({ ...scan, matches })
    } catch (error) {
      return failure(c, user.id, error, 'scan-failed')
    }
  })

  /**
   * The photo on a roaster's page for a coffee, for the person to use as
   * the recipe's photo if they prefer it to their own. Needs an account,
   * but not an AI connection: no model is involved.
   */
  routes.post('/ai/page-photo', async (c) => {
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    const body = z
      .object({ url: z.string().trim().max(500).refine(isPageUrl) })
      .safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'invalid-url' }, 400)
    const photo = await readPagePhoto(aiFetcher, body.data.url)
    if ('problem' in photo) {
      return c.json({ error: 'no-photo', detail: photo.problem }, 404)
    }
    return c.body(photo.bytes, 200, {
      'Content-Type': photo.type,
      'X-Content-Type-Options': 'nosniff',
    })
  })

  /**
   * Which of xBloom's own recipes in the catalogue are most like a coffee.
   * Only their titles and links: the browser fetches the recipes from
   * xBloom itself and sends them with the draft request, so they are read
   * for the one draft and never stored here.
   */
  routes.post('/ai/draft-evidence', async (c) => {
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    const body = draftRecipeRequestSchema.safeParse(
      await c.req.json().catch(() => null),
    )
    if (!body.success) return c.json({ error: 'invalid-coffee' }, 400)
    const entries = await similarCatalogEntries(
      c.env.DB,
      body.data,
      DRAFT_EVIDENCE_MAX,
    )
    return c.json({
      entries: entries.map(({ id, title, shareUrl }) => ({
        id,
        title,
        shareUrl,
      })),
    })
  })

  /**
   * Draft a recipe for a coffee from what a web search finds about it
   * (the roaster's own brewing advice above all) and what the person
   * wrote about it (`givenNotes`). Given the recipe being iterated on
   * (`base`), the draft is that recipe adjusted. Nothing is stored, the
   * notes and the base included: the draft goes into the editor for the
   * user to check and save.
   */
  routes.post('/ai/draft-recipe', async (c) => {
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    const body = draftRecipeRequestSchema.safeParse(
      await c.req.json().catch(() => null),
    )
    if (!body.success) return c.json({ error: 'invalid-coffee' }, 400)
    const connection = await connected(c, user.id)
    if (!connection) return c.json({ error: 'not-connected' }, 409)
    try {
      const [page, similar] = await Promise.all([
        body.data.url
          ? readPage(aiFetcher, body.data.url, body.data.name)
          : null,
        similarRecipes(c.env.DB, body.data),
      ])
      const draft = await PROVIDERS[connection.provider].draftRecipe(
        aiFetcher,
        connection.key,
        body.data,
        {
          page: page && 'text' in page ? page : null,
          pageProblem: page && 'problem' in page ? page.problem : null,
          similar,
          official: officialLines(body.data.evidence),
        },
        connection.draftModel,
      )
      return c.json(draft)
    } catch (error) {
      return failure(c, user.id, error, 'draft-failed')
    }
  })

  return routes
}
