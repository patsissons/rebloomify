import { z } from 'zod'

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
  /** How many recipes (branches) are attached to this coffee. */
  recipes: z.number().int().default(0),
  /** Brews logged across all of its recipes, and their average rating. */
  brews: z.number().int().default(0),
  rating: z.number().nullable().default(null),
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

/**
 * Body of `PUT /api/branches/:id/brewable`: attach a recipe to an existing
 * coffee, or to a new one made from a name (and roaster).
 */
export const attachBrewableSchema = z.union([
  z.object({ brewableId: z.string().min(1) }),
  z.object({ name: short, roaster: short.nullable().default(null) }),
])
export type AttachBrewable = z.infer<typeof attachBrewableSchema>
