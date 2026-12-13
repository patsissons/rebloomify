import { isPageUrl } from './urls'
import { z } from 'zod'

const fraction = z.number().min(0).max(1)

/**
 * The part of a photo to show, as fractions of the whole photo measured
 * from its top left. The photo itself is kept as it was uploaded; the crop
 * is applied where it is shown. `aspect` is the cropped part's width over
 * its height in pixels, so the space for it is known before it loads.
 */
export const photoCropSchema = z
  .object({
    x: fraction,
    y: fraction,
    width: fraction.min(0.02),
    height: fraction.min(0.02),
    aspect: z.number().min(0.05).max(20),
  })
  .refine(
    (crop) => crop.x + crop.width <= 1.0001 && crop.y + crop.height <= 1.0001,
    'The crop must lie inside the photo',
  )
export type PhotoCrop = z.infer<typeof photoCropSchema>

/** Read a stored crop; anything unreadable counts as not cropped. */
export function parsePhotoCrop(stored: string | null | undefined) {
  if (!stored) return null
  try {
    const crop = photoCropSchema.safeParse(JSON.parse(stored))
    return crop.success ? crop.data : null
  } catch {
    return null
  }
}

/**
 * A brewable is a coffee or a tea: the thing a recipe is for. One is shared
 * by every recipe made for it: the root that recipes from
 * xBloom, the community and ReBloomify users all hang from.
 */
export const brewableSchema = z.object({
  id: z.string(),
  name: z.string(),
  roaster: z.string().nullable(),
  roasterRegion: z.string().nullable(),
  origin: z.string().nullable(),
  process: z.string().nullable(),
  varietal: z.string().nullable(),
  /** 1 (light) to 5 (dark). */
  roast: z.number().nullable(),
  /** Tea is kept alongside coffee; this says which one it is. */
  kind: z.enum(['coffee', 'tea']).default('coffee'),
  /** How many recipes (iterations) there are for this coffee. */
  recipes: z.number().int().default(0),
  /** Brews logged across all of its recipes, and their average rating. */
  brews: z.number().int().default(0),
  rating: z.number().nullable().default(null),
  /** The roaster's own page for this coffee, when someone has given it. */
  pageUrl: z.string().nullable().default(null),
  /** Tasting notes, as the source gave them. */
  flavor: z.string().nullable().default(null),
  /** Where its photo (usually the bag) is served from, if it has one. */
  photoUrl: z.string().nullable().default(null),
  /** The part of the photo to show, when it has been cropped. */
  photoCrop: photoCropSchema.nullable().default(null),
  /**
   * A copy of the cropped part as its own image, for link previews and
   * anything else that cannot crop for itself. Made by the owner's browser
   * after cropping, so a cropped photo may briefly have none.
   */
  photoPreviewUrl: z.string().nullable().default(null),
  /** Created from an xBloom recipe: its details are kept as published. */
  imported: z.boolean().default(false),
  /** Its first recipe, which every other one descends from. */
  rootIterationId: z.string().nullable().default(null),
  /**
   * Its owner: whoever created it, when known. Only they can change its
   * details, merge it or delete it.
   */
  createdBy: z.string().nullable().default(null),
  createdByName: z.string().nullable().default(null),
})
export type Brewable = z.infer<typeof brewableSchema>

/**
 * The form of a coffee or roaster name used to tell whether two spellings
 * mean the same thing: lower case, accents removed, punctuation and extra
 * spaces dropped. "Café  Granja – La Esperanza" and "cafe granja la
 * esperanza" compare equal.
 */
export function brewableKey(text: string | null | undefined): string {
  return (
    (text ?? '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      // Put back together the marks that are part of a letter in other
      // scripts (Japanese voicing marks, for one), which are not accents.
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
      .trim()
  )
}

/** "Roaster · Name", or just the name when the roaster is not known. */
export function brewableLabel(brewable: {
  name: string
  roaster: string | null
}): string {
  return brewable.roaster
    ? `${brewable.roaster} · ${brewable.name}`
    : brewable.name
}

const short = z.string().trim().min(1).max(120)

const detail = z
  .string()
  .trim()
  .max(120)
  .nullable()
  .transform((value) => value || null)

/**
 * Body of `PATCH /api/reblooms/:id`: the corrected details of a shared
 * coffee or tea. Every field is sent; a blank one is cleared.
 */
export const editBrewableSchema = z.object({
  name: short,
  roaster: detail,
  roasterRegion: detail,
  origin: detail,
  process: detail,
  varietal: detail,
  /** 1 (light) to 5 (dark). */
  roast: z.number().int().min(1).max(5).nullable(),
  /** The roaster's own page for it: a public https address, or none. */
  pageUrl: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .transform((value) => value || null)
    .refine((value) => value === null || isPageUrl(value), {
      message: 'Give a full https address',
    })
    .default(null),
})
export type EditBrewable = z.infer<typeof editBrewableSchema>

/** Body of `POST /api/reblooms/:id/merge`: the coffee to merge into. */
export const mergeBrewableSchema = z.object({ intoId: z.string().min(1) })

/** The details of a shared coffee that people can correct, with their names on screen. */
export const BREWABLE_FIELD_LABELS: Record<keyof EditBrewable, string> = {
  name: 'name',
  roaster: 'roaster',
  roasterRegion: 'roaster location',
  origin: 'growing region',
  process: 'process',
  varietal: 'variety',
  roast: 'roast',
  pageUrl: 'roaster’s page',
}

/** One correction to a shared coffee: who changed what, or merged what in. */
export const brewableChangeSchema = z.object({
  id: z.string(),
  kind: z.enum(['edit', 'merge']),
  userId: z.string().nullable(),
  userName: z.string(),
  createdAt: z.number(),
  /** For an edit: which details changed (keys of `EditBrewable`). */
  fields: z.array(z.string()).default([]),
  /** For a merge: the name of the coffee that was merged into this one. */
  mergedName: z.string().nullable().default(null),
})
export type BrewableChange = z.infer<typeof brewableChangeSchema>

/** "Alex changed the roaster and growing region" / "Alex merged X into this". */
export function describeBrewableChange(change: BrewableChange): string {
  if (change.kind === 'merge') {
    return `${change.userName} merged “${change.mergedName ?? 'another entry'}” into this`
  }
  const labels = change.fields.map(
    (field) => BREWABLE_FIELD_LABELS[field as keyof EditBrewable] ?? field,
  )
  if (labels.length === 0) return `${change.userName} edited the details`
  const list =
    labels.length === 1
      ? labels[0]
      : `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`
  return `${change.userName} changed the ${list}`
}
