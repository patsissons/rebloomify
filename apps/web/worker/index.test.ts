// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { app, canonicalRedirect } from './index'

describe('worker API', () => {
  it('answers the health check', async () => {
    const response = await app.request('/api/health')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, service: 'rebloomify' })
  })

  it('returns 404 for unknown API routes', async () => {
    const response = await app.request('/api/nope')

    expect(response.status).toBe(404)
  })
})

describe('admin routes', () => {
  const post = (env: Partial<Env>, token?: string) =>
    app.request(
      '/api/admin/nothing-here',
      {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
      env,
    )

  it('are hidden when no admin token is configured', async () => {
    expect((await post({}, 'anything')).status).toBe(404)
  })

  it('reject a missing or wrong token', async () => {
    expect((await post({ ADMIN_TOKEN: 'right' })).status).toBe(401)
    expect((await post({ ADMIN_TOKEN: 'right' }, 'wrong')).status).toBe(401)
    expect((await post({ ADMIN_TOKEN: 'right' }, 'righ')).status).toBe(401)
  })

  it('let the right token through to the route', async () => {
    // Past the guard, an unknown admin path is a plain 404, not a 401.
    expect((await post({ ADMIN_TOKEN: 'right' }, 'right')).status).toBe(404)
  })
})

describe('canonicalRedirect', () => {
  it.each([
    ['https://rebloomify.app/', 'https://rebloomify.com/'],
    ['https://www.rebloomify.com/?q=guji', 'https://rebloomify.com/?q=guji'],
    [
      'http://www.rebloomify.app/api/auth/login?return_to=/x',
      'https://rebloomify.com/api/auth/login?return_to=/x',
    ],
  ])('sends %s to the canonical host', (from, to) => {
    expect(canonicalRedirect(from)).toBe(to)
  })

  it.each([
    'https://rebloomify.com/',
    'http://localhost:5173/api/health',
    'https://rebloomify.someone.workers.dev/',
  ])('leaves %s alone', (url) => {
    expect(canonicalRedirect(url)).toBeNull()
  })
})
