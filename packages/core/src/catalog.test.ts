import { describe, expect, it } from 'vitest'
import {
  approximateCount,
  catalogQuerySchema,
  originTag,
  parseTagList,
  regionFromTag,
  roastFromTag,
  roastTag,
  toFtsQuery,
} from './catalog'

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
    expect(catalogQuerySchema.parse({ page: '2' })).toEqual({
      page: 2,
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

  it('rejects unknown machines', () => {
    expect(catalogQuerySchema.safeParse({ machine: 'j99' }).success).toBe(false)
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

describe('approximateCount', () => {
  it('marks a count as approximate, with thousands separators', () => {
    expect(approximateCount(5123)).toBe('~5,123')
    expect(approximateCount(0)).toBe('~0')
  })
})

describe('namespaced tags', () => {
  it('converts roast levels to tags and back, ignoring case', () => {
    expect(roastTag(3)).toBe('roast:medium')
    expect(roastTag(null)).toBeNull()
    expect(roastTag(9)).toBeNull()
    expect(roastFromTag('Roast:Medium-Dark')).toBe(4)
    expect(roastFromTag('roast:burnt')).toBeNull()
    expect(roastFromTag('medium')).toBeNull()
  })

  it('converts regions to tags and back', () => {
    expect(originTag('Ethiopia/Guji')).toBe('origin:Ethiopia/Guji')
    expect(regionFromTag('Origin:Ethiopia/Guji')).toBe('Ethiopia/Guji')
    expect(regionFromTag('Ethiopia')).toBeNull()
    expect(regionFromTag('origin:')).toBeNull()
  })
})
