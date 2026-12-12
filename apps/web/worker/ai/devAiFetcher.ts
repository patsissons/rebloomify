/**
 * Development and e2e only: a stand-in for OpenRouter, so tests never call
 * it or spend credits. Compiled out of production builds.
 */
const DEV_KEY = 'dev-openrouter-key'

export const devAiFetcher: typeof fetch = async (input, init) => {
  const path = new URL(String(input)).pathname
  if (path === '/api/v1/auth/keys') {
    const body = JSON.parse(String(init?.body ?? '{}')) as { code?: string }
    return body.code === 'dev-code'
      ? Response.json({ key: DEV_KEY })
      : Response.json({ error: 'invalid code' }, { status: 400 })
  }
  if (path === '/api/v1/key') {
    const key = new Headers(init?.headers).get('Authorization')
    if (key === `Bearer ${DEV_KEY}`) return Response.json({ data: {} })
    return key === 'Bearer outage-key'
      ? Response.json({ error: 'down' }, { status: 503 })
      : Response.json({ error: 'unauthorized' }, { status: 401 })
  }
  if (path === '/api/v1/chat/completions') {
    const headers = new Headers(init?.headers)
    if (headers.get('Authorization') !== `Bearer ${DEV_KEY}`) {
      return Response.json({ error: 'unauthorized' }, { status: 401 })
    }
    const request = JSON.parse(String(init?.body ?? '{}')) as {
      plugins?: { id: string }[]
      messages: { content: unknown }[]
    }
    if (request.plugins?.some((plugin) => plugin.id === 'web')) {
      // A recipe draft: numbers a little outside the machine's ranges, as
      // real models produce, with the pages the search returned.
      const prompt = String(request.messages[0]?.content ?? '')
      if (prompt.includes('Unsearchable')) {
        return Response.json({
          choices: [{ message: { content: 'I could not find anything.' } }],
        })
      }
      const tea = prompt.includes('tea brewer')
      const content =
        '```json\n' +
        JSON.stringify({
          doseG: tea ? 5 : 16.2,
          ratio: tea ? 36 : 15.5,
          grindSize: tea ? null : 62,
          rpm: tea ? null : 95,
          pours: tea
            ? [
                { volumeMl: 90, temperatureC: 85, pauseS: 120 },
                { volumeMl: 90, temperatureC: 85, pauseS: 90 },
              ]
            : [
                {
                  volumeMl: 50,
                  temperatureC: 94,
                  pauseS: 35,
                  pattern: 'spiral',
                },
                { volumeMl: 100, temperatureC: 94, pauseS: 15 },
                { volumeMl: 100, temperatureC: 97, pauseS: 0 },
              ],
          foundGuidance: true,
          notes:
            'The roaster suggests 16 g to 250 ml at 94 C with a 35 second bloom.',
          sources: [
            { title: 'Made up by the model', url: 'https://ignored.test/' },
          ],
        }) +
        '\n```'
      return Response.json({
        choices: [
          {
            message: {
              content,
              annotations: [
                {
                  type: 'url_citation',
                  url_citation: {
                    url: 'https://brightside.example/coffees/la-esperanza',
                    title: 'La Esperanza brew guide',
                    content: 'We recommend…',
                  },
                },
                {
                  type: 'url_citation',
                  url_citation: {
                    url: 'https://brightside.example/coffees/la-esperanza',
                    title: 'Same page again',
                  },
                },
                {
                  type: 'url_citation',
                  url_citation: { url: 'javascript:alert(1)', title: 'Bad' },
                },
              ],
            },
          },
        ],
      })
    }
    // A fenced reply with a missing field, as real models often produce.
    const content =
      'Here is what the bag shows:\n```json\n' +
      JSON.stringify({
        name: 'La Esperanza Lot 12',
        roaster: 'Bright Side Roasters',
        roasterRegion: 'Leeds, United Kingdom',
        origin: 'Huila, Colombia',
        process: 'Washed',
        varietal: null,
      }) +
      '\n```'
    return Response.json({ choices: [{ message: { content } }] })
  }
  return Response.json({ error: 'not found' }, { status: 404 })
}
