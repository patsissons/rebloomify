import { z } from 'zod'
import { labelScanSchema, type LabelScan } from '@rebloomify/core'

/**
 * OpenRouter, used with each user's own account ("bring your own key").
 * Connecting is OpenRouter's OAuth PKCE flow, which hands back an API key
 * billed to that user's credits.
 */
const OPENROUTER = 'https://openrouter.ai'

/** A small, inexpensive model that reads images. */
export const LABEL_SCAN_MODEL = 'anthropic/claude-haiku-5.5'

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

/** Read a coffee bag photo with the user's own key. */
export async function scanLabel(
  fetcher: typeof fetch,
  apiKey: string,
  imageDataUrl: string,
): Promise<LabelScan> {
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
      body: JSON.stringify({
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
      }),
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
    .object({
      choices: z
        .array(z.object({ message: z.object({ content: z.string() }) }))
        .min(1),
    })
    .safeParse(await response.json().catch(() => null))
  if (!reply.success) throw new AiError(502, 'Unexpected reply from the model')
  const scan = labelScanSchema.safeParse(
    extractJson(reply.data.choices[0]!.message.content),
  )
  if (!scan.success) throw new AiError(502, 'The model did not return details')
  return scan.data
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
