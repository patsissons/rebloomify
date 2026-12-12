import { z } from 'zod'

/**
 * Canonical rebloomify recipe model.
 *
 * Enums are strings rather than xBloom's numeric codes: the numeric mapping
 * for some fields (pour pattern, adaptedModel) is disputed between community
 * sources and is resolved in the source-specific mappers, not here.
 */

export const machineSchema = z.enum(['studio', 'original'])
export type Machine = z.infer<typeof machineSchema>

export const cupTypeSchema = z.enum(['xpod', 'omni', 'other', 'tea'])
export type CupType = z.infer<typeof cupTypeSchema>

export const pourPatternSchema = z.enum(['centered', 'circular', 'spiral'])
export type PourPattern = z.infer<typeof pourPatternSchema>

export const pourSchema = z.object({
  name: z.string().optional(),
  /** Water for this pour, ml. */
  volumeMl: z.number().positive(),
  /** Water temperature, °C. */
  temperatureC: z.number().min(0).max(100),
  /** Flow rate, ml/s. (The Studio accepts 3.0–3.5; see STUDIO_LIMITS.) */
  flowRateMlPerS: z.number().positive(),
  pattern: pourPatternSchema,
  /** Pause after the pour, seconds. */
  pauseS: z.number().int().min(0),
  agitateBefore: z.boolean().default(false),
  agitateAfter: z.boolean().default(false),
})
export type Pour = z.infer<typeof pourSchema>

export const bypassSchema = z.object({
  volumeMl: z.number().positive(),
  temperatureC: z.number().min(0).max(100),
})
export type Bypass = z.infer<typeof bypassSchema>

export const recipeSchema = z.object({
  machine: machineSchema,
  cupType: cupTypeSchema,
  /** Coffee dose, grams. */
  doseG: z.number().positive(),
  /** Brew ratio 1:N (total water = doseG × ratio). */
  ratio: z.number().positive(),
  /** Grinder setting; null means the grinder is off (pre-ground coffee). */
  grindSize: z.number().int().min(1).max(80).nullable(),
  /** Grinder speed; null when the machine or recipe does not set it. */
  rpm: z.number().int().positive().nullable(),
  bypass: bypassSchema.nullable().default(null),
  /** Ordered pours; the first is the bloom. */
  pours: z.array(pourSchema).min(1),
})
export type Recipe = z.infer<typeof recipeSchema>

/**
 * The ranges official xBloom recipes use on the Studio, taken from xBloom's
 * own Recipe Hub in December 2026: the list data of all 1,849 official
 * Studio recipes (dose, ratio, grind, grinder speed, pour count) and the
 * full records of a 600-recipe sample (per-pour values). Where community
 * documentation of the app's controls gives a wider range (dose from 1 g,
 * pours to 240 ml), the wider one is used.
 *
 * Observed: dose 7–25 g; ratio 1:5–1:25; grind 1–80; grinder speed only
 * 60–120 in steps of 10; 1–9 pours; pour volume 1–200 ml in whole ml;
 * temperature 40–95 °C or one of two special settings (see
 * `temperatureKind`); flow 3.0–3.5 ml/s in tenths; pause 0–59 s; and every
 * recipe's pours add up to dose × ratio exactly.
 *
 * What the machine does outside these is not established, so editors warn
 * rather than assume. The schema above is deliberately looser, so recipes
 * published elsewhere can be stored as they are.
 */
export interface RecipeLimits {
  doseG: { min: number; max: number }
  ratio: { min: number; max: number }
  grindSize: { min: number; max: number }
  rpm: { min: number; max: number; step: number }
  pours: { min: number; max: number }
  temperatureC: { min: number; max: number }
  flowRateMlPerS: { min: number; max: number }
  volumeMl: { min: number; max: number }
  pauseS: { min: number; max: number }
}

export const STUDIO_LIMITS = {
  doseG: { min: 1, max: 25 },
  ratio: { min: 5, max: 25 },
  grindSize: { min: 1, max: 80 },
  rpm: { min: 60, max: 120, step: 10 },
  pours: { min: 1, max: 9 },
  temperatureC: { min: 40, max: 95 },
  flowRateMlPerS: { min: 3, max: 3.5 },
  volumeMl: { min: 1, max: 240 },
  pauseS: { min: 0, max: 59 },
} as const satisfies RecipeLimits

/**
 * The ranges xBloom's tea recipes use (the tea brewer on the Studio), from
 * the full records of the 48 tea recipes on its Recipe Hub in December
 * 2026. xBloom stores a tea recipe exactly like a coffee one: each steep is
 * a pour, and the pause after it is the steeping time.
 *
 * Observed: 3–15 g of tea; ratio 1:15–1:90; the grinder off; 2–5 steeps of
 * 30–90 ml (the record gives 120 ml as the most one steep can hold);
 * 50–96 °C or boiling; flow 3.0–3.5 ml/s; steeping 1–345 s. All but two
 * add up to dose × ratio.
 */
export const TEA_LIMITS = {
  doseG: { min: 1, max: 15 },
  ratio: { min: 5, max: 90 },
  grindSize: STUDIO_LIMITS.grindSize,
  rpm: STUDIO_LIMITS.rpm,
  pours: { min: 1, max: 5 },
  temperatureC: STUDIO_LIMITS.temperatureC,
  flowRateMlPerS: STUDIO_LIMITS.flowRateMlPerS,
  volumeMl: { min: 1, max: 120 },
  pauseS: { min: 0, max: 345 },
} as const satisfies RecipeLimits

/** Whether a recipe is for tea (made in xBloom's tea brewer). */
export function isTea(recipe: Pick<Recipe, 'cupType'>): boolean {
  return recipe.cupType === 'tea'
}

/** The ranges xBloom's own recipes use for this kind of recipe. */
export function limitsFor(recipe: Pick<Recipe, 'cupType'>): RecipeLimits {
  return isTea(recipe) ? TEA_LIMITS : STUDIO_LIMITS
}

/**
 * xBloom has two temperature settings outside the 40–95 °C range: "RT"
 * (room temperature, unheated water) and "BP" (boiling point). Its own
 * recipes store them as 20 and 99, and its apps show anything below 40 as
 * RT and anything above 95 as BP.
 */
export const ROOM_TEMPERATURE_C = 20
export const BOILING_TEMPERATURE_C = 99

export function temperatureKind(
  temperatureC: number,
): 'room' | 'set' | 'boiling' {
  if (temperatureC < STUDIO_LIMITS.temperatureC.min) return 'room'
  if (temperatureC > STUDIO_LIMITS.temperatureC.max) return 'boiling'
  return 'set'
}

/**
 * How many pours the editor lets you add. A usability cap only: it is not a
 * claim about what the machine or the xBloom app accepts.
 */
export const MAX_EDITOR_POURS = 12

export interface RangeIssue {
  /** Dotted path, e.g. `doseG` or `pours.1.temperatureC`. */
  path: string
  value: number
  min: number
  max: number
  /** Set when the value is in range but not on an allowed step. */
  step?: number
}

/**
 * Every value in the recipe that falls outside what official xBloom recipes
 * of its kind (coffee or tea) use on the Studio. An empty list means it should be possible to recreate
 * the recipe in the xBloom app as it is.
 */
export function studioRangeIssues(recipe: Recipe): RangeIssue[] {
  const issues: RangeIssue[] = []
  const check = (
    path: string,
    value: number | null,
    range: { min: number; max: number; step?: number },
  ) => {
    if (value === null || !Number.isFinite(value)) return
    if (value < range.min || value > range.max) {
      issues.push({ path, value, min: range.min, max: range.max })
    } else if (range.step && (value - range.min) % range.step !== 0) {
      issues.push({ path, value, ...range, step: range.step })
    }
  }
  const limits = limitsFor(recipe)
  check('doseG', recipe.doseG, limits.doseG)
  check('ratio', recipe.ratio, limits.ratio)
  check('grindSize', recipe.grindSize, limits.grindSize)
  if (recipe.grindSize !== null) check('rpm', recipe.rpm, limits.rpm)
  recipe.pours.forEach((pour, index) => {
    check(`pours.${index}.volumeMl`, pour.volumeMl, limits.volumeMl)
    // Temperature has no out-of-range values: below and above the range
    // are the room-temperature and boiling settings.
    check(
      `pours.${index}.flowRateMlPerS`,
      pour.flowRateMlPerS,
      limits.flowRateMlPerS,
    )
    check(`pours.${index}.pauseS`, pour.pauseS, limits.pauseS)
  })
  if (recipe.pours.length > limits.pours.max) {
    issues.push({
      path: 'pours',
      value: recipe.pours.length,
      min: limits.pours.min,
      max: limits.pours.max,
    })
  }
  return issues
}

/**
 * Whether the pours add up to dose × ratio. The xBloom app requires this
 * exactly before it will save a recipe.
 */
export function isWaterBalanced(recipe: Recipe): boolean {
  return Math.abs(totalPourVolumeMl(recipe) - recipe.doseG * recipe.ratio) < 0.5
}

/** Total water across all pours, ml (excludes bypass). */
export function totalPourVolumeMl(recipe: Recipe): number {
  return recipe.pours.reduce((sum, pour) => sum + pour.volumeMl, 0)
}

/** Target water for the recipe's dose and ratio, ml. */
export function targetWaterMl(recipe: Pick<Recipe, 'doseG' | 'ratio'>): number {
  return Math.round(recipe.doseG * recipe.ratio)
}

/**
 * Rough brew time in seconds: pouring time at each pour's flow rate plus
 * the pauses. Drawdown after the last pour is not included.
 */
export function estimateBrewSeconds(recipe: Recipe): number {
  return Math.round(
    recipe.pours.reduce(
      (total, pour) =>
        total + pour.volumeMl / pour.flowRateMlPerS + pour.pauseS,
      0,
    ),
  )
}

/**
 * Scale every pour so they add up to the target water, keeping their
 * proportions. Volumes are whole millilitres; rounding error goes on the
 * last pour.
 */
export function scalePoursTo(pours: Pour[], targetMl: number): Pour[] {
  const total = pours.reduce((sum, pour) => sum + pour.volumeMl, 0)
  if (pours.length === 0 || total <= 0 || targetMl <= 0) return pours
  const scaled = pours.map((pour) => ({
    ...pour,
    volumeMl: Math.max(1, Math.round((pour.volumeMl * targetMl) / total)),
  }))
  const last = scaled.at(-1)!
  const drift = targetMl - scaled.reduce((sum, pour) => sum + pour.volumeMl, 0)
  last.volumeMl = Math.max(1, last.volumeMl + drift)
  return scaled
}
