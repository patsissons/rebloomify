import { describe, expect, it } from 'vitest'
import { createBranchSchema, STARTER_RECIPE } from './branches'
import { formatRating, logBrewSchema } from './brews'
import { attachBrewableSchema, brewableKey, brewableLabel } from './brewables'

describe('brewableKey', () => {
  it('treats spellings that differ only in case, accents and punctuation as the same', () => {
    expect(brewableKey('Café  Granja – La Esperanza')).toBe(
      brewableKey('cafe granja la esperanza'),
    )
    expect(brewableKey(' Guji #3 (Natural) ')).toBe('guji 3 natural')
  })

  it('keeps letters from other scripts', () => {
    expect(brewableKey('エチオピア ナチュラル')).toBe('エチオピア ナチュラル')
  })

  it('is empty for nothing', () => {
    expect(brewableKey(null)).toBe('')
    expect(brewableKey(' — ')).toBe('')
  })
})

describe('brewableLabel', () => {
  it('puts the roaster first when it is known', () => {
    expect(brewableLabel({ name: 'Geometry', roaster: 'Onyx' })).toBe(
      'Onyx · Geometry',
    )
    expect(brewableLabel({ name: 'Geometry', roaster: null })).toBe('Geometry')
  })
})

describe('attachBrewableSchema', () => {
  it('accepts an existing coffee or a new name', () => {
    expect(
      attachBrewableSchema.safeParse({ brewableId: '01ABC' }).success,
    ).toBe(true)
    expect(attachBrewableSchema.parse({ name: ' Geometry ' })).toEqual({
      name: 'Geometry',
      roaster: null,
    })
    expect(attachBrewableSchema.safeParse({ name: '' }).success).toBe(false)
  })
})

describe('logBrewSchema', () => {
  it('defaults to an unrated brew with no notes', () => {
    expect(logBrewSchema.parse({})).toEqual({ rating: null, notes: '' })
  })

  it('only accepts whole ratings from 1 to 5', () => {
    expect(logBrewSchema.safeParse({ rating: 5 }).success).toBe(true)
    expect(logBrewSchema.safeParse({ rating: 0 }).success).toBe(false)
    expect(logBrewSchema.safeParse({ rating: 6 }).success).toBe(false)
    expect(logBrewSchema.safeParse({ rating: 3.5 }).success).toBe(false)
  })
})

describe('formatRating', () => {
  it('shows one decimal place, or nothing when unrated', () => {
    expect(formatRating(4)).toBe('4.0')
    expect(formatRating(4.26)).toBe('4.3')
    expect(formatRating(null)).toBeNull()
  })
})

describe('createBranchSchema', () => {
  const body = { title: 'Mine', recipe: STARTER_RECIPE }

  it('accepts one origin at most', () => {
    expect(createBranchSchema.safeParse(body).success).toBe(true)
    expect(
      createBranchSchema.safeParse({
        ...body,
        fromShareUrl: 'https://share-h5.xbloom.com/?id=abc',
      }).success,
    ).toBe(true)
    expect(
      createBranchSchema.safeParse({
        ...body,
        fromEntryId: 3,
        fromShareUrl: 'https://share-h5.xbloom.com/?id=abc',
      }).success,
    ).toBe(false)
  })
})
