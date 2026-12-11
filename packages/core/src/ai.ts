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

/** Whether the signed-in user has connected an AI provider account. */
export const aiConnectionSchema = z.object({ connected: z.boolean() })
export type AiConnection = z.infer<typeof aiConnectionSchema>

/** Longest edge, in pixels, a bag photo is scaled down to before upload. */
export const LABEL_PHOTO_MAX_EDGE = 1568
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
