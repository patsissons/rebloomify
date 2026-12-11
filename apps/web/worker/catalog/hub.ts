import { z } from 'zod'
import { growingRegions, type RecipeType } from '@rebloomify/core'
import type { NewCatalogEntryRow } from '../db/schema'

/**
 * xBloom Recipe Hub (collective.xbloom.com) list endpoint.
 *
 * rebloomify is a link-out catalogue: from each hub item we keep only the
 * title, author, coffee taxonomy and the link. The hub's list response also
 * contains brew parameters (dose, grind, RPM, ratio…); `hubItemSchema` does
 * not declare them, so zod strips them and they are never stored.
 */

export const HUB_SOURCE_ID = 'xbloom-hub'
const HUB_API = 'https://collective-api.xbloom.com'
const HUB_SITE = 'https://collective.xbloom.com'

const stringList = z
  .array(z.string())
  .nullish()
  .transform((value) => value ?? [])

export const hubItemSchema = z.object({
  communityRecipeId: z.number().int(),
  recipeId: z.number().int().nullish(),
  recipeName: z.string().trim().min(1),
  userName: z.string().nullish(),
  official: z.number().nullish(),
  model: z.string().nullish(),
  cupTypeInt: z.number().nullish(),
  type: z.string().nullish(),
  roast: z.number().nullish(),
  origin: stringList,
  varietal: stringList,
  process: stringList,
  flavor: stringList,
  likesCount: z.number().nullish(),
  shareRecipeLink: z.url({ protocol: /^https$/ }),
})
export type HubItem = z.infer<typeof hubItemSchema>

const hubPageSchema = z.object({
  code: z.literal(200),
  data: z.object({
    totalPage: z.number().int(),
    total: z.number().int(),
    list: z.array(z.unknown()),
  }),
})

const CUP_TYPES = { 1: 'xpod', 2: 'omni', 3: 'other', 4: 'tea' } as const
const HUB_RECIPE_TYPE = { coffee: 1, tea: 2 } as const

/** Some hub values are themselves JSON-encoded arrays, e.g. `["Washed"]`. */
function unwrap(value: string): string[] {
  if (value.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(value)
      if (Array.isArray(parsed)) return parsed.map(String)
    } catch {
      // Not JSON after all; treat as plain text.
    }
  }
  return [value]
}

/** Split comma-joined tag strings, trim, and drop blanks and duplicates. */
function tags(values: string[]): string[] {
  const seen = new Set<string>()
  for (const value of values.flatMap(unwrap)) {
    for (const part of value.split(/[,，、·]/)) {
      const tag = part.trim()
      if (tag) seen.add(tag)
    }
  }
  return [...seen]
}

export type CatalogEntryInput = Omit<
  NewCatalogEntryRow,
  'id' | 'firstSeenAt' | 'lastSeenAt'
>

/** Map one hub list item to catalogue metadata, or null if it is unusable. */
export function mapHubItem(
  raw: unknown,
  recipeType: RecipeType,
): CatalogEntryInput | null {
  const parsed = hubItemSchema.safeParse(raw)
  if (!parsed.success) return null
  const item = parsed.data

  const model = item.model?.toLowerCase()
  const title = item.recipeName.replace(/\s+/g, ' ')
  const origins = tags(item.origin)
  // Origin text is the best source; recipes without one often name the
  // country in their title.
  const fromOrigins = growingRegions(item.origin)
  const regions = fromOrigins.length > 0 ? fromOrigins : growingRegions([title])
  const roast = item.roast
  return {
    sourceId: HUB_SOURCE_ID,
    externalId: String(item.communityRecipeId),
    recipeId: item.recipeId != null ? String(item.recipeId) : null,
    title,
    author: item.userName?.trim() || 'Unknown',
    official: item.official === 1,
    recipeType,
    machine: model === 'studio' || model === 'original' ? model : null,
    cupType: CUP_TYPES[item.cupTypeInt as keyof typeof CUP_TYPES] ?? null,
    kind: item.type?.trim() || null,
    roast:
      typeof roast === 'number' && roast >= 1 && roast <= 5
        ? Math.round(roast)
        : null,
    regions,
    origins,
    varietals: tags(item.varietal),
    processes: tags(item.process),
    flavors: tags(item.flavor),
    likes: Math.max(0, Math.round(item.likesCount ?? 0)),
    shareUrl: item.shareRecipeLink,
    sourceUrl: `${HUB_SITE}/recipe/${item.communityRecipeId}`,
  }
}

export interface HubPage {
  totalPages: number
  total: number
  items: unknown[]
}

export async function fetchHubPage(
  fetcher: typeof fetch,
  recipeType: RecipeType,
  pageIndex: number,
  pageSize: number,
): Promise<HubPage> {
  const response = await fetcher(`${HUB_API}/communityRecipe/index/page`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      LanguageType: '0',
      'User-Agent': 'rebloomify-catalog-sync/1.0 (+https://rebloomify.com)',
    },
    body: JSON.stringify({
      pageIndex,
      pageSize,
      keyword: '',
      recipeType: HUB_RECIPE_TYPE[recipeType],
      sort: 1,
      sortType: 2,
    }),
  })
  if (!response.ok) {
    throw new Error(`xBloom hub responded ${response.status}`)
  }
  const page = hubPageSchema.parse(await response.json())
  return {
    totalPages: page.data.totalPage,
    total: page.data.total,
    items: page.data.list,
  }
}
