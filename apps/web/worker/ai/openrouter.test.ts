// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { devAiFetcher } from './devAiFetcher'
import {
  AiError,
  checkKey,
  connectUrl,
  exchangeCode,
  extractJson,
  scanLabel,
} from './openrouter'

const photo = 'data:image/jpeg;base64,AAAA'

describe('connectUrl', () => {
  it('builds OpenRouter’s PKCE approval link', () => {
    const url = new URL(
      connectUrl('https://rebloomify.com/api/ai/callback', 'challenge-1'),
    )

    expect(url.origin + url.pathname).toBe('https://openrouter.ai/auth')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      callback_url: 'https://rebloomify.com/api/ai/callback',
      code_challenge: 'challenge-1',
      code_challenge_method: 'S256',
    })
  })
})

describe('extractJson', () => {
  it('finds the object in a fenced or padded reply', () => {
    expect(extractJson('Sure!\n```json\n{"name":"A"}\n```\nDone.')).toEqual({
      name: 'A',
    })
    expect(extractJson('{"name":null}')).toEqual({ name: null })
  })

  it('returns null when there is no usable object', () => {
    expect(extractJson('I could not read the label.')).toBeNull()
    expect(extractJson('{not json}')).toBeNull()
  })
})

describe('OpenRouter client (against the stand-in)', () => {
  it('exchanges a code for the user’s key', async () => {
    expect(await exchangeCode(devAiFetcher, 'dev-code', 'verifier')).toBe(
      'dev-openrouter-key',
    )
    await expect(
      exchangeCode(devAiFetcher, 'wrong', 'verifier'),
    ).rejects.toBeInstanceOf(AiError)
  })

  it('checks a pasted key without calling an outage "invalid"', async () => {
    expect(await checkKey(devAiFetcher, 'dev-openrouter-key')).toBe('valid')
    expect(await checkKey(devAiFetcher, 'sk-or-wrong')).toBe('invalid')
    expect(await checkKey(devAiFetcher, 'outage-key')).toBe('unknown')
    const offline = (async () => {
      throw new Error('offline')
    }) as unknown as typeof fetch
    expect(await checkKey(offline, 'dev-openrouter-key')).toBe('unknown')
  })

  it('reads a bag label, keeping unknown fields as null', async () => {
    expect(await scanLabel(devAiFetcher, 'dev-openrouter-key', photo)).toEqual({
      name: 'La Esperanza Lot 12',
      roaster: 'Bright Side Roasters',
      roasterRegion: 'Leeds, United Kingdom',
      origin: 'Huila, Colombia',
      process: 'Washed',
      varietal: null,
    })
  })

  it('reports a key that no longer works with its status', async () => {
    const error = await scanLabel(devAiFetcher, 'revoked', photo).catch(
      (caught: unknown) => caught,
    )

    expect(error).toBeInstanceOf(AiError)
    expect((error as AiError).status).toBe(401)
  })

  it('treats a reply with no details as a failure, not as empty details', async () => {
    const chatty = (async () =>
      Response.json({
        choices: [{ message: { content: 'Sorry, the photo is too blurry.' } }],
      })) as unknown as typeof fetch

    await expect(scanLabel(chatty, 'k', photo)).rejects.toThrow(
      'did not return details',
    )
  })
})
