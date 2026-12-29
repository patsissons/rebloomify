import { z } from 'zod'
import { brewableSchema } from './brewables'
import { isPageUrl } from './urls'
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

/**
 * The models a person can choose between, each for reading a bag photo
 * and for drafting a recipe. All read images. Ids are OpenRouter's.
 * Prices are US dollars per million tokens, for showing roughly what a
 * model costs; the provider's own prices are what is charged.
 */
export const AI_MODELS = [
  {
    id: 'anthropic/claude-haiku-5.5',
    name: 'Claude Haiku 5.5',
    maker: 'Anthropic',
    inputPrice: 0.1,
    outputPrice: 0.5,
    scanCents: 0.05,
    draftCents: 0.9,
    effort: null,
  },
  {
    id: 'anthropic/claude-sonnet-5.5',
    name: 'Claude Sonnet 5.5',
    maker: 'Anthropic',
    inputPrice: 2,
    outputPrice: 10,
    scanCents: 0.5,
    draftCents: 3.7,
    effort: null,
  },
  {
    id: 'anthropic/claude-opus-5.5',
    name: 'Claude Opus 5.5',
    maker: 'Anthropic',
    inputPrice: 4,
    outputPrice: 20,
    scanCents: 1,
    draftCents: 7.4,
    effort: null,
  },
  {
    id: 'anthropic/claude-fable-5.2',
    name: 'Claude Fable 5.2',
    maker: 'Anthropic',
    inputPrice: 8,
    outputPrice: 40,
    scanCents: 2,
    draftCents: 15,
    effort: null,
  },
  {
    id: 'deepseek/deepseek-v4.1-flash-1214',
    name: 'DeepSeek V4.1 Flash',
    maker: 'DeepSeek',
    inputPrice: 0.035,
    outputPrice: 0.22,
    scanCents: 0.05,
    draftCents: 0.8,
    effort: 'high',
  },
  {
    id: 'openai/gpt-6.2-sol',
    name: 'GPT-6.2 Sol',
    maker: 'OpenAI',
    inputPrice: 2,
    outputPrice: 10,
    scanCents: 0.3,
    draftCents: 2,
    effort: null,
  },
  {
    id: 'openai/gpt-6.3-astra',
    name: 'GPT-6.3 Astra',
    maker: 'OpenAI',
    inputPrice: 8,
    outputPrice: 40,
    scanCents: 1.2,
    draftCents: 8,
    effort: null,
  },
  {
    id: 'google/gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    maker: 'Google',
    inputPrice: 1.5,
    outputPrice: 7.5,
    scanCents: 0.8,
    draftCents: 3.5,
    effort: null,
  },
  {
    id: 'google/gemini-4-neon',
    name: 'Gemini 4 Neon',
    maker: 'Google',
    inputPrice: 3,
    outputPrice: 15,
    scanCents: 1.3,
    draftCents: 7,
    effort: null,
  },
  {
    id: 'google/gemini-4-carbon',
    name: 'Gemini 4 Carbon',
    maker: 'Google',
    inputPrice: 4,
    outputPrice: 20,
    scanCents: 1.7,
    draftCents: 9.3,
    effort: null,
  },
] as const satisfies readonly {
  id: string
  name: string
  maker: string
  inputPrice: number
  outputPrice: number
  /**
   * Roughly what one bag scan and one recipe draft cost with it, in US
   * cents. A guide only: measured on a real bag in December 2026, except
   * for Claude Opus and Fable, GPT Astra and Gemini Carbon, which are
   * scaled by price from their maker's measured model.
   * DeepSeek's were measured on its 1017 snapshot; 1214 is priced lower,
   * so they are an upper bound.
   */
  scanCents: number
  draftCents: number
  /** How hard the model is asked to think; null leaves it to the model. */
  effort: 'low' | 'medium' | 'high' | null
}[]
export type AiModelId = (typeof AI_MODELS)[number]['id']
export const aiModelIdSchema = z.enum(
  AI_MODELS.map((model) => model.id) as [AiModelId, ...AiModelId[]],
)

/** What each job uses until the person chooses otherwise. */
export const DEFAULT_AI_MODELS = {
  // DeepSeek at high effort read a real bag as well as any model tried and
  // drafted as good a recipe, for a fraction of the others' price.
  scan: 'deepseek/deepseek-v4.1-flash-1214',
  draft: 'deepseek/deepseek-v4.1-flash-1214',
} as const satisfies Record<string, AiModelId>

/** The model for each job. */
export const aiModelChoiceSchema = z.object({
  scan: aiModelIdSchema.catch(DEFAULT_AI_MODELS.scan),
  draft: aiModelIdSchema.catch(DEFAULT_AI_MODELS.draft),
})
export type AiModelChoice = z.infer<typeof aiModelChoiceSchema>

/** Body of `PUT /api/ai/models`. Unlike the stored choice, it is strict. */
export const setAiModelsSchema = z.object({
  scan: aiModelIdSchema,
  draft: aiModelIdSchema,
})

export const aiModel = (id: AiModelId) =>
  AI_MODELS.find((model) => model.id === id)!

/** Which AI provider, if any, the signed-in user has connected. */
export const aiConnectionSchema = z.object({
  connected: z.boolean(),
  provider: aiProviderIdSchema.nullable().default(null),
  /** The model used for each job. */
  models: aiModelChoiceSchema.default(DEFAULT_AI_MODELS),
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

/**
 * One of xBloom's own recipes for a similar coffee, given to the model as
 * evidence of what works on the machine. The browser fetches these from
 * xBloom for the one draft; they are not stored.
 */
export const draftEvidenceSchema = z.object({
  /** The catalogue entry it came from. */
  entryId: z.number().int(),
  title: z
    .string()
    .max(200)
    .transform((value) => value.replace(/\s+/g, ' ').trim().slice(0, 120)),
  recipe: recipeSchema,
  roast: z.number().int().min(1).max(5).nullish().default(null),
  process: draftDetail,
  origin: draftDetail,
})
export type DraftEvidence = z.infer<typeof draftEvidenceSchema>
export const DRAFT_EVIDENCE_MAX = 5

/** The most a person can say to the model about one draft, in characters. */
export const DRAFT_NOTES_MAX = 2000
/** How many brews' tasting notes are offered for one draft. */
const DRAFT_NOTES_BREWS = 10

/**
 * What the notes box of a draft starts with when a recipe is being
 * iterated on: the notes saved on that recipe, then how the person's own
 * brews of it tasted, newest first. They can change or clear it before
 * drafting. Brews that say nothing (no rating, no notes) are left out,
 * and the oldest are dropped first when it would be too long.
 */
export function draftNotesFrom(
  from: {
    message?: string | null
    /** Newest first; `brewedAt` in milliseconds. */
    brews?: { rating: number | null; notes: string; brewedAt: number }[]
  },
  max = DRAFT_NOTES_MAX,
): string {
  const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()
  const message = oneLine(from.message ?? '')
  const lines = (from.brews ?? [])
    .map((brew) => ({ ...brew, notes: oneLine(brew.notes) }))
    .filter((brew) => brew.rating !== null || brew.notes !== '')
    .slice(0, DRAFT_NOTES_BREWS)
    .map((brew) => {
      const day = new Date(brew.brewedAt).toISOString().slice(0, 10)
      const rated =
        brew.rating === null ? 'not rated' : `rated ${brew.rating} of 5`
      return `Brew on ${day}, ${rated}${brew.notes ? `: ${brew.notes}` : ''}`
    })
  const text = () =>
    [...(message ? [`Notes on the recipe: ${message}`] : []), ...lines].join(
      '\n',
    )
  while (lines.length > 0 && text().length > max) lines.pop()
  return text().slice(0, max).trim()
}

/**
 * Reply of `POST /api/ai/draft-evidence`: the catalogue recipes most like
 * the coffee, for the browser to fetch from xBloom.
 */
export const evidenceCandidatesSchema = z.object({
  entries: z.array(
    z.object({ id: z.number().int(), title: z.string(), shareUrl: z.string() }),
  ),
})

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
    /**
     * How much coffee the recipe is for: the dose in the editor. A
     * roaster's guide is written for a bigger brew, so the model is told
     * the dose instead of choosing one.
     */
    doseG: z.number().min(1).max(25).nullish().default(null),
    /** xBloom's own recipes for similar coffees, fetched by the browser. */
    evidence: z.array(draftEvidenceSchema).max(DRAFT_EVIDENCE_MAX).default([]),
    /**
     * What the person wants taken into account, in their own words: the
     * roaster's guidance for a new recipe, or how the recipe being
     * iterated on tasted. Handed to the model as information; not stored.
     */
    givenNotes: z
      .string()
      .trim()
      .max(DRAFT_NOTES_MAX)
      .nullish()
      .transform((value) => value || null),
    /**
     * The recipe being iterated on. When given, the model adjusts it
     * instead of starting from nothing. Not stored.
     */
    base: recipeSchema.nullish().default(null),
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
  /** xBloom's own recipes for similar coffees that the model was shown. */
  official: z
    .array(z.object({ entryId: z.number().int(), title: z.string() }))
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
  let ratio = clamp(Math.round(draft.ratio * 2) / 2, limits.ratio)
  // A half-step of one and an odd number of the other multiply to
  // something-and-a-half millilitres, which whole-millilitre pours can
  // never add up to. Half a step more (or less, at the top) avoids it.
  if (Math.abs(((doseG * ratio) % 1) - 0.5) < 1e-9) {
    ratio += ratio + 0.5 <= limits.ratio.max ? 0.5 : -0.5
  }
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
