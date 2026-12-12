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
  const created = await request.post('/api/branches', {
    data: {
      title: `Crawl <me> & "quote" ${number}`,
      description: 'Sweet and <b>bright</b>.',
      recipe: RECIPE,
      coffee: {
        name: `Seo Estate ${number}`,
        roaster: 'Crawl Roasters',
        roasterRegion: null,
        origin: 'Kenya',
      },
    },
  })
  const { branchId } = await created.json()
  const branch = await (await request.get(`/api/branches/${branchId}`)).json()

  const response = await request.get(`/branches/${branchId}`)
  expect(response.status()).toBe(200)
  const html = await response.text()
  // The title and summary are the recipe's own, with its text escaped.
  expect(content(html, /<title>([^<]*)<\/title>/)).toBe(
    `Crawl &lt;me&gt; &amp; "quote" ${number} — xBloom recipe | ReBloomify`,
  )
  // (Inside a quoted attribute only the quote itself needs escaping.)
  expect(html).toContain(
    '<meta name="description" content="Sweet and <b>bright</b>." />',
  )
  expect(html).toContain(
    `<link rel="canonical" href="https://rebloomify.com/branches/${branchId}" />`,
  )
  expect(html).toContain('<meta property="og:type" content="article" />')
  expect(html).toContain('<p>Sweet and &lt;b&gt;bright&lt;/b&gt;.</p>')
  expect(html).not.toContain('<p>Sweet and <b>')
  // The content is in the page: the recipe, its coffee and its author.
  expect(html).toContain(
    `<h1>Crawl &lt;me&gt; &amp; &quot;quote&quot; ${number}</h1>`,
  )
  expect(html).toContain('<dt>Dose</dt><dd>15 g</dd>')
  expect(html).toContain('Bloom: 240 ml at 92 °C')
  expect(html).toContain(`href="/reblooms/${branch.brewableId}"`)
  expect(html).toContain(`href="/users/${branch.ownerId}"`)
  // And described for search engines as a recipe.
  const data = JSON.parse(
    content(html, /<script type="application\/ld\+json">(.*?)<\/script>/s)!,
  )
  expect(data['@type']).toBe('Recipe')
  expect(data.name).toBe(`Crawl <me> & "quote" ${number}`)
  expect(data.recipeInstructions).toHaveLength(1)
  // A particular iteration is the same page as far as search goes.
  const withQuery = await request.get(`/branches/${branchId}?iteration=x`)
  expect(await withQuery.text()).toContain(
    `<link rel="canonical" href="https://rebloomify.com/branches/${branchId}" />`,
  )

  // The coffee's page lists the recipe; the author's page does too.
  const coffee = await (
    await request.get(`/reblooms/${branch.brewableId}`)
  ).text()
  expect(content(coffee, /<title>([^<]*)<\/title>/)).toBe(
    `Crawl Roasters · Seo Estate ${number} — xBloom recipes | ReBloomify`,
  )
  expect(coffee).toContain(`href="/branches/${branchId}"`)
  expect(coffee).toContain('Kenya')
  const profile = await (await request.get(`/users/${branch.ownerId}`)).text()
  expect(content(profile, /<title>([^<]*)<\/title>/)).toBe(
    `Test seo${number} — xBloom recipes and brews | ReBloomify`,
  )
  expect(profile).toContain(`href="/branches/${branchId}"`)
  expect(await (await request.get('/reblooms')).text()).toContain(
    '<h1>ReBlooms</h1>',
  )

  // The site map lists all three, and robots.txt points at it.
  const map = await request.get('/sitemap.xml')
  expect(map.headers()['content-type']).toContain('application/xml')
  const xml = await map.text()
  for (const path of [
    `/branches/${branchId}`,
    `/reblooms/${branch.brewableId}`,
    `/users/${branch.ownerId}`,
  ]) {
    expect(xml).toContain(`<loc>https://rebloomify.com${path}</loc>`)
  }
  const robots = await (await request.get('/robots.txt')).text()
  expect(robots).toContain('Sitemap: https://rebloomify.com/sitemap.xml')
  expect(robots).toContain('Disallow: /api/')

  // In a browser the app takes over, and shows the same recipe.
  await page.goto(`/branches/${branchId}`)
  await expect(
    page.getByRole('heading', { name: `Crawl <me> & "quote" ${number}` }),
  ).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'Recipe branch' }),
  ).toBeVisible()
  await expect(page.locator('#root > main')).toHaveCount(0)
})

test('missing pages answer "not found"; personal pages are kept out of search', async ({
  request,
}) => {
  for (const path of ['/branches/nope', '/reblooms/nope', '/users/nope']) {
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
