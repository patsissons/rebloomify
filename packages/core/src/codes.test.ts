import { describe, expect, it } from 'vitest'
import { formatRecipeCode, normalizeRecipeCode, recipeCodePath } from './codes'

describe('recipe codes', () => {
  it('reads a code however it was typed', () => {
    expect(normalizeRecipeCode('K7M29QXA')).toBe('K7M29QXA')
    expect(normalizeRecipeCode('k7m2-9qxa')).toBe('K7M29QXA')
    expect(normalizeRecipeCode(' k7m2 9qxa ')).toBe('K7M29QXA')
    // O is read as zero, and I or L as one.
    expect(normalizeRecipeCode('oil0-ABCD')).toBe('0110ABCD')
  })

  it('refuses anything that is not a code', () => {
    expect(normalizeRecipeCode('')).toBeNull()
    expect(normalizeRecipeCode('K7M29QX')).toBeNull()
    expect(normalizeRecipeCode('K7M29QXAB')).toBeNull()
    expect(normalizeRecipeCode('K7M29QXU')).toBeNull()
    expect(normalizeRecipeCode('K7M2_9QX')).toBeNull()
    // A recipe id is not a code.
    expect(normalizeRecipeCode('01M9R6MC79WYWXWW3DEHC8A6S6')).toBeNull()
  })

  it('shows a code in two groups and gives its short address', () => {
    expect(formatRecipeCode('K7M29QXA')).toBe('K7M2-9QXA')
    expect(formatRecipeCode('')).toBe('')
    expect(recipeCodePath('K7M29QXA')).toBe('/r/K7M29QXA')
  })
})
