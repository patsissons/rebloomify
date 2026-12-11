import { z } from 'zod'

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
})
export type LabelScan = z.infer<typeof labelScanSchema>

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
