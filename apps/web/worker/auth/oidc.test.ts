// @vitest-environment node
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  AUTH_CLIENT_ID,
  AUTH_ISSUER,
  beginSignIn,
  brokerLogoutUrl,
  completeSignIn,
  safeReturnTo,
  sha256Base64Url,
  SignInError,
  type PendingSignIn,
} from './oidc'

const redirectUri = 'http://localhost:5173/api/auth/callback'
const pending: PendingSignIn = {
  state: 'state-1',
  nonce: 'nonce-1',
  codeVerifier: 'verifier-1',
  returnTo: '/',
}

let keys: ReturnType<typeof createLocalJWKSet>
let sign: (
  claims: Record<string, unknown>,
  expiresIn?: string,
) => Promise<string>

beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair('ES256')
  keys = createLocalJWKSet({
    keys: [{ ...(await exportJWK(publicKey)), alg: 'ES256', kid: 'test' }],
  })
  sign = (claims, expiresIn = '5m') =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: 'ES256', kid: 'test' })
      .setIssuedAt()
      .setExpirationTime(expiresIn)
      .sign(privateKey)
})

const validClaims = {
  iss: AUTH_ISSUER,
  aud: AUTH_CLIENT_ID,
  sub: 'github:42',
  nonce: 'nonce-1',
  provider: 'github',
  email: 'sam@example.com',
  email_verified: true,
  preferred_username: 'sam',
}

function tokenEndpoint(idToken: string, status = 200) {
  const calls: URLSearchParams[] = []
  const fetcher = (async (_url: string, init?: RequestInit) => {
    calls.push(init?.body as URLSearchParams)
    return Response.json({ id_token: idToken }, { status })
  }) as typeof fetch
  return { fetcher, calls }
}

describe('safeReturnTo', () => {
  it('keeps same-site paths', () => {
    expect(safeReturnTo('/recipes?q=guji')).toBe('/recipes?q=guji')
  })

  it.each([undefined, '', 'https://evil.example', '//evil.example', '/\\evil'])(
    'falls back to / for %s',
    (value) => {
      expect(safeReturnTo(value)).toBe('/')
    },
  )
})

describe('beginSignIn', () => {
  it('builds a PKCE authorization request and remembers its secrets', async () => {
    const { url, pending: started } = await beginSignIn({
      redirectUri,
      provider: 'google',
      returnTo: '/branches/1',
    })
    const params = new URL(url).searchParams

    expect(url.startsWith(`${AUTH_ISSUER}/authorize?`)).toBe(true)
    expect(Object.fromEntries(params)).toMatchObject({
      client_id: 'rebloomify',
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      code_challenge_method: 'S256',
      provider: 'google',
      state: started.state,
      nonce: started.nonce,
    })
    expect(params.get('code_challenge')).toBe(
      await sha256Base64Url(started.codeVerifier),
    )
    expect(url).not.toContain(started.codeVerifier)
    expect(started.returnTo).toBe('/branches/1')
  })

  it('uses fresh secrets for every request', async () => {
    const first = await beginSignIn({ redirectUri })
    const second = await beginSignIn({ redirectUri })

    expect(first.pending.state).not.toBe(second.pending.state)
    expect(first.pending.codeVerifier).not.toBe(second.pending.codeVerifier)
  })
})

describe('completeSignIn', () => {
  it('exchanges the code with the verifier and returns the identity', async () => {
    const { fetcher, calls } = tokenEndpoint(await sign(validClaims))

    const identity = await completeSignIn(
      { code: 'code-1', redirectUri, pending },
      { fetcher, keys },
    )

    expect(identity).toEqual({
      sub: 'github:42',
      provider: 'github',
      email: 'sam@example.com',
      emailVerified: true,
      name: 'sam',
      picture: null,
    })
    expect(Object.fromEntries(calls[0]!)).toEqual({
      grant_type: 'authorization_code',
      code: 'code-1',
      redirect_uri: redirectUri,
      client_id: 'rebloomify',
      code_verifier: 'verifier-1',
    })
  })

  it.each([
    ['another app’s token', { ...validClaims, aud: 'bazillion' }],
    ['another issuer', { ...validClaims, iss: 'https://evil.example' }],
    ['a replayed nonce', { ...validClaims, nonce: 'other' }],
    ['a missing subject', { ...validClaims, sub: undefined }],
  ])('rejects %s', async (_label, claims) => {
    const { fetcher } = tokenEndpoint(await sign(claims))

    await expect(
      completeSignIn({ code: 'c', redirectUri, pending }, { fetcher, keys }),
    ).rejects.toBeInstanceOf(SignInError)
  })

  it('rejects an expired token', async () => {
    const { fetcher } = tokenEndpoint(await sign(validClaims, '-1m'))

    await expect(
      completeSignIn({ code: 'c', redirectUri, pending }, { fetcher, keys }),
    ).rejects.toBeInstanceOf(SignInError)
  })

  it('rejects a token signed by a different key', async () => {
    const other = await generateKeyPair('ES256')
    const forged = await new SignJWT(validClaims)
      .setProtectedHeader({ alg: 'ES256', kid: 'test' })
      .setExpirationTime('5m')
      .sign(other.privateKey)
    const { fetcher } = tokenEndpoint(forged)

    await expect(
      completeSignIn({ code: 'c', redirectUri, pending }, { fetcher, keys }),
    ).rejects.toBeInstanceOf(SignInError)
  })

  it('reports a failed token exchange', async () => {
    const { fetcher } = tokenEndpoint('', 400)

    await expect(
      completeSignIn({ code: 'c', redirectUri, pending }, { fetcher, keys }),
    ).rejects.toThrow('Token exchange failed (400)')
  })
})

describe('brokerLogoutUrl', () => {
  it('returns the broker logout URL that comes back to this site', () => {
    expect(brokerLogoutUrl('https://rebloomify.com')).toBe(
      'https://auth.lgtm.page/logout?client_id=rebloomify&post_logout_redirect_uri=https%3A%2F%2Frebloomify.com',
    )
  })
})
