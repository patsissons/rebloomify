import { z } from 'zod'
import {
  draftToRecipe,
  labelScanSchema,
  STUDIO_LIMITS,
  TEA_LIMITS,
  type DraftRecipeRequest,
  type DraftSource,
  type LabelScan,
  type RecipeDraft,
} from '@rebloomify/core'

/**
 * OpenRouter, used with each user's own account ("bring your own key").
 * Connecting is OpenRouter's OAuth PKCE flow, which hands back an API key
 * billed to that user's credits.
 */
const OPENROUTER = 'https://openrouter.ai'

/** A small, inexpensive model that reads images. */
export const LABEL_SCAN_MODEL = 'anthropic/claude-haiku-5.5'

/** Writes the recipe draft; stronger than the label reader. */
export const RECIPE_DRAFT_MODEL = 'anthropic/claude-sonnet-5.5'
/** How many web pages the search hands the model for one draft. */
export const DRAFT_SEARCH_RESULTS = 5

export function connectUrl(callbackUrl: string, codeChallenge: string): string {
  const url = new URL(`${OPENROUTER}/auth`)
  url.search = new URLSearchParams({
    callback_url: callbackUrl,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  }).toString()
  return url.toString()
}

export class AiError extends Error {
  constructor(
    /** HTTP status from the provider; 401/403 mean the key no longer works. */
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

/** Exchange the code OpenRouter sent back for the user's API key. */
export async function exchangeCode(
  fetcher: typeof fetch,
  code: string,
  codeVerifier: string,
): Promise<string> {
  const response = await fetcher(`${OPENROUTER}/api/v1/auth/keys`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code,
      code_verifier: codeVerifier,
      code_challenge_method: 'S256',
    }),
  })
  const body = z
    .object({ key: z.string().min(1) })
    .safeParse(await response.json().catch(() => null))
  if (!response.ok || !body.success) {
    throw new AiError(response.status, 'OpenRouter did not issue a key')
  }
  return body.data.key
}

const PROMPT = `You are reading a photo of a bag of coffee beans.
Report only what is printed on the bag. Use null for anything the bag does
not show; do not guess or fill in from general knowledge.

Reply with a single JSON object and nothing else, with exactly these keys:
- "name": the coffee's own name (farm, lot, producer or blend name)
- "roaster": the company that roasted it
- "roasterRegion": where the roaster is, as "City, Country"
- "origin": where the coffee was grown (country, and region if shown)
- "process": the processing method (e.g. Washed, Natural, Honey)
- "varietal": the coffee variety or varieties`

/** The first JSON object in a model's reply, which may be fenced or padded. */
export function extractJson(text: string): unknown {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1)) as unknown
  } catch {
    return null
  }
}

const messageSchema = z.object({
  content: z.string(),
  /** Pages a web search found, as OpenRouter reports them. */
  annotations: z
    .array(
      z.object({
        type: z.string(),
        url_citation: z
          .object({ url: z.string(), title: z.string().nullish() })
          .optional(),
      }),
    )
    .nullish(),
})
type ChatMessage = z.infer<typeof messageSchema>

/** One chat completion with the user's own key. Throws AiError. */
async function chat(
  fetcher: typeof fetch,
  apiKey: string,
  body: Record<string, unknown>,
): Promise<ChatMessage> {
  let response: Response
  try {
    response = await fetcher(`${OPENROUTER}/api/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://rebloomify.com',
        'X-Title': 'ReBloomify',
      },
      body: JSON.stringify(body),
    })
  } catch {
    throw new AiError(0, 'OpenRouter could not be reached')
  }
  if (!response.ok) {
    throw new AiError(
      response.status,
      `OpenRouter responded ${response.status}`,
    )
  }
  const reply = z
    .object({ choices: z.array(z.object({ message: messageSchema })).min(1) })
    .safeParse(await response.json().catch(() => null))
  if (!reply.success) throw new AiError(502, 'Unexpected reply from the model')
  return reply.data.choices[0]!.message
}

/** Read a coffee bag photo with the user's own key. */
export async function scanLabel(
  fetcher: typeof fetch,
  apiKey: string,
  imageDataUrl: string,
): Promise<LabelScan> {
  const message = await chat(fetcher, apiKey, {
    model: LABEL_SCAN_MODEL,
    max_tokens: 400,
    temperature: 0,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: PROMPT },
          { type: 'image_url', image_url: { url: imageDataUrl } },
        ],
      },
    ],
  })
  const scan = labelScanSchema.safeParse(extractJson(message.content))
  if (!scan.success) throw new AiError(502, 'The model did not return details')
  return scan.data
}

/** What the model is told about the machine, so its numbers fit it. */
export function draftPrompt(input: DraftRecipeRequest): string {
  const tea = input.kind === 'tea'
  const limits = tea ? TEA_LIMITS : STUDIO_LIMITS
  const known = [
    ['Name', input.name],
    [tea ? 'Producer' : 'Roaster', input.roaster],
    ['Grown in', input.origin],
    ['Process', input.process],
    ['Variety', input.varietal],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => `- ${label}: ${value}`)
    .join('\n')
  const step = tea ? 'steep' : 'pour'
  return `You are drafting a brewing recipe for the xBloom Studio, an automatic ${
    tea ? 'tea brewer' : 'pour-over coffee machine'
  }, for this ${tea ? 'tea' : 'coffee'}:
${known}

Search the web for brewing advice for this exact ${tea ? 'tea' : 'coffee'}: first the ${
    tea ? "producer's" : "roaster's"
  } own page for it (recommended dose, ratio, water temperature, grind, brew time), then their general brewing guide, then advice for similar ${
    tea ? 'teas' : 'coffees of the same origin, process and roast'
  }. Base the recipe on what you find. Do not invent a source.

The machine works like this:
- Dose ${limits.doseG.min}-${limits.doseG.max} g. Ratio 1:${limits.ratio.min} to 1:${limits.ratio.max}. The ${step}s must add up to dose x ratio in ml.
${
  tea
    ? '- The grinder is not used for tea.'
    : `- Grinder setting ${limits.grindSize.min}-${limits.grindSize.max}, lower is finer; pour-over recipes for it mostly use 45-70. Grinder speed ${limits.rpm.min}-${limits.rpm.max} RPM in steps of ${limits.rpm.step}.`
}
- ${limits.pours.min}-${limits.pours.max} ${step}s, each ${limits.volumeMl.min}-${limits.volumeMl.max} ml at ${limits.temperatureC.min}-${limits.temperatureC.max} C${
    tea
      ? ', followed by a steeping time in seconds (pauseS, up to ' +
        limits.pauseS.max +
        ').'
      : ', followed by a pause of 0-' +
        limits.pauseS.max +
        ' seconds (pauseS). The first pour is the bloom.'
  }
- Pour pattern is "centered", "circular" or "spiral". The machine can agitate before or after a ${step}.

Reply with a single JSON object and nothing else, with exactly these keys:
- "doseG", "ratio", "grindSize", "rpm": numbers${tea ? ' (grindSize and rpm null)' : ''}
- "pours": an array of objects with "volumeMl", "temperatureC", "pauseS", "pattern", "agitateBefore", "agitateAfter"
- "foundGuidance": true only if you found the ${tea ? "producer's" : "roaster's"} own advice for this ${tea ? 'tea' : 'coffee'}
- "notes": two to four sentences saying what the advice was, where it came from and how you turned it into these numbers
- "sources": an array of {"title", "url"} for the pages you actually used`
}

const isWebUrl = (url: string) => /^https?:\/\//i.test(url)

/**
 * Draft a recipe for a coffee from what a web search finds about it. The
 * search is OpenRouter's web plugin, billed to the user's own account on
 * top of the model's tokens.
 */
export async function draftRecipe(
  fetcher: typeof fetch,
  apiKey: string,
  input: DraftRecipeRequest,
): Promise<RecipeDraft> {
  const message = await chat(fetcher, apiKey, {
    model: RECIPE_DRAFT_MODEL,
    max_tokens: 1500,
    temperature: 0.2,
    plugins: [{ id: 'web', max_results: DRAFT_SEARCH_RESULTS }],
    messages: [{ role: 'user', content: draftPrompt(input) }],
  })
  const raw = extractJson(message.content)
  const recipe = draftToRecipe(raw, input.kind)
  if (!recipe) throw new AiError(502, 'The model did not return a recipe')
  const extras = z
    .object({
      notes: z.string().catch(''),
      foundGuidance: z.boolean().catch(false),
      sources: z
        .array(z.object({ title: z.string().catch(''), url: z.string() }))
        .catch([]),
    })
    .parse(raw)

  // The pages the search really returned come first; the ones the model
  // lists itself are kept only as a fallback, since it can misremember.
  const cited = (message.annotations ?? []).flatMap((annotation) =>
    annotation.type === 'url_citation' && annotation.url_citation
      ? [annotation.url_citation]
      : [],
  )
  const sources: DraftSource[] = []
  for (const source of cited.length > 0 ? cited : extras.sources) {
    if (!isWebUrl(source.url)) continue
    if (sources.some((seen) => seen.url === source.url)) continue
    let host = source.url
    try {
      host = new URL(source.url).hostname
    } catch {
      continue
    }
    sources.push({
      title: (source.title ?? '').trim().slice(0, 160) || host,
      url: source.url,
    })
    if (sources.length === 6) break
  }
  return {
    recipe,
    notes: extras.notes.trim().slice(0, 1200),
    foundGuidance: extras.foundGuidance,
    sources,
  }
}

/**
 * Whether OpenRouter accepts the key. 'unknown' when OpenRouter could not
 * be asked, so a key is never called invalid just because of an outage.
 */
export async function checkKey(
  fetcher: typeof fetch,
  apiKey: string,
): Promise<'valid' | 'invalid' | 'unknown'> {
  try {
    const response = await fetcher(`${OPENROUTER}/api/v1/key`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    })
    if (response.ok) return 'valid'
    return response.status === 401 || response.status === 403
      ? 'invalid'
      : 'unknown'
  } catch {
    return 'unknown'
  }
}
