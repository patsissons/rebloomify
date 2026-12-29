import { isPageUrl } from './urls'
import { describe, expect, it } from 'vitest'
import {
  AI_MODELS,
  aiModelChoiceSchema,
  DEFAULT_AI_MODELS,
  DRAFT_NOTES_MAX,
  draftNotesFrom,
  draftRecipeRequestSchema,
  draftToRecipe,
  labelScanSchema,
  setAiModelsSchema,
} from './ai'
import { STARTER_RECIPE } from './iterations'
import { isWaterBalanced, studioRangeIssues, totalPourVolumeMl } from './recipe'

const pour = (volumeMl: number, temperatureC: number, extra = {}) => ({
  volumeMl,
  temperatureC,
  ...extra,
})

describe('draftToRecipe', () => {
  it('keeps a sensible suggestion as it is', () => {
    const recipe = draftToRecipe(
      {
        doseG: 15,
        ratio: 16,
        grindSize: 58,
        rpm: 90,
        pours: [
          pour(45, 93, { pauseS: 30, pattern: 'spiral', agitateAfter: true }),
          pour(95, 93, { pauseS: 10 }),
          pour(100, 91),
        ],
      },
      'coffee',
    )
    expect(recipe).toMatchObject({
      machine: 'studio',
      cupType: 'omni',
      doseG: 15,
      ratio: 16,
      grindSize: 58,
      rpm: 90,
      bypass: null,
    })
    expect(recipe!.pours).toEqual([
      {
        volumeMl: 45,
        temperatureC: 93,
        flowRateMlPerS: 3,
        pattern: 'spiral',
        pauseS: 30,
        agitateBefore: false,
        agitateAfter: true,
      },
      expect.objectContaining({
        volumeMl: 95,
        pattern: 'circular',
        pauseS: 10,
      }),
      expect.objectContaining({ volumeMl: 100, temperatureC: 91, pauseS: 0 }),
    ])
  })

  it('brings everything inside what the Studio uses and balances the water', () => {
    const recipe = draftToRecipe(
      {
        doseG: '18.2',
        ratio: 16.67,
        grindSize: 120,
        rpm: 97,
        pours: [
          pour(60, 100, { pauseS: 90, flowRateMlPerS: 6, pattern: 'zigzag' }),
          pour(140, 30.4),
          pour(100, 92.6),
        ],
      },
      'coffee',
    )!
    expect(recipe.doseG).toBe(18)
    expect(recipe.ratio).toBe(16.5)
    expect(recipe.grindSize).toBe(80)
    expect(recipe.rpm).toBe(100)
    expect(recipe.pours[0]).toMatchObject({
      temperatureC: 99,
      pauseS: 59,
      flowRateMlPerS: 3.5,
      pattern: 'circular',
    })
    expect(recipe.pours[1]!.temperatureC).toBe(40)
    expect(recipe.pours[2]!.temperatureC).toBe(93)
    expect(totalPourVolumeMl(recipe)).toBe(297)
    expect(isWaterBalanced(recipe)).toBe(true)
    expect(studioRangeIssues(recipe)).toEqual([])
  })

  it('makes a tea recipe: no grinder, steeps within the tea brewer', () => {
    const recipe = draftToRecipe(
      {
        doseG: 5,
        ratio: 36,
        grindSize: 50,
        pours: [pour(90, 85, { pauseS: 120 }), pour(90, 85, { pauseS: 400 })],
      },
      'tea',
    )!
    expect(recipe).toMatchObject({
      cupType: 'tea',
      grindSize: null,
      rpm: null,
    })
    expect(recipe.pours.map((steep) => steep.pauseS)).toEqual([120, 345])
    expect(recipe.pours[0]!.pattern).toBe('spiral')
    expect(studioRangeIssues(recipe)).toEqual([])
  })

  it('keeps no more pours than the machine takes', () => {
    const recipe = draftToRecipe(
      {
        doseG: 15,
        ratio: 16,
        pours: Array.from({ length: 14 }, () => pour(20, 92)),
      },
      'coffee',
    )!
    expect(recipe.pours).toHaveLength(9)
    expect(recipe.grindSize).toBe(55)
    expect(isWaterBalanced(recipe)).toBe(true)
  })

  it('rejects what is not a recipe at all', () => {
    expect(draftToRecipe(null, 'coffee')).toBeNull()
    expect(draftToRecipe({ doseG: 15, ratio: 16, pours: [] }, 'coffee')).toBe(
      null,
    )
    expect(
      draftToRecipe(
        { doseG: 'lots', ratio: 16, pours: [pour(1, 1)] },
        'coffee',
      ),
    ).toBeNull()
  })
})

describe('draftRecipeRequestSchema', () => {
  it('needs a name or a roaster to search for', () => {
    expect(
      draftRecipeRequestSchema.safeParse({ origin: 'Kenya' }).success,
    ).toBe(false)
    expect(
      draftRecipeRequestSchema.parse({ roaster: ' Bright Side ', name: '' }),
    ).toMatchObject({ kind: 'coffee', roaster: 'Bright Side', name: null })
  })

  it('takes what the person wrote, up to a limit, and nothing as none', () => {
    const coffee = { name: 'Harvest Moon' }
    expect(draftRecipeRequestSchema.parse(coffee)).toMatchObject({
      givenNotes: null,
      base: null,
    })
    expect(
      draftRecipeRequestSchema.parse({ ...coffee, givenNotes: '  \n ' })
        .givenNotes,
    ).toBeNull()
    expect(
      draftRecipeRequestSchema.parse({ ...coffee, givenNotes: ' Too sour. ' })
        .givenNotes,
    ).toBe('Too sour.')
    expect(
      draftRecipeRequestSchema.safeParse({
        ...coffee,
        givenNotes: 'x'.repeat(DRAFT_NOTES_MAX),
      }).success,
    ).toBe(true)
    expect(
      draftRecipeRequestSchema.safeParse({
        ...coffee,
        givenNotes: 'x'.repeat(DRAFT_NOTES_MAX + 1),
      }).success,
    ).toBe(false)
  })

  it('takes a recipe to adjust, which must be a recipe', () => {
    const coffee = { name: 'Harvest Moon' }
    expect(
      draftRecipeRequestSchema.parse({ ...coffee, base: STARTER_RECIPE }).base,
    ).toEqual(STARTER_RECIPE)
    expect(
      draftRecipeRequestSchema.safeParse({ ...coffee, base: { doseG: 15 } })
        .success,
    ).toBe(false)
  })
})

describe('draftNotesFrom', () => {
  const day = (date: string) => Date.parse(`${date}T23:30:00Z`)
  const brews = [
    { rating: 2, notes: ' Sour,\n thin ', brewedAt: day('2026-12-12') },
    { rating: null, notes: '', brewedAt: day('2026-12-11') },
    { rating: null, notes: 'Better cold', brewedAt: day('2026-12-10') },
    { rating: 4, notes: '', brewedAt: day('2026-12-09') },
  ]

  it('gives the recipe’s notes, then each brew that says something', () => {
    expect(
      draftNotesFrom({ message: ' Finer grind\nthan before ', brews }),
    ).toBe(
      [
        'Notes on the recipe: Finer grind than before',
        'Brew on 2026-12-12, rated 2 of 5: Sour, thin',
        'Brew on 2026-12-10, not rated: Better cold',
        'Brew on 2026-12-09, rated 4 of 5',
      ].join('\n'),
    )
  })

  it('is empty when there is nothing to say', () => {
    expect(draftNotesFrom({})).toBe('')
    expect(draftNotesFrom({ message: '  ', brews: [brews[1]!] })).toBe('')
    expect(draftNotesFrom({ message: 'Just this' })).toBe(
      'Notes on the recipe: Just this',
    )
  })

  it('keeps to the limit by dropping the oldest brews first', () => {
    const many = Array.from({ length: 30 }, (_, index) => ({
      rating: 3,
      notes: `brew ${index} ${'x'.repeat(300)}`,
      brewedAt: day('2026-12-12') - index * 86_400_000,
    }))
    const text = draftNotesFrom({ message: 'Kept', brews: many })
    expect(text.length).toBeLessThanOrEqual(DRAFT_NOTES_MAX)
    expect(text).toContain('Notes on the recipe: Kept')
    expect(text).toContain('brew 0 ')
    expect(text).not.toContain('brew 9 ')
    // Whole lines only: the last one is not cut off.
    expect(text.endsWith('x'.repeat(300))).toBe(true)
    expect(draftNotesFrom({ message: 'y'.repeat(50) }, 20)).toHaveLength(20)
  })

  it('offers at most ten brews', () => {
    const many = Array.from({ length: 12 }, (_, index) => ({
      rating: 3,
      notes: `n${index}`,
      brewedAt: day('2026-12-12'),
    }))
    expect(draftNotesFrom({ brews: many }).split('\n')).toHaveLength(10)
  })
})

describe('labelScanSchema roast', () => {
  const bag = {
    name: 'Harvest Moon',
    roaster: null,
    roasterRegion: null,
    origin: null,
    process: null,
    varietal: null,
  }

  it('keeps a roast from 1 to 5, as a number or a quoted number', () => {
    expect(labelScanSchema.parse({ ...bag, roast: 5 }).roast).toBe(5)
    expect(labelScanSchema.parse({ ...bag, roast: '4' }).roast).toBe(4)
  })

  it('drops anything else instead of failing the whole scan', () => {
    for (const roast of [0, 6, 2.5, 'dark', null, undefined]) {
      expect(labelScanSchema.parse({ ...bag, roast }).roast).toBeNull()
    }
  })
})

describe('isPageUrl', () => {
  it('accepts public https pages', () => {
    for (const url of [
      'https://agrocoffee.com/collections/subscriptions/products/harvest-moon-1',
      'https://shop.example.co.uk/coffee?variant=1#brew',
      'https://example.com',
    ]) {
      expect(isPageUrl(url)).toBe(true)
    }
  })

  it('refuses anything else', () => {
    for (const url of [
      'http://example.com/x',
      'https://localhost/x',
      'https://10.0.0.1/x',
      'https://[::1]/x',
      'https://user:pass@example.com/x',
      'https://example.com/a b',
      'javascript:alert(1)',
      'example.com',
      '',
    ]) {
      expect(isPageUrl(url)).toBe(false)
    }
  })

  it('is applied to a draft request, where an empty address means none', () => {
    const base = { name: 'Harvest Moon' }
    expect(draftRecipeRequestSchema.parse({ ...base, url: ' ' }).url).toBeNull()
    expect(
      draftRecipeRequestSchema.safeParse({ ...base, url: 'http://x.test' })
        .success,
    ).toBe(false)
    expect(
      draftRecipeRequestSchema.parse({
        ...base,
        url: 'https://x.test/a',
        roast: 5,
      }),
    ).toMatchObject({ url: 'https://x.test/a', roast: 5 })
  })
})

describe('AI model choice', () => {
  it('offers the defaults among the models', () => {
    const ids = AI_MODELS.map((model) => model.id)
    expect(ids).toContain(DEFAULT_AI_MODELS.scan)
    expect(ids).toContain(DEFAULT_AI_MODELS.draft)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('falls back to the default for a stored model that is gone or unset', () => {
    expect(
      aiModelChoiceSchema.parse({ scan: 'retired/model', draft: null }),
    ).toEqual(DEFAULT_AI_MODELS)
    expect(
      aiModelChoiceSchema.parse({
        scan: 'deepseek/deepseek-v4.1-flash-1214',
        draft: 'google/gemini-4-hydrogen',
      }),
    ).toEqual({
      scan: 'deepseek/deepseek-v4.1-flash-1214',
      draft: 'google/gemini-4-hydrogen',
    })
  })

  it('refuses a model that is not offered when one is being chosen', () => {
    expect(
      setAiModelsSchema.safeParse({
        scan: 'anthropic/claude-haiku-5.5',
        draft: 'some/other-model',
      }).success,
    ).toBe(false)
  })
})

describe('draftToRecipe water balance', () => {
  it('never leaves a target of something-and-a-half millilitres', () => {
    for (const [doseG, ratio] of [
      [15, 15.5],
      [15.5, 15],
      [17, 24.5],
      [15, 16],
    ] as const) {
      const recipe = draftToRecipe(
        {
          doseG,
          ratio,
          grindSize: 58,
          rpm: 100,
          pours: [pour(60, 92), pour(180, 92)],
        },
        'coffee',
      )!
      expect(recipe.doseG).toBe(doseG)
      expect(isWaterBalanced(recipe)).toBe(true)
      expect(Math.abs(recipe.ratio - ratio)).toBeLessThanOrEqual(0.5)
    }
  })
})
