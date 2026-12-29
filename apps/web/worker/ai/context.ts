import {
  brewableKey,
  brewableLabel,
  growingRegions,
  isPageUrl,
  recipeHeadline,
  recipeSchema,
  ROAST_LABELS,
  type DraftEvidence,
  type DraftRecipeRequest,
  type Recipe,
} from '@rebloomify/core'

/** What a recipe draft is given besides the coffee's own details. */
export interface DraftContext {
  /** The roaster's page for the coffee, when the person gave its address. */
  page: PageText | null
  /** Why the page could not be used, when it was asked for and failed. */
  pageProblem: string | null
  /** Recipes people here brew for similar coffees. */
  similar: SimilarRecipe[]
  /** xBloom's own recipes for similar coffees, one line each. */
  official?: { entryId: number; title: string; summary: string }[]
}

export interface PageText {
  url: string
  title: string
  text: string
}

export interface SimilarRecipe {
  brewableId: string
  label: string
  /** The coffee's attributes and the recipe, as one line for the model. */
  summary: string
}

/** How much of a page is read, and how much of it the model is shown. */
const PAGE_MAX_BYTES = 1_500_000
const PAGE_TEXT_CHARS = 5000
const PAGE_TIMEOUT_MS = 8000

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  deg: '°',
}

const decode = (text: string) =>
  text
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCodePoint(Number(code) || 32),
    )
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) =>
      String.fromCodePoint(parseInt(code, 16) || 32),
    )
    .replace(/&([a-z]+);/gi, (whole, name: string) => ENTITIES[name] ?? whole)

const tidy = (text: string) => decode(text).replace(/\s+/g, ' ').trim()

/**
 * The readable text of a web page: its title and description, then the
 * part of its body that talks about the coffee. Scripts, styles and
 * markup are dropped.
 */
export function pageText(html: string, about: string | null): PageText {
  const title = tidy(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '')
  const described = [
    ...html.matchAll(
      /<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]*>/gi,
    ),
  ]
    .map((match) => /content=["']([^"']*)["']/i.exec(match[0])?.[1] ?? '')
    .map(tidy)
    .filter(Boolean)
  const body = tidy(
    html
      .replace(
        /<(script|style|noscript|svg|template|head)\b[\s\S]*?<\/\1>/gi,
        ' ',
      )
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
  // Shop pages open with menus; start a little before the coffee's name.
  const found = about
    ? body.toLowerCase().indexOf(about.trim().toLowerCase())
    : -1
  const from = Math.max(0, found - 200)
  const text = [...new Set(described), body.slice(from)]
    .join('\n')
    .slice(0, PAGE_TEXT_CHARS)
  return { url: '', title: title.slice(0, 160), text }
}

/**
 * Read a roaster's page. Only public https pages are fetched; the answer
 * is the page's text or a short reason it could not be read.
 */
export async function readPage(
  fetcher: typeof fetch,
  url: string,
  about: string | null,
): Promise<PageText | { problem: string }> {
  if (!isPageUrl(url)) return { problem: 'The address is not a web page.' }
  let response: Response
  try {
    response = await fetcher(url, {
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'User-Agent': 'Mozilla/5.0 (compatible; recipe-page-reader)',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
    })
  } catch {
    return { problem: 'The page could not be reached.' }
  }
  if (!response.ok) {
    return { problem: `The page answered with an error (${response.status}).` }
  }
  const type = response.headers.get('Content-Type') ?? ''
  if (type && !/html|text\/plain/i.test(type)) {
    return { problem: 'The address is not a web page.' }
  }
  const bytes = await response.arrayBuffer().catch(() => null)
  if (!bytes) return { problem: 'The page could not be read.' }
  const html = new TextDecoder().decode(bytes.slice(0, PAGE_MAX_BYTES))
  const page = pageText(html, about)
  if (page.text.length < 40) {
    return { problem: 'The page had no text to read.' }
  }
  return { ...page, url }
}

const words = (text: string | null) =>
  new Set(
    brewableKey(text)
      .split(' ')
      .filter((word) => word.length > 3),
  )

const shares = (a: Set<string>, b: Set<string>) =>
  [...a].some((word) => b.has(word))

interface Candidate {
  id: string
  name: string
  roaster: string | null
  origin: string | null
  process: string | null
  varietal: string | null
  roast: number | null
  brews: number
  recipe: string | null
}

/**
 * Recipes people here brew for coffees like this one: the same process
 * and roast count most, then a shared growing region and variety. At most
 * `limit` coffees, one recipe each (the most brewed).
 */
export async function similarRecipes(
  db: D1Database,
  input: DraftRecipeRequest,
  limit = 3,
): Promise<SimilarRecipe[]> {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.name, c.roaster, c.origin, c.process, c.varietal,
         c.roast,
         (SELECT count(*) FROM brews w WHERE w.iteration_id = i.id) AS brews,
         i.recipe
       FROM brewables c JOIN iterations i ON i.brewable_id = c.id
       WHERE c.kind = ?1 AND (c.process IS NOT NULL OR c.origin IS NOT NULL
         OR c.varietal IS NOT NULL OR c.roast IS NOT NULL)
       ORDER BY i.updated_at DESC LIMIT 400`,
    )
    .bind(input.kind)
    .all<Candidate>()

  const self = `${brewableKey(input.name)}|${brewableKey(input.roaster)}`
  const process = brewableKey(input.process)
  const origin = words(input.origin)
  const varietal = words(input.varietal)
  const best = new Map<string, { score: number; row: Candidate }>()
  for (const row of results) {
    if (`${brewableKey(row.name)}|${brewableKey(row.roaster)}` === self) {
      continue
    }
    let score = 0
    if (process && brewableKey(row.process) === process) score += 3
    if (input.roast !== null && row.roast !== null) {
      const apart = Math.abs(input.roast - row.roast)
      score += apart === 0 ? 3 : apart === 1 ? 1 : 0
    }
    if (shares(origin, words(row.origin))) score += 2
    if (shares(varietal, words(row.varietal))) score += 1
    if (score < 2) continue
    const kept = best.get(row.id)
    if (!kept || row.brews > kept.row.brews) best.set(row.id, { score, row })
  }

  const similar: SimilarRecipe[] = []
  const ranked = [...best.values()].sort(
    (a, b) => b.score - a.score || b.row.brews - a.row.brews,
  )
  for (const { row } of ranked) {
    let parsed: unknown = null
    try {
      parsed = JSON.parse(row.recipe ?? 'null')
    } catch {
      // Skipped below.
    }
    const recipe = recipeSchema.safeParse(parsed)
    if (!recipe.success) continue
    const attributes = [
      row.process,
      row.origin,
      row.varietal,
      row.roast === null ? null : `${ROAST_LABELS[row.roast]} roast`,
    ]
      .filter(Boolean)
      .join(', ')
    const label = brewableLabel(row)
    similar.push({
      brewableId: row.id,
      label,
      summary: `${label} (${attributes}): ${recipeLine(recipe.data)}`,
    })
    if (similar.length === limit) break
  }
  return similar
}

/** A recipe as one line for the model: headline numbers, then each pour. */
export function recipeLine(recipe: Recipe): string {
  const pours = recipe.pours
    .map(
      (pour) =>
        `${pour.volumeMl} ml at ${pour.temperatureC} C, ${pour.pattern}${
          pour.agitateBefore || pour.agitateAfter ? ', agitated' : ''
        }, then ${pour.pauseS} s`,
    )
    .join('; ')
  return `${recipeHeadline(recipe)}${
    recipe.rpm === null ? '' : `, ${recipe.rpm} RPM`
  }. Pours: ${pours}.`
}

/**
 * A recipe in full for the model to adjust: the headline numbers, then a
 * line for each pour with everything the machine is told about it.
 */
export function recipeDetail(recipe: Recipe): string[] {
  return [
    `${recipeHeadline(recipe)}${
      recipe.rpm === null ? '' : `, grinder speed ${recipe.rpm} RPM`
    }`,
    ...recipe.pours.map((pour, index) => {
      const agitated = [
        pour.agitateBefore ? 'before' : null,
        pour.agitateAfter ? 'after' : null,
      ]
        .filter(Boolean)
        .join(' and ')
      return `${index + 1}. ${pour.volumeMl} ml at ${pour.temperatureC} C, ${
        pour.flowRateMlPerS
      } ml/s, ${pour.pattern}${
        agitated ? `, agitated ${agitated}` : ''
      }, then ${pour.pauseS} s`
    }),
    ...(recipe.bypass
      ? [
          `Bypass: ${recipe.bypass.volumeMl} ml at ${recipe.bypass.temperatureC} C added to the cup afterwards (kept as it is).`,
        ]
      : []),
  ]
}

/** The evidence the browser sent, as lines for the model. */
export function officialLines(
  evidence: DraftEvidence[],
): NonNullable<DraftContext['official']> {
  return evidence.map((item) => {
    const attributes = [
      item.process,
      item.origin,
      item.roast === null ? null : `${ROAST_LABELS[item.roast]} roast`,
    ]
      .filter(Boolean)
      .join(', ')
    return {
      entryId: item.entryId,
      title: item.title,
      summary: `${item.title}${attributes ? ` (${attributes})` : ''}: ${recipeLine(item.recipe)}`,
    }
  })
}

export interface CatalogCandidate {
  id: number
  title: string
  shareUrl: string
  roast: number | null
  regions: string[]
  processes: string[]
  varietals: string[]
  likes: number
}

const lowered = (values: string[]) =>
  values.map((value) => value.trim().toLowerCase()).filter(Boolean)

/**
 * The catalogue recipes most like a coffee: the same roast and process
 * count most, then a shared growing region and variety. Ties go to the
 * better liked. Only recipes with something in common are returned.
 */
export function rankCatalogEntries(
  rows: CatalogCandidate[],
  input: Pick<DraftRecipeRequest, 'roast' | 'process' | 'origin' | 'varietal'>,
  limit: number,
): CatalogCandidate[] {
  const processes = lowered((input.process ?? '').split(/[,/&+]| and /i))
  const regions = new Set(growingRegions([input.origin ?? '']))
  const varietals = lowered((input.varietal ?? '').split(/[,/&+]| and /i))
  return rows
    .map((row) => {
      let score = 0
      if (input.roast !== null && row.roast !== null) {
        const apart = Math.abs(input.roast - row.roast)
        score += apart === 0 ? 3 : apart === 1 ? 1 : 0
      }
      const theirs = lowered(row.processes)
      if (processes.some((process) => theirs.includes(process))) score += 3
      score += Math.min(
        4,
        2 * row.regions.filter((region) => regions.has(region)).length,
      )
      const grown = lowered(row.varietals)
      if (varietals.some((varietal) => grown.includes(varietal))) score += 1
      return { row, score }
    })
    .filter(({ score }) => score >= 3)
    .sort((a, b) => b.score - a.score || b.row.likes - a.row.likes)
    .slice(0, limit)
    .map(({ row }) => row)
}

/**
 * xBloom's own Studio recipes in the catalogue that are most like this
 * coffee. Only their links are known here: the browser fetches the
 * recipes themselves from xBloom for the one draft.
 */
export async function similarCatalogEntries(
  db: D1Database,
  input: DraftRecipeRequest,
  limit: number,
): Promise<CatalogCandidate[]> {
  if (input.kind !== 'coffee') return []
  const { results } = await db
    .prepare(
      `SELECT id, title, share_url, roast, regions, processes, varietals, likes
       FROM catalog_entries
       WHERE recipe_type = 'coffee' AND official = 1 AND machine = 'studio'
         AND (?1 IS NULL OR roast IS NULL OR roast BETWEEN ?1 - 1 AND ?1 + 1)
       ORDER BY likes DESC LIMIT 2500`,
    )
    .bind(input.roast)
    .all<{
      id: number
      title: string
      share_url: string
      roast: number | null
      regions: string
      processes: string
      varietals: string
      likes: number
    }>()
  const list = (json: string): string[] => {
    try {
      const parsed: unknown = JSON.parse(json)
      return Array.isArray(parsed) ? parsed.map(String) : []
    } catch {
      return []
    }
  }
  return rankCatalogEntries(
    results.map((row) => ({
      id: row.id,
      title: row.title,
      shareUrl: row.share_url,
      roast: row.roast,
      regions: list(row.regions),
      processes: list(row.processes),
      varietals: list(row.varietals),
      likes: row.likes,
    })),
    input,
    limit,
  )
}

/** The largest photo taken from a roaster's page, before it is scaled. */
const PAGE_PHOTO_MAX_BYTES = 8_000_000

/** An address found in a page, made absolute and https; null if unusable. */
function absoluteUrl(found: string, pageUrl: string): string | null {
  try {
    const url = new URL(decode(found.trim()), pageUrl)
    // Shops often give the plain-http form of an address that also
    // answers on https.
    if (url.protocol === 'http:') url.protocol = 'https:'
    return isPageUrl(url.toString()) ? url.toString() : null
  } catch {
    return null
  }
}

/**
 * The photo a page puts forward for itself: the picture link previews
 * use, which on a roaster's product page is the product photo.
 */
export function pagePhotoUrl(html: string, pageUrl: string): string | null {
  for (const property of [
    'og:image:secure_url',
    'og:image',
    'twitter:image',
    'twitter:image:src',
  ]) {
    for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
      const named = new RegExp(
        `(?:property|name)=["']${property}["']`,
        'i',
      ).test(tag[0])
      const content = /content=["']([^"']+)["']/i.exec(tag[0])?.[1]
      if (!named || !content) continue
      const url = absoluteUrl(content, pageUrl)
      if (url) return url
    }
  }
  return null
}

/**
 * Fetch the photo a roaster's page puts forward. The bytes go back to the
 * person's browser, which scales them like any photo it is given; nothing
 * is stored here.
 */
export async function readPagePhoto(
  fetcher: typeof fetch,
  pageUrl: string,
): Promise<{ bytes: ArrayBuffer; type: string } | { problem: string }> {
  if (!isPageUrl(pageUrl)) return { problem: 'The address is not a web page.' }
  const headers = {
    'User-Agent': 'Mozilla/5.0 (compatible; recipe-page-reader)',
  }
  try {
    const page = await fetcher(pageUrl, {
      headers: { ...headers, Accept: 'text/html,application/xhtml+xml' },
      redirect: 'follow',
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
    })
    if (!page.ok) {
      return { problem: `The page answered with an error (${page.status}).` }
    }
    const html = new TextDecoder().decode(
      (await page.arrayBuffer()).slice(0, PAGE_MAX_BYTES),
    )
    const photoUrl = pagePhotoUrl(html, pageUrl)
    if (!photoUrl) return { problem: 'The page does not offer a photo.' }
    const photo = await fetcher(photoUrl, {
      headers: { ...headers, Accept: 'image/*' },
      redirect: 'follow',
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
    })
    const type = (photo.headers.get('Content-Type') ?? '').split(';')[0]!.trim()
    if (!photo.ok || !/^image\/(jpeg|png|webp)$/.test(type)) {
      return { problem: 'The page’s photo could not be used.' }
    }
    const bytes = await photo.arrayBuffer()
    if (bytes.byteLength === 0 || bytes.byteLength > PAGE_PHOTO_MAX_BYTES) {
      return { problem: 'The page’s photo could not be used.' }
    }
    return { bytes, type }
  } catch {
    return { problem: 'The page could not be reached.' }
  }
}
