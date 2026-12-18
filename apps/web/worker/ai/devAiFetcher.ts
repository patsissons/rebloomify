/**
 * Development and e2e only: a stand-in for OpenRouter, so tests never call
 * it or spend credits. Compiled out of production builds.
 */
const DEV_KEY = 'dev-openrouter-key'

/** The photo on the roaster's page: a small green square. */
const PAGE_PHOTO_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGPQWBCFFTEMLQkAR+xIgWLXeVkAAAAASUVORK5CYII='

/** A roaster's product page, as a shop would serve it. */
const ROASTER_PAGE = `<!doctype html><html><head>
<title>La Esperanza Lot 12 &ndash; Bright Side Roasters</title>
<meta name="description" content="A washed Colombian with red apple &amp; caramel.">
<meta property="og:image" content="http://roaster.test/cdn/la-esperanza.png?width=1200&amp;v=2">
<style>.menu { color: red }</style><script>window.shop = { ignore: 'me' }</script>
</head><body><nav>Shop Subscriptions Wholesale Cart</nav>
<h1>La Esperanza Lot 12</h1>
<p>Medium roast. Brew guide: 16&nbsp;g of coffee to 250&nbsp;ml of water at 94&deg;C.</p>
</body></html>`

/** A draft prompt without what the person wrote in the notes box. */
const withoutNotes = (prompt: string) =>
  prompt.replace(/<<<NOTES[\s\S]*?NOTES>>>/g, '')

/** Added to a draft's notes, so tests can tell what the prompt held. */
const said = (prompt: string) =>
  (prompt.includes('<<<NOTES') ? ' Notes were read.' : '') +
  (prompt.includes('This is the recipe to adjust')
    ? ' The recipe given was adjusted.'
    : '')

export const devAiFetcher: typeof fetch = async (input, init) => {
  const { hostname, pathname: path } = new URL(String(input))
  if (hostname !== 'openrouter.ai') {
    // A roaster's page, or the photo on it. Nothing real is fetched.
    if (hostname === 'roaster.test' && path.endsWith('.png')) {
      return new Response(
        Uint8Array.from(atob(PAGE_PHOTO_PNG), (letter) => letter.charCodeAt(0)),
        { headers: { 'Content-Type': 'image/png' } },
      )
    }
    if (hostname === 'roaster.test' && path === '/no-photo') {
      return new Response('<html><body>Coffee, no pictures.</body></html>', {
        headers: { 'Content-Type': 'text/html' },
      })
    }
    return hostname === 'roaster.test' && path !== '/missing'
      ? new Response(ROASTER_PAGE, {
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      : new Response('Not found', { status: 404 })
  }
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
      // What the person wrote is not searched for the words that make
      // this stand-in fail, so tests can type anything there.
      const outside = withoutNotes(prompt)
      if (outside.includes('Overloaded')) {
        return Response.json(
          { error: { message: 'The model is overloaded' } },
          { status: 503 },
        )
      }
      if (outside.includes('Searchless')) {
        return Response.json(
          { error: { message: 'Web search is unavailable' } },
          { status: 400 },
        )
      }
      if (outside.includes('Unsearchable')) {
        return Response.json({
          choices: [{ message: { content: 'I could not find anything.' } }],
        })
      }
      const tea = outside.includes('tea brewer')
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
            'The roaster suggests 16 g to 250 ml at 94 C with a 35 second bloom.' +
            (prompt.includes('<<<PAGE') ? ' Read from the page given.' : '') +
            (prompt.includes('on this same machine')
              ? ' Similar recipes were compared.'
              : '') +
            (prompt.includes("xBloom's own recipes for similar")
              ? ' Official recipes were compared.'
              : '') +
            said(prompt),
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
    if (
      typeof request.messages[0]?.content === 'string' &&
      request.messages[0].content.includes('You are drafting')
    ) {
      // A draft made without a web search (the second try).
      const outside = withoutNotes(request.messages[0].content)
      if (outside.includes('Unsearchable')) {
        return Response.json({
          choices: [{ message: { content: 'I could not find anything.' } }],
        })
      }
      if (outside.includes('Overloaded')) {
        return Response.json(
          { error: { message: 'The model is overloaded' } },
          { status: 503 },
        )
      }
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                doseG: 15,
                ratio: 16,
                grindSize: 58,
                rpm: 100,
                pours: [
                  { volumeMl: 60, temperatureC: 93, pauseS: 30 },
                  { volumeMl: 180, temperatureC: 93, pauseS: 0 },
                ],
                foundGuidance: false,
                notes:
                  'Drafted from similar coffees.' +
                  said(request.messages[0].content),
                sources: [],
              }),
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
        roast: '3',
      }) +
      '\n```'
    return Response.json({ choices: [{ message: { content } }] })
  }
  return Response.json({ error: 'not found' }, { status: 404 })
}
