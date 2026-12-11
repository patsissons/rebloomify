// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { ulid, ulidTime } from './id'

describe('ulid', () => {
  it('is 26 Crockford base32 characters', () => {
    expect(ulid()).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
  })

  it('encodes its creation time and sorts by it as a string', () => {
    const earlier = ulid(Date.UTC(2026, 0, 1))
    const later = ulid(Date.UTC(2026, 0, 1) + 1)

    expect(ulidTime(earlier)).toBe(Date.UTC(2026, 0, 1))
    expect(earlier < later).toBe(true)
    expect(ulid(0).slice(0, 10)).toBe('0000000000')
  })

  it('does not repeat within the same millisecond', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => ulid(1)))

    expect(ids.size).toBe(1000)
  })
})
