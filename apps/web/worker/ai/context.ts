import {
  brewableKey,
  brewableLabel,
  isPageUrl,
  recipeHeadline,
  recipeSchema,
  ROAST_LABELS,
  type DraftRecipeRequest,
} from '@rebloomify/core'

/** What a recipe draft is given besides the coffee's own details. */
export interface DraftContext {
  /** The roaster's page for the coffee, when the person gave its address. */
  page: PageText | null
  /** Why the page could not be used, when it was asked for and failed. */
  pageProblem: string | null
  /** Recipes people here brew for similar coffees. */
  similar: SimilarRecipe[]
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
         (SELECT count(*) FROM brews w WHERE w.branch_id = b.id) AS brews,
         (SELECT i.recipe FROM iterations i WHERE i.branch_id = b.id
          ORDER BY i.id DESC LIMIT 1) AS recipe
       FROM brewables c JOIN branches b ON b.brewable_id = c.id
       WHERE c.kind = ?1 AND (c.process IS NOT NULL OR c.origin IS NOT NULL
         OR c.varietal IS NOT NULL OR c.roast IS NOT NULL)
       ORDER BY b.updated_at DESC LIMIT 400`,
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
    const pours = recipe.data.pours
      .map(
        (pour) =>
          `${pour.volumeMl} ml at ${pour.temperatureC} C then ${pour.pauseS} s`,
      )
      .join('; ')
    const label = brewableLabel(row)
    similar.push({
      brewableId: row.id,
      label,
      summary: `${label} (${attributes}): ${recipeHeadline(recipe.data)}${
        recipe.data.rpm === null ? '' : `, ${recipe.data.rpm} RPM`
      }. Pours: ${pours}.`,
    })
    if (similar.length === limit) break
  }
  return similar
}
