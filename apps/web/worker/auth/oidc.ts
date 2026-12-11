import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { z } from 'zod'

/**
 * Sign-in through the lgtm.page identity broker (OpenID Connect,
 * authorization code + PKCE, public client). The broker handles GitHub and
 * Google; rebloomify only verifies the signed identity it returns.
 */
export const AUTH_ISSUER = 'https://auth.lgtm.page'
/** rebloomify's slug in the lgtm.page app registry. */
export const AUTH_CLIENT_ID = 'rebloomify'

export const providerSchema = z.enum(['github', 'google'])
export type Provider = z.infer<typeof providerSchema>

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

export function randomToken(byteLength = 32): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(byteLength)))
}

export async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  )
  return base64Url(new Uint8Array(digest))
}

/** What must survive the round trip to the broker, kept in a cookie. */
export interface PendingSignIn {
  state: string
  nonce: string
  codeVerifier: string
  returnTo: string
}

/**
 * Only same-site relative paths are allowed as a post-sign-in destination,
 * so the callback can never be used as an open redirect.
 */
export function safeReturnTo(value: string | undefined): string {
  if (!value || !value.startsWith('/')) return '/'
  if (value.startsWith('//') || value.includes('\\')) return '/'
  return value
}

export async function beginSignIn(options: {
  redirectUri: string
  provider?: Provider
  returnTo?: string
}): Promise<{ url: string; pending: PendingSignIn }> {
  const pending: PendingSignIn = {
    state: randomToken(),
    nonce: randomToken(),
    codeVerifier: randomToken(48),
    returnTo: safeReturnTo(options.returnTo),
  }
  const url = new URL(`${AUTH_ISSUER}/authorize`)
  url.search = new URLSearchParams({
    client_id: AUTH_CLIENT_ID,
    redirect_uri: options.redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state: pending.state,
    nonce: pending.nonce,
    code_challenge: await sha256Base64Url(pending.codeVerifier),
    code_challenge_method: 'S256',
    ...(options.provider ? { provider: options.provider } : {}),
  }).toString()
  return { url: url.toString(), pending }
}

const claimsSchema = z.object({
  sub: z.string().min(1),
  nonce: z.string(),
  provider: z.string().min(1),
  email: z.string().optional(),
  email_verified: z.boolean().optional(),
  name: z.string().optional(),
  preferred_username: z.string().optional(),
  picture: z.string().optional(),
})

export interface Identity {
  sub: string
  provider: string
  email: string | null
  emailVerified: boolean
  name: string
  picture: string | null
}

let remoteKeys: JWTVerifyGetKey | undefined
const brokerKeys = () =>
  (remoteKeys ??= createRemoteJWKSet(
    new URL(`${AUTH_ISSUER}/.well-known/jwks.json`),
  ))

export class SignInError extends Error {}

/** Exchange the authorization code and verify the identity token. */
export async function completeSignIn(
  input: { code: string; redirectUri: string; pending: PendingSignIn },
  deps: { fetcher?: typeof fetch; keys?: JWTVerifyGetKey } = {},
): Promise<Identity> {
  const fetcher = deps.fetcher ?? fetch
  const response = await fetcher(`${AUTH_ISSUER}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: input.code,
      redirect_uri: input.redirectUri,
      client_id: AUTH_CLIENT_ID,
      code_verifier: input.pending.codeVerifier,
    }),
  })
  if (!response.ok) {
    throw new SignInError(`Token exchange failed (${response.status})`)
  }
  const tokens = z
    .object({ id_token: z.string() })
    .safeParse(await response.json())
  if (!tokens.success) throw new SignInError('No identity token returned')

  let payload: unknown
  try {
    ;({ payload } = await jwtVerify(
      tokens.data.id_token,
      deps.keys ?? brokerKeys(),
      {
        issuer: AUTH_ISSUER,
        audience: AUTH_CLIENT_ID,
        algorithms: ['ES256'],
      },
    ))
  } catch {
    throw new SignInError('Identity token failed verification')
  }
  const claims = claimsSchema.safeParse(payload)
  if (!claims.success) throw new SignInError('Identity token is incomplete')
  if (claims.data.nonce !== input.pending.nonce) {
    throw new SignInError('Identity token nonce mismatch')
  }

  const { data } = claims
  return {
    sub: data.sub,
    provider: data.provider,
    email: data.email ?? null,
    emailVerified: data.email_verified === true,
    name: data.name || data.preferred_username || 'Coffee drinker',
    picture: data.picture ?? null,
  }
}

/** Where to send the browser so the broker forgets its own session too. */
export function brokerLogoutUrl(origin: string): string {
  const url = new URL(`${AUTH_ISSUER}/logout`)
  url.search = new URLSearchParams({
    client_id: AUTH_CLIENT_ID,
    post_logout_redirect_uri: origin,
  }).toString()
  return url.toString()
}
