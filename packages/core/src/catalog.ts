import { z } from 'zod'
import { cupTypeSchema, machineSchema } from './recipe'

export const recipeTypeSchema = z.enum(['coffee', 'tea'])
export type RecipeType = z.infer<typeof recipeTypeSchema>

/**
 * A catalogue entry: link-out metadata for a recipe published elsewhere.
 * It never carries brew parameters; `shareUrl` opens the recipe at its source.
 */
export const catalogEntrySchema = z.object({
  id: z.number().int(),
  sourceId: z.string(),
  sourceName: z.string(),
  title: z.string(),
  author: z.string(),
  /** The author's ReBloomify account: the owner of a coffee made here. */
  authorId: z.string().nullable().default(null),
  official: z.boolean(),
  recipeType: recipeTypeSchema,
  machine: machineSchema.nullable(),
  cupType: cupTypeSchema.nullable(),
  kind: z.string().nullable(),
  roast: z.number().int().nullable(),
  /** Normalised growing regions, e.g. `Ethiopia`, `Ethiopia/Guji`. */
  regions: z.array(z.string()),
  origins: z.array(z.string()),
  varietals: z.array(z.string()),
  processes: z.array(z.string()),
  flavors: z.array(z.string()),
  /**
   * Likes on the source site (xBloom's hub) as of the last sync. Shown as
   * approximate: it is a snapshot of someone else's counter.
   */
  likes: z.number().int(),
  /** When `likes` was last refreshed, ms since the epoch. */
  syncedAt: z.number(),
  /** How many ReBloomify users have favourited this recipe. */
  favourites: z.number().int(),
  /**
   * This recipe as stored on ReBloomify, once someone has favourited,
   * brewed, kept or iterated on it; null until then.
   */
  iterationId: z.string().nullable(),
  /**
   * For a coffee or tea made on ReBloomify (source `rebloomify`), its
   * brewable; null for an xBloom recipe.
   */
  brewableId: z.string().nullable().default(null),
  /**
   * How many recipes this stands for: the recipe itself plus every
   * iteration based on it, directly or not (for a ReBloomify coffee, every
   * recipe for it). Never less than 1: an xBloom recipe nobody has stored
   * yet is still one recipe.
   */
  iterations: z.number().int(),
  shareUrl: z.string(),
  sourceUrl: z.string(),
})
export type CatalogEntry = z.infer<typeof catalogEntrySchema>

export const catalogSortSchema = z.enum(['relevance', 'popular', 'title'])
export type CatalogSort = z.infer<typeof catalogSortSchema>

/**
 * The catalogue source for coffees and teas made on ReBloomify, listed
 * next to xBloom's recipes.
 */
export const REBLOOM_SOURCE_ID = 'rebloomify'

/**
 * Who published a recipe: xBloom itself, a community member on xBloom's
 * hub, or someone on ReBloomify.
 */
export const catalogAuthorSchema = z.enum(['official', 'community', 'rebloom'])
export type CatalogAuthor = z.infer<typeof catalogAuthorSchema>

export const MAX_TAG_FILTERS = 8

/**
 * A comma-separated list of tags in a query string. Tags never contain
 * commas (the catalogue splits on them when ingesting).
 */
const tagListSchema = z
  .string()
  .max(600)
  .optional()
  .transform((value) => parseTagList(value))

export function parseTagList(value: string | undefined): string[] {
  const seen = new Map<string, string>()
  for (const part of (value ?? '').split(',')) {
    const tag = part.trim()
    if (tag && !seen.has(tag.toLowerCase())) seen.set(tag.toLowerCase(), tag)
  }
  return [...seen.values()].slice(0, MAX_TAG_FILTERS)
}

export const CATALOG_PAGE_SIZE = 24

/** Query-string parameters accepted by `GET /api/catalog`. */
export const catalogQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  machine: machineSchema.optional(),
  cupType: cupTypeSchema.optional(),
  type: recipeTypeSchema.optional(),
  author: catalogAuthorSchema.optional(),
  /** Recipes must carry every one of these tags. */
  tags: tagListSchema,
  /** Recipes must carry none of these tags. */
  notTags: tagListSchema,
  sort: catalogSortSchema.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
})
export type CatalogQuery = z.infer<typeof catalogQuerySchema>

export const catalogPageSchema = z.object({
  items: z.array(catalogEntrySchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
})
export type CatalogPage = z.infer<typeof catalogPageSchema>

const facetSchema = z.array(z.object({ value: z.string(), count: z.number() }))

export const catalogFacetsSchema = z.object({
  total: z.number().int(),
  authors: facetSchema,
  machines: facetSchema,
  cupTypes: facetSchema,
})
export type CatalogFacets = z.infer<typeof catalogFacetsSchema>

export const TAG_SEARCH_LIMIT = 12

/** Response of `GET /api/catalog/tags?q=`: matching tags, best first. */
export const tagSearchSchema = z.object({ tags: facetSchema })
export type TagSearch = z.infer<typeof tagSearchSchema>

export const ROAST_LABELS: Record<number, string> = {
  1: 'Light',
  2: 'Medium-light',
  3: 'Medium',
  4: 'Medium-dark',
  5: 'Dark',
}

/**
 * Namespaced tags. Plain tags match a recipe's origins, varietals,
 * processes and flavours as written; these match a specific attribute.
 * Tag matching ignores case.
 */
export const ROAST_TAG_PREFIX = 'roast:'
export const ORIGIN_TAG_PREFIX = 'origin:'

const ROAST_SLUGS: Record<number, string> = {
  1: 'light',
  2: 'medium-light',
  3: 'medium',
  4: 'medium-dark',
  5: 'dark',
}

/** `roast:medium` for roast level 3; null for an unknown level. */
export function roastTag(roast: number | null): string | null {
  const slug = roast === null ? undefined : ROAST_SLUGS[roast]
  return slug ? `${ROAST_TAG_PREFIX}${slug}` : null
}

/** The roast level (1–5) a `roast:` tag names, or null. */
export function roastFromTag(tag: string): number | null {
  const lower = tag.toLowerCase()
  if (!lower.startsWith(ROAST_TAG_PREFIX)) return null
  const slug = lower.slice(ROAST_TAG_PREFIX.length)
  const match = Object.entries(ROAST_SLUGS).find(([, value]) => value === slug)
  return match ? Number(match[0]) : null
}

/** `origin:Ethiopia/Guji` for the region `Ethiopia/Guji`. */
export function originTag(region: string): string {
  return `${ORIGIN_TAG_PREFIX}${region}`
}

/** The region an `origin:` tag names, or null if it is another kind of tag. */
export function regionFromTag(tag: string): string | null {
  return tag.toLowerCase().startsWith(ORIGIN_TAG_PREFIX)
    ? tag.slice(ORIGIN_TAG_PREFIX.length).trim() || null
    : null
}

/** `~5,123`: a count that is a snapshot, not live. */
export function approximateCount(count: number): string {
  return `~${count.toLocaleString('en-US')}`
}

export const AUTHOR_LABELS = {
  official: 'xBloom official',
  community: 'Community',
  rebloom: 'ReBloom',
} as const

export const MACHINE_LABELS = {
  studio: 'Studio',
  original: 'Original',
} as const

export const CUP_TYPE_LABELS = {
  xpod: 'xPod',
  omni: 'Omni dripper',
  other: 'Other dripper',
  tea: 'Tea brewer',
} as const

/**
 * Turn free-text user input into an FTS5 MATCH expression: every word must
 * match as a prefix. Returns null when there is nothing searchable.
 */
export function toFtsQuery(input: string): string | null {
  const words = input
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 0)
    .slice(0, 8)
  if (words.length === 0) return null
  return words.map((word) => `"${word}"*`).join(' ')
}
