import { describe, expect, it } from 'vitest'
import { catalogQuerySchema, parseTagList, toFtsQuery } from './catalog'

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
      tags: [],
      notTags: [],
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

describe('parseTagList', () => {
  it('splits, trims and drops blanks and case-insensitive duplicates', () => {
    expect(parseTagList(' Ethiopia, natural ,,ethiopia')).toEqual([
      'Ethiopia',
      'natural',
    ])
  })

  it('returns nothing for a missing value and caps the list', () => {
    expect(parseTagList(undefined)).toEqual([])
    expect(parseTagList('a,b,c,d,e,f,g,h,i,j')).toHaveLength(8)
  })

  it('is applied to tags and notTags in the query schema', () => {
    const query = catalogQuerySchema.parse({
      tags: 'Kenya',
      notTags: 'Honey,Dark',
    })

    expect(query.tags).toEqual(['Kenya'])
    expect(query.notTags).toEqual(['Honey', 'Dark'])
  })
})
