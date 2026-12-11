// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { app } from './index'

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
