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
 * The ranges the xBloom app offers for the Studio. Sources: community
 * protocol documentation of the app's controls, and the values used across
 * every Studio recipe published on xBloom's hub (December 2026): grinder
 * speed is only ever 60–120 in steps of 10, grind 1–80, dose up to 25 g,
 * ratio 1:5–1:25 in half steps.
 *
 * There is deliberately no limit on the number of pours: official recipes
 * use up to 9, and no source establishes a maximum.
 *
 * What the machine itself does outside these is not established (the wire
 * format could carry other values), so editors warn rather than assume. The
 * schema above is deliberately looser, so recipes published elsewhere can
 * be stored as they are.
 */
export const STUDIO_LIMITS = {
  /** The app's dose range also depends on the dripper. */
  doseG: { min: 1, max: 25 },
  ratio: { min: 5, max: 25 },
  grindSize: { min: 1, max: 80 },
  rpm: { min: 60, max: 120, step: 10 },
  /** Below and above this the app offers "room temperature" and "boiling". */
  temperatureC: { min: 40, max: 95 },
  flowRateMlPerS: { min: 3, max: 3.5 },
  volumeMl: { min: 1, max: 240 },
  pauseS: { min: 0, max: 59 },
} as const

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
 * Every value in the recipe that the xBloom app would not let you set for
 * the Studio. An empty list means the recipe can be recreated there as is.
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
  const limits = STUDIO_LIMITS
  check('doseG', recipe.doseG, limits.doseG)
  check('ratio', recipe.ratio, limits.ratio)
  check('grindSize', recipe.grindSize, limits.grindSize)
  if (recipe.grindSize !== null) check('rpm', recipe.rpm, limits.rpm)
  recipe.pours.forEach((pour, index) => {
    check(`pours.${index}.volumeMl`, pour.volumeMl, limits.volumeMl)
    check(`pours.${index}.temperatureC`, pour.temperatureC, limits.temperatureC)
    check(
      `pours.${index}.flowRateMlPerS`,
      pour.flowRateMlPerS,
      limits.flowRateMlPerS,
    )
    check(`pours.${index}.pauseS`, pour.pauseS, limits.pauseS)
  })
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
