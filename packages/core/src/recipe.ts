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
 * What the Studio accepts, per community protocol documentation. The schema
 * above is deliberately looser so recipes published elsewhere can be stored
 * as-is; editors and send-to-machine code enforce these.
 */
export const STUDIO_LIMITS = {
  doseG: { min: 1, max: 20 },
  ratio: { min: 10, max: 20 },
  grindSize: { min: 1, max: 80 },
  rpm: { min: 60, max: 120, step: 10 },
  pours: { min: 2, max: 7 },
  temperatureC: { min: 40, max: 95 },
  flowRateMlPerS: { min: 3, max: 3.5 },
} as const

/** Total water across all pours, ml (excludes bypass). */
export function totalPourVolumeMl(recipe: Recipe): number {
  return recipe.pours.reduce((sum, pour) => sum + pour.volumeMl, 0)
}
