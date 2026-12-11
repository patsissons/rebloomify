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
