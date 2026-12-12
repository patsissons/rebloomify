import { describe, expect, it } from 'vitest'
import { diffRecipes, isEmptyDiff } from './diff'
import {
  estimateBrewSeconds,
  isWaterBalanced,
  recipeSchema,
  scalePoursTo,
  isTea,
  limitsFor,
  STUDIO_LIMITS,
  studioRangeIssues,
  TEA_LIMITS,
  targetWaterMl,
  temperatureKind,
  totalPourVolumeMl,
  type Recipe,
} from './recipe'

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

describe('brew maths', () => {
  it('computes target water from dose and ratio', () => {
    expect(targetWaterMl({ doseG: 15, ratio: 16.5 })).toBe(248)
  })

  it('estimates brew time from flow rates and pauses', () => {
    // 55/3.5 + 25, 65/3.5 + 11, 90/3 + 6
    expect(estimateBrewSeconds(base)).toBe(106)
  })

  it('scales pours to a target, keeping proportions and the exact total', () => {
    const scaled = scalePoursTo(base.pours, 250)

    expect(scaled.map((pour) => pour.volumeMl)).toEqual([65, 77, 108])
    expect(scaled.reduce((sum, pour) => sum + pour.volumeMl, 0)).toBe(250)
    // Nothing but volume changes, and the input is left alone.
    expect(scaled[0]?.temperatureC).toBe(base.pours[0]?.temperatureC)
    expect(base.pours[0]?.volumeMl).toBe(55)
  })

  it('leaves pours alone when there is nothing sensible to scale', () => {
    expect(scalePoursTo([], 200)).toEqual([])
    expect(scalePoursTo(base.pours, 0)).toBe(base.pours)
  })
})

describe('studioRangeIssues', () => {
  it('finds nothing wrong with a normal Studio recipe', () => {
    expect(studioRangeIssues(base)).toEqual([])
  })

  it('reports values outside the official ranges, by path', () => {
    const recipe: Recipe = {
      ...base,
      doseG: 26,
      pours: [
        { ...base.pours[0]!, volumeMl: 250, pauseS: 75 },
        ...base.pours.slice(1),
      ],
    }

    expect(studioRangeIssues(recipe)).toEqual([
      { path: 'doseG', value: 26, min: 1, max: 25 },
      { path: 'pours.0.volumeMl', value: 250, min: 1, max: 240 },
      { path: 'pours.0.pauseS', value: 75, min: 0, max: 59 },
    ])
  })

  it('treats temperatures outside 40–95 °C as the room and boiling settings', () => {
    const pours = [
      { ...base.pours[0]!, temperatureC: 20 },
      { ...base.pours[1]!, temperatureC: 99 },
    ]

    expect(studioRangeIssues({ ...base, pours })).toEqual([])
    expect(temperatureKind(20)).toBe('room')
    expect(temperatureKind(40)).toBe('set')
    expect(temperatureKind(95)).toBe('set')
    expect(temperatureKind(99)).toBe('boiling')
  })

  it('reports a grinder speed that is not a multiple of 10', () => {
    expect(studioRangeIssues({ ...base, rpm: 85 })).toEqual([
      { path: 'rpm', value: 85, min: 60, max: 120, step: 10 },
    ])
    expect(studioRangeIssues({ ...base, rpm: 130 })).toEqual([
      { path: 'rpm', value: 130, min: 60, max: 120 },
    ])
  })

  it('allows up to 9 pours, as official recipes do, and reports more', () => {
    const nine = Array.from({ length: 9 }, () => base.pours[0]!)

    expect(studioRangeIssues({ ...base, pours: nine })).toEqual([])
    expect(
      studioRangeIssues({ ...base, pours: [...nine, base.pours[0]!] }),
    ).toEqual([{ path: 'pours', value: 10, min: 1, max: 9 }])
  })

  it('ignores grinder settings when the grinder is off', () => {
    expect(studioRangeIssues({ ...base, grindSize: null, rpm: 5 })).toEqual([])
  })
})

describe('isWaterBalanced', () => {
  it('requires the pours to add up to dose × ratio', () => {
    expect(isWaterBalanced(base)).toBe(true)
    expect(isWaterBalanced({ ...base, ratio: 14.5 })).toBe(false)
    expect(isWaterBalanced({ ...base, doseG: 16 })).toBe(false)
  })
})

describe('tea recipes', () => {
  const steep = (pauseS: number) => ({
    ...base.pours[0]!,
    volumeMl: 90,
    temperatureC: 95,
    pauseS,
  })
  const tea = {
    ...base,
    cupType: 'tea' as const,
    doseG: 5,
    ratio: 36,
    grindSize: null,
    rpm: null,
    pours: [steep(150), steep(60)],
  }

  it('uses tea ranges for tea and Studio ranges for everything else', () => {
    expect(isTea(tea)).toBe(true)
    expect(isTea(base)).toBe(false)
    expect(limitsFor(tea)).toBe(TEA_LIMITS)
    expect(limitsFor(base)).toBe(STUDIO_LIMITS)
  })

  it('accepts long steeps and strong ratios that coffee would flag', () => {
    expect(studioRangeIssues(tea)).toEqual([])
    // The same values on a coffee recipe are out of range.
    expect(
      studioRangeIssues({ ...tea, cupType: 'omni' }).map((issue) => issue.path),
    ).toEqual(['ratio', 'pours.0.pauseS', 'pours.1.pauseS'])
  })

  it('flags more tea, more steeps or more water per steep than xBloom uses', () => {
    const six = Array.from({ length: 6 }, () => steep(30))
    expect(
      studioRangeIssues({
        ...tea,
        doseG: 16,
        pours: [...six.slice(0, 5), { ...steep(30), volumeMl: 121 }],
      }).map((issue) => issue.path),
    ).toEqual(['doseG', 'pours.5.volumeMl', 'pours'])
  })
})
