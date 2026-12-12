// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { devAiFetcher } from './devAiFetcher'
import {
  AiError,
  checkKey,
  connectUrl,
  draftPrompt,
  draftRecipe,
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

describe('recipe drafts (against the stand-in)', () => {
  const coffee = {
    kind: 'coffee' as const,
    name: 'La Esperanza Lot 12',
    roaster: 'Bright Side Roasters',
    origin: 'Huila, Colombia',
    process: 'Washed',
    varietal: null,
  }

  it('asks for a web search and tidies the numbers to fit the machine', async () => {
    let sent: { plugins?: unknown; model?: string } = {}
    const spy: typeof fetch = (input, init) => {
      sent = JSON.parse(String(init?.body)) as typeof sent
      return devAiFetcher(input, init)
    }
    const draft = await draftRecipe(spy, 'dev-openrouter-key', coffee)

    expect(sent.plugins).toEqual([{ id: 'web', max_results: 5 }])
    expect(draft.recipe).toMatchObject({
      machine: 'studio',
      cupType: 'omni',
      doseG: 16,
      ratio: 15.5,
      grindSize: 62,
      rpm: 100,
    })
    // 16 g x 15.5 = 248 ml, shared out in the suggested proportions.
    expect(draft.recipe.pours.map((pour) => pour.volumeMl)).toEqual([
      50, 99, 99,
    ])
    // 97 C is above the range, which is the machine's boiling setting.
    expect(draft.recipe.pours.map((pour) => pour.temperatureC)).toEqual([
      94, 94, 99,
    ])
    expect(draft.foundGuidance).toBe(true)
    expect(draft.notes).toContain('35 second bloom')
  })

  it('lists the pages the search returned, once each, and only web links', async () => {
    const draft = await draftRecipe(devAiFetcher, 'dev-openrouter-key', coffee)
    expect(draft.sources).toEqual([
      {
        title: 'La Esperanza brew guide',
        url: 'https://brightside.example/coffees/la-esperanza',
      },
    ])
  })

  it('falls back to the pages the model names when the search reports none', async () => {
    const plain = (async () =>
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                doseG: 15,
                ratio: 16,
                pours: [{ volumeMl: 240, temperatureC: 92 }],
                notes: 42,
                sources: [
                  { title: '', url: 'https://roaster.example/guide' },
                  { title: 'Nope', url: 'ftp://roaster.example' },
                ],
              }),
            },
          },
        ],
      })) as unknown as typeof fetch
    const draft = await draftRecipe(plain, 'k', coffee)
    expect(draft.sources).toEqual([
      { title: 'roaster.example', url: 'https://roaster.example/guide' },
    ])
    expect(draft.notes).toBe('')
    expect(draft.foundGuidance).toBe(false)
  })

  it('drafts tea as steeps with the grinder off', async () => {
    const draft = await draftRecipe(devAiFetcher, 'dev-openrouter-key', {
      ...coffee,
      kind: 'tea',
    })
    expect(draft.recipe).toMatchObject({ cupType: 'tea', grindSize: null })
    expect(draft.recipe.pours).toHaveLength(2)
  })

  it('fails when the model returns no recipe', async () => {
    await expect(
      draftRecipe(devAiFetcher, 'dev-openrouter-key', {
        ...coffee,
        name: 'Unsearchable',
      }),
    ).rejects.toThrow('did not return a recipe')
  })

  it('tells the model what is known and what the machine can do', () => {
    const prompt = draftPrompt(coffee)
    expect(prompt).toContain('- Name: La Esperanza Lot 12')
    expect(prompt).toContain('- Roaster: Bright Side Roasters')
    expect(prompt).not.toContain('Variety')
    expect(prompt).toContain('Grinder setting 1-80, lower is finer')
    expect(draftPrompt({ ...coffee, kind: 'tea' })).toContain(
      'The grinder is not used for tea.',
    )
  })
})
