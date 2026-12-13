import { z } from 'zod'
import { brewableSchema } from './brewables'
import {
  BOILING_TEMPERATURE_C,
  pourPatternSchema,
  recipeSchema,
  scalePoursTo,
  STUDIO_LIMITS,
  TEA_LIMITS,
  type Pour,
  type Recipe,
} from './recipe'

const field = z
  .string()
  .nullish()
  .transform((value) => value?.trim().slice(0, 120) || null)

/**
 * What a photo of a coffee bag says, as read by a vision model. Every
 * field is null when the label does not show it: the model is told not to
 * guess, and people review the result before it is saved.
 */
export const labelScanSchema = z.object({
  /** The coffee's name as printed (farm, lot or blend name). */
  name: field,
  roaster: field,
  /** Where the roaster is, as "City, Country". */
  roasterRegion: field,
  /** Where the coffee was grown (country, and region if shown). */
  origin: field,
  process: field,
  varietal: field,
  /** 1 (light) to 5 (dark), when the bag states the roast. */
  roast: z
    .preprocess(
      (value) => (typeof value === 'string' ? Number(value) : value),
      z.number().int().min(1).max(5),
    )
    .nullable()
    .catch(null)
    .default(null),
})
export type LabelScan = z.infer<typeof labelScanSchema>

/**
 * Reply of `POST /api/ai/scan-label`: what the bag says, and the coffees
 * already on ReBloomify that it looks like (best match first).
 */
export const labelScanResultSchema = labelScanSchema.extend({
  matches: z.array(brewableSchema).default([]),
})
export type LabelScanResult = z.infer<typeof labelScanResultSchema>

/**
 * AI connector modules. Each is a provider a user can connect with their
 * own account; OpenRouter is the first, and more can be added here and in
 * `apps/web/worker/ai/providers.ts`.
 */
export const AI_PROVIDERS = [
  {
    id: 'openrouter',
    name: 'OpenRouter',
    description:
      'One account for many AI models. Usage is billed to your own OpenRouter credit.',
    /** Whether the provider offers a "connect your account" approval flow. */
    oauth: true,
    keysUrl: 'https://openrouter.ai/keys',
    keyPlaceholder: 'sk-or-…',
  },
] as const
export type AiProviderId = (typeof AI_PROVIDERS)[number]['id']
export const aiProviderIdSchema = z.enum(
  AI_PROVIDERS.map((provider) => provider.id) as [
    AiProviderId,
    ...AiProviderId[],
  ],
)

/** Which AI provider, if any, the signed-in user has connected. */
export const aiConnectionSchema = z.object({
  connected: z.boolean(),
  provider: aiProviderIdSchema.nullable().default(null),
})

/** Body of `PUT /api/ai/key`: connect by pasting an existing API key. */
export const saveAiKeySchema = z.object({
  provider: aiProviderIdSchema,
  key: z.string().trim().min(8).max(500),
})
export type AiConnection = z.infer<typeof aiConnectionSchema>

/**
 * Longest edge, in pixels, a bag photo is scaled down to before it leaves
 * the browser. Enough to read a label and to show on a recipe page; phone
 * originals are several times larger than either needs.
 */
export const LABEL_PHOTO_MAX_EDGE = 1280
/** JPEG quality used for the scaled-down photo. */
export const LABEL_PHOTO_QUALITY = 0.82
/** Upper bound on the uploaded photo, as a base64 data URL. */
export const LABEL_PHOTO_MAX_CHARS = 4_000_000

/** Body of `POST /api/ai/scan-label`. */
export const scanLabelRequestSchema = z.object({
  /** A `data:image/jpeg;base64,…` (or png/webp) URL. */
  image: z
    .string()
    .max(LABEL_PHOTO_MAX_CHARS)
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/),
})

/** Photo uploads: types accepted and the size limit after downscaling. */
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const PHOTO_MAX_BYTES = 2_000_000

const draftDetail = z
  .string()
  .trim()
  .max(120)
  .nullish()
  .transform((value) => value || null)

/** Whether an address is one a roaster's page could be read from. */
export function isPageUrl(value: string): boolean {
  // https, a host name ending in a word (so not a numeric address), no
  // sign-in details, and nothing with spaces in it.
  return /^https:\/\/([a-z0-9-]+\.)+[a-z][a-z0-9-]*(:\d+)?([/?#]\S*)?$/i.test(
    value,
  )
}

/**
 * Body of `POST /api/ai/draft-recipe`: the coffee or tea to draft a recipe
 * for. It needs at least a name or a roaster to search for.
 */
export const draftRecipeRequestSchema = z
  .object({
    kind: z.enum(['coffee', 'tea']).default('coffee'),
    name: draftDetail,
    roaster: draftDetail,
    origin: draftDetail,
    process: draftDetail,
    varietal: draftDetail,
    /** 1 (light) to 5 (dark). */
    roast: z.number().int().min(1).max(5).nullish().default(null),
    /**
     * The roaster's own page for this coffee, if the person has it. It is
     * read and handed to the model alongside what the search finds.
     */
    url: z
      .string()
      .trim()
      .max(500)
      .nullish()
      .transform((value) => value || null)
      .refine((value) => value === null || isPageUrl(value), {
        message: 'Give a full https address',
      }),
  })
  .refine((body) => body.name !== null || body.roaster !== null, {
    message: 'Give a name or a roaster',
  })
export type DraftRecipeRequest = z.infer<typeof draftRecipeRequestSchema>

/** A page the draft was based on. */
export const draftSourceSchema = z.object({
  title: z.string(),
  url: z.string().url(),
})
export type DraftSource = z.infer<typeof draftSourceSchema>

/**
 * A recipe drafted by a model from what it found on the web about the
 * coffee (the roaster's own brewing advice above all). A starting point
 * for the editor: people check and change it before saving.
 */
export const recipeDraftSchema = z.object({
  recipe: recipeSchema,
  /** Why these numbers, in a few sentences. */
  notes: z.string(),
  /** Whether the roaster's own advice for this coffee was found. */
  foundGuidance: z.boolean(),
  sources: z.array(draftSourceSchema),
  /**
   * Similar coffees here whose recipes were shown to the model, so the
   * draft suits the machine as well as the roaster's advice.
   */
  basedOn: z
    .array(z.object({ brewableId: z.string(), label: z.string() }))
    .default([]),
  /** False when the web search failed and the draft was made without it. */
  searched: z.boolean().default(true),
  /** Why the roaster's page that was given could not be used, if so. */
  pageProblem: z.string().nullable().default(null),
})
export type RecipeDraft = z.infer<typeof recipeDraftSchema>

const number = z.coerce.number().refine(Number.isFinite)

/** What the model is asked for. Deliberately loose: `draftToRecipe` tidies it. */
const rawDraftSchema = z.object({
  doseG: number,
  ratio: number,
  grindSize: number.nullish(),
  rpm: number.nullish(),
  pours: z
    .array(
      z.object({
        volumeMl: number,
        temperatureC: number,
        pauseS: number.nullish(),
        flowRateMlPerS: number.nullish(),
        pattern: z.string().nullish(),
        agitateBefore: z.boolean().nullish(),
        agitateAfter: z.boolean().nullish(),
      }),
    )
    .min(1),
})

const clamp = (value: number, range: { min: number; max: number }) =>
  Math.min(range.max, Math.max(range.min, value))

/**
 * Turn a model's suggested numbers into a recipe the Studio can run: every
 * value is brought inside the ranges xBloom's own recipes use and onto its
 * steps, and the pours are scaled to add up to dose × ratio exactly. Null
 * when the suggestion is not usable at all.
 */
export function draftToRecipe(
  raw: unknown,
  kind: 'coffee' | 'tea',
): Recipe | null {
  const parsed = rawDraftSchema.safeParse(raw)
  if (!parsed.success) return null
  const tea = kind === 'tea'
  const limits = tea ? TEA_LIMITS : STUDIO_LIMITS
  const draft = parsed.data
  // Half grams and half ratios, as the editor's dials step.
  const doseG = clamp(Math.round(draft.doseG * 2) / 2, limits.doseG)
  const ratio = clamp(Math.round(draft.ratio * 2) / 2, limits.ratio)
  const pours: Pour[] = draft.pours.slice(0, limits.pours.max).map((pour) => {
    const pattern = pourPatternSchema.safeParse(pour.pattern)
    return {
      volumeMl: clamp(Math.round(pour.volumeMl), limits.volumeMl),
      // Above the range is xBloom's "boiling" setting, not a temperature.
      temperatureC:
        pour.temperatureC > limits.temperatureC.max
          ? BOILING_TEMPERATURE_C
          : Math.max(limits.temperatureC.min, Math.round(pour.temperatureC)),
      flowRateMlPerS: clamp(
        Math.round((pour.flowRateMlPerS ?? limits.flowRateMlPerS.min) * 10) /
          10,
        limits.flowRateMlPerS,
      ),
      pattern: pattern.success ? pattern.data : tea ? 'spiral' : 'circular',
      pauseS: clamp(Math.round(pour.pauseS ?? 0), limits.pauseS),
      agitateBefore: pour.agitateBefore ?? false,
      agitateAfter: pour.agitateAfter ?? false,
    }
  })
  const { rpm } = limits
  const recipe = recipeSchema.safeParse({
    machine: 'studio',
    cupType: tea ? 'tea' : 'omni',
    doseG,
    ratio,
    // Tea is not ground.
    grindSize: tea
      ? null
      : clamp(Math.round(draft.grindSize ?? 55), limits.grindSize),
    rpm: tea
      ? null
      : clamp(Math.round((draft.rpm ?? 100) / rpm.step) * rpm.step, rpm),
    bypass: null,
    pours: scalePoursTo(pours, Math.round(doseG * ratio)),
  })
  return recipe.success ? recipe.data : null
}
