import { describe, expect, it } from 'vitest'
import { catalogQuerySchema, toFtsQuery } from './catalog'

describe('toFtsQuery', () => {
  it('requires every word as a prefix match', () => {
    expect(toFtsQuery('ethiopia nat')).toBe('"ethiopia"* "nat"*')
  })

  it('strips FTS operators and punctuation so input cannot break the query', () => {
    expect(toFtsQuery('geisha" OR title:* (x)')).toBe(
      '"geisha"* "OR"* "title"* "x"*',
    )
  })

  it('keeps non-Latin words', () => {
    expect(toFtsQuery('ホンジュラス')).toBe('"ホンジュラス"*')
  })

  it('returns null when nothing is searchable', () => {
    expect(toFtsQuery('  --- ')).toBeNull()
  })
})

describe('catalogQuerySchema', () => {
  it('defaults to the first page and coerces numbers', () => {
    expect(catalogQuerySchema.parse({ roast: '2' })).toEqual({
      roast: 2,
      page: 1,
    })
  })

  it('accepts the author filter', () => {
    expect(catalogQuerySchema.parse({ author: 'community' }).author).toBe(
      'community',
    )
    expect(catalogQuerySchema.safeParse({ author: 'me' }).success).toBe(false)
  })

  it('rejects unknown machines and out-of-range roasts', () => {
    expect(catalogQuerySchema.safeParse({ machine: 'j99' }).success).toBe(false)
    expect(catalogQuerySchema.safeParse({ roast: '9' }).success).toBe(false)
  })
})
