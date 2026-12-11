import { describe, expect, it } from 'vitest'
import { diffRecipes, isEmptyDiff } from './diff'
import { recipeSchema, totalPourVolumeMl, type Recipe } from './recipe'

// The core package targets plain ES (no DOM or Node types), so clone via JSON.
const clone = (recipe: Recipe): Recipe =>
  JSON.parse(JSON.stringify(recipe)) as Recipe

// xBloom Official "27 Light Roast" (Studio / Omni), as published on the hub.
const base: Recipe = recipeSchema.parse({
  machine: 'studio',
  cupType: 'omni',
  doseG: 15,
  ratio: 14,
  grindSize: 60,
  rpm: 60,
  pours: [
    {
      name: 'Bloom',
      volumeMl: 55,
      temperatureC: 88,
      flowRateMlPerS: 3.5,
      pattern: 'circular',
      pauseS: 25,
    },
    {
      volumeMl: 65,
      temperatureC: 88,
      flowRateMlPerS: 3.5,
      pattern: 'circular',
      pauseS: 11,
    },
    {
      volumeMl: 90,
      temperatureC: 50,
      flowRateMlPerS: 3,
      pattern: 'centered',
      pauseS: 6,
    },
  ],
})

describe('recipeSchema', () => {
  it('applies defaults for agitation and bypass', () => {
    expect(base.bypass).toBeNull()
    expect(base.pours[0]?.agitateBefore).toBe(false)
    expect(base.pours[0]?.agitateAfter).toBe(false)
  })

  it('rejects a recipe with no pours', () => {
    expect(recipeSchema.safeParse({ ...base, pours: [] }).success).toBe(false)
  })

  it('rejects a grind size outside the Studio range', () => {
    expect(recipeSchema.safeParse({ ...base, grindSize: 81 }).success).toBe(
      false,
    )
  })

  it('totals pour volume to dose × ratio for the reference recipe', () => {
    expect(totalPourVolumeMl(base)).toBe(base.doseG * base.ratio)
  })
})

describe('diffRecipes', () => {
  it('reports no differences for identical recipes', () => {
    expect(isEmptyDiff(diffRecipes(base, clone(base)))).toBe(true)
  })

  it('reports recipe-level and per-pour field changes', () => {
    const next = clone(base)
    next.grindSize = 58
    next.pours[1]!.temperatureC = 90

    expect(diffRecipes(base, next).changes).toEqual([
      { path: 'grindSize', before: 60, after: 58 },
      { path: 'pours.1.temperatureC', before: 88, after: 90 },
    ])
  })

  it('reports added and removed pours', () => {
    const shorter = clone(base)
    const removed = shorter.pours.pop()!

    expect(diffRecipes(base, shorter).removedPours).toEqual([
      { index: 2, pour: removed },
    ])
    expect(diffRecipes(shorter, base).addedPours).toEqual([
      { index: 2, pour: removed },
    ])
  })

  it('reports bypass being enabled and then adjusted', () => {
    const withBypass: Recipe = {
      ...base,
      bypass: { volumeMl: 30, temperatureC: 80 },
    }
    const hotter: Recipe = {
      ...base,
      bypass: { volumeMl: 30, temperatureC: 90 },
    }

    expect(diffRecipes(base, withBypass).changes).toEqual([
      { path: 'bypass', before: null, after: withBypass.bypass },
    ])
    expect(diffRecipes(withBypass, hotter).changes).toEqual([
      { path: 'bypass.temperatureC', before: 80, after: 90 },
    ])
  })
})
