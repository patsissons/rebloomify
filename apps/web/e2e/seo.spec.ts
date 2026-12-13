import { expect, test } from '@playwright/test'

// What search engines and link previews are sent: pages with their own
// title, summary and content, before any script runs. Checked by asking
// for the page directly, as a crawler does.

const unique = () =>
  `${Date.now() % 1e10}${Math.floor(Math.random() * 900) + 100}`

const RECIPE = {
  machine: 'studio',
  cupType: 'omni',
  doseG: 15,
  ratio: 16,
  grindSize: 55,
  rpm: 100,
  bypass: null,
  pours: [
    {
      volumeMl: 240,
      temperatureC: 92,
      flowRateMlPerS: 3,
      pattern: 'circular',
      pauseS: 0,
      agitateBefore: false,
      agitateAfter: false,
    },
  ],
}

const content = (html: string, selector: RegExp) => selector.exec(html)?.[1]

test('a recipe, its coffee and its author are sent as readable pages', async ({
  page,
  request,
}) => {
  const number = unique()
  await request.post(`/api/dev/login?as=seo${number}`)
  const created = await request.post('/api/iterations', {
    data: {
      name: `Crawl <me> & "quote" ${number}`,
      message: 'Sweet and <b>bright</b>.',
      recipe: RECIPE,
      coffee: {
        name: `Seo Estate ${number}`,
        roaster: 'Crawl Roasters',
        roasterRegion: null,
        origin: 'Kenya',
      },
    },
  })
  const { iterationId, brewableId } = await created.json()
  const { iteration } = await (
    await request.get(`/api/iterations/${iterationId}`)
  ).json()
  const ownerId = iteration.ownerId as string
  const coffeeName = `Crawl Roasters · Seo Estate ${number}`

  // The short address by code is the same page, and points at the full one.
  const short = await request.get(
    `/r/${(iteration.code as string).toLowerCase()}`,
  )
  expect(short.status()).toBe(200)
  expect(await short.text()).toContain(
    `<link rel="canonical" href="https://rebloomify.com/recipes/${iterationId}"`,
  )
  expect((await request.get('/r/ZZZZZZZZ')).status()).toBe(404)

  const response = await request.get(`/recipes/${iterationId}`)
  expect(response.status()).toBe(200)
  const html = await response.text()
  // The title and summary are the recipe's own, with its text escaped.
  expect(content(html, /<title>([^<]*)<\/title>/)).toBe(
    `Crawl &lt;me&gt; &amp; "quote" ${number} for ${coffeeName} — xBloom recipe | ReBloomify`,
  )
  // (Inside a quoted attribute only the quote itself needs escaping.)
  expect(html).toContain(
    '<meta name="description" content="Sweet and <b>bright</b>." />',
  )
  expect(html).toContain(
    `<link rel="canonical" href="https://rebloomify.com/recipes/${iterationId}" />`,
  )
  expect(html).toContain('<meta property="og:type" content="article" />')
  expect(html).toContain('<p>Sweet and &lt;b&gt;bright&lt;/b&gt;.</p>')
  expect(html).not.toContain('<p>Sweet and <b>')
  // The content is in the page: the recipe, its coffee and its author.
  expect(html).toContain(
    `<h1>Crawl &lt;me&gt; &amp; &quot;quote&quot; ${number} for ${coffeeName}</h1>`,
  )
  expect(html).toContain('<dt>Dose</dt><dd>15 g</dd>')
  expect(html).toContain('Bloom: 240 ml at 92 °C')
  expect(html).toContain(`href="/reblooms/${brewableId}"`)
  expect(html).toContain(`href="/users/${ownerId}"`)
  // And described for search engines as a recipe.
  const data = JSON.parse(
    content(html, /<script type="application\/ld\+json">(.*?)<\/script>/s)!,
  )
  expect(data['@type']).toBe('Recipe')
  expect(data.name).toBe(`Crawl <me> & "quote" ${number} for ${coffeeName}`)
  expect(data.recipeInstructions).toHaveLength(1)
  // A query string does not make it another page as far as search goes.
  const withQuery = await request.get(`/recipes/${iterationId}?x=1`)
  expect(await withQuery.text()).toContain(
    `<link rel="canonical" href="https://rebloomify.com/recipes/${iterationId}" />`,
  )

  // A recipe based on it is listed on its page, and says what it is
  // based on.
  const based = await (
    await request.post('/api/iterations', {
      data: { baseId: iterationId, name: `Based ${number}`, recipe: RECIPE },
    })
  ).json()
  expect(await (await request.get(`/recipes/${iterationId}`)).text()).toContain(
    `<h2>Recipes based on this one</h2><ul><li><a href="/recipes/${based.iterationId}">`,
  )
  expect(
    await (await request.get(`/recipes/${based.iterationId}`)).text(),
  ).toContain(`Based on <a href="/recipes/${iterationId}">`)

  // The coffee's page lists the recipe; the author's page does too.
  const coffee = await (await request.get(`/reblooms/${brewableId}`)).text()
  expect(content(coffee, /<title>([^<]*)<\/title>/)).toBe(
    `${coffeeName} — xBloom recipes | ReBloomify`,
  )
  expect(coffee).toContain(`href="/recipes/${iterationId}"`)
  expect(coffee).toContain('Kenya')
  const profile = await (await request.get(`/users/${ownerId}`)).text()
  expect(content(profile, /<title>([^<]*)<\/title>/)).toBe(
    `Test seo${number} — xBloom recipes and brews | ReBloomify`,
  )
  expect(profile).toContain(`href="/recipes/${iterationId}"`)

  // The site map lists all three, and robots.txt points at it.
  const map = await request.get('/sitemap.xml')
  expect(map.headers()['content-type']).toContain('application/xml')
  const xml = await map.text()
  for (const path of [
    `/recipes/${iterationId}`,
    `/reblooms/${brewableId}`,
    `/users/${ownerId}`,
  ]) {
    expect(xml).toContain(`<loc>https://rebloomify.com${path}</loc>`)
  }
  const robots = await (await request.get('/robots.txt')).text()
  expect(robots).toContain('Sitemap: https://rebloomify.com/sitemap.xml')
  expect(robots).toContain('Disallow: /api/')

  // In a browser the app takes over, and shows the same recipe.
  await page.goto(`/recipes/${iterationId}`)
  await expect(
    page.getByRole('heading', { name: `Crawl <me> & "quote" ${number}` }),
  ).toBeVisible()
  await expect(page.getByRole('region', { name: 'Recipe' })).toBeVisible()
  await expect(page.locator('#root > main')).toHaveCount(0)
})

test('missing pages answer "not found"; personal pages are kept out of search', async ({
  request,
}) => {
  for (const path of ['/recipes/nope', '/reblooms/nope', '/users/nope']) {
    const response = await request.get(path)
    expect(response.status(), path).toBe(404)
    const html = await response.text()
    expect(html).toContain('<meta name="robots" content="noindex" />')
    // Still the app, so a person sees its own "not found" message.
    expect(html).toContain('<div id="root">')
  }
  for (const path of ['/me', '/settings', '/new', '/compare', '/remix/link']) {
    const response = await request.get(path)
    expect(response.status(), path).toBe(200)
    expect(await response.text()).toContain(
      '<meta name="robots" content="noindex" />',
    )
  }
  // The home page is left as it is.
  const home = await (await request.get('/')).text()
  expect(home).not.toContain('name="robots"')
  expect(home).toContain('<title>ReBloomify — recipes for xBloom')
})
