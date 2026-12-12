import { describe, expect, it } from 'vitest'
import { createBranchSchema, STARTER_RECIPE } from './branches'
import { formatRating, logBrewSchema } from './brews'
import { attachCoffeeSchema, coffeeKey, coffeeLabel } from './coffees'

describe('coffeeKey', () => {
  it('treats spellings that differ only in case, accents and punctuation as the same', () => {
    expect(coffeeKey('Café  Granja – La Esperanza')).toBe(
      coffeeKey('cafe granja la esperanza'),
    )
    expect(coffeeKey(' Guji #3 (Natural) ')).toBe('guji 3 natural')
  })

  it('keeps letters from other scripts', () => {
    expect(coffeeKey('エチオピア ナチュラル')).toBe('エチオピア ナチュラル')
  })

  it('is empty for nothing', () => {
    expect(coffeeKey(null)).toBe('')
    expect(coffeeKey(' — ')).toBe('')
  })
})

describe('coffeeLabel', () => {
  it('puts the roaster first when it is known', () => {
    expect(coffeeLabel({ name: 'Geometry', roaster: 'Onyx' })).toBe(
      'Onyx · Geometry',
    )
    expect(coffeeLabel({ name: 'Geometry', roaster: null })).toBe('Geometry')
  })
})

describe('attachCoffeeSchema', () => {
  it('accepts an existing coffee or a new name', () => {
    expect(attachCoffeeSchema.safeParse({ coffeeId: '01ABC' }).success).toBe(
      true,
    )
    expect(attachCoffeeSchema.parse({ name: ' Geometry ' })).toEqual({
      name: 'Geometry',
      roaster: null,
    })
    expect(attachCoffeeSchema.safeParse({ name: '' }).success).toBe(false)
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
