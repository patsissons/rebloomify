import { expect, test } from '@playwright/test'

// Fixture entries (e2e/fixtures/hub-items.json) all mention "Test Roasters"
// or "Kenya AA"; searches are scoped to them so a locally synced catalogue
// does not affect the assertions.

test('API health endpoint responds', async ({ request }) => {
  const response = await request.get('/api/health')

  expect(response.ok()).toBe(true)
  expect(await response.json()).toEqual({ ok: true, service: 'rebloomify' })
})

test('catalogue API searches, filters and never returns brew parameters', async ({
  request,
}) => {
  const response = await request.get('/api/catalog?q=testbed+roasters')
  const page = await response.json()

  expect(page.total).toBe(3)
  expect(Object.keys(page.items[0])).not.toEqual(
    expect.arrayContaining(['dose', 'grinderSize', 'rpm', 'grandWater']),
  )
  // Default order for a search is relevance, ties broken by likes.
  expect(page.items[0].title).toBe('Test Roasters Guji Natural')

  const washed = await (
    await request.get('/api/catalog?q=testbed+roasters&tags=washed')
  ).json()
  expect(washed.items.map((item: { title: string }) => item.title)).toEqual([
    'Test Roasters Huila Washed',
  ])

  expect((await request.get('/api/catalog?machine=nope')).status()).toBe(400)
})

test('search and filter the catalogue, then open a recipe at its source', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'ReBloomify' })).toBeVisible()

  await page
    .getByRole('searchbox', { name: 'Search recipes' })
    .fill('testbed roasters')
  await expect(page.getByRole('status')).toHaveText('3 recipes')
  await expect(page.getByTestId('recipe-card')).toHaveCount(3)

  await page.getByLabel('Machine').selectOption('original')
  await expect(page.getByRole('status')).toHaveText('1 recipe')
  const card = page.getByTestId('recipe-card')
  await expect(card).toContainText('Test Roasters Huila Washed')
  await expect(
    card.getByRole('button', { name: 'Filter by origin:Colombia' }),
  ).toBeVisible()
  await expect(
    card.getByRole('link', { name: 'Open on xBloom' }),
  ).toHaveAttribute('href', 'https://share-h5.xbloom.com/?id=TESTBBBB%3D%3D')
  await expect(
    card.getByRole('link', { name: 'via xBloom Recipe Hub' }),
  ).toHaveAttribute('href', 'https://collective.xbloom.com/recipe/900002')

  // Filters live in the URL, so a reload keeps them.
  await expect(page).toHaveURL(/q=testbed\+roasters&machine=original/)
  await page.reload()
  await expect(page.getByRole('status')).toHaveText('1 recipe')

  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(
    page.getByRole('searchbox', { name: 'Search recipes' }),
  ).toHaveValue('')
  await expect(page).toHaveURL(/\/$/)
})

test('shows a helpful message when nothing matches', async ({ page }) => {
  await page.goto('/?q=zzzznotacoffee')

  await expect(page.getByRole('status')).toHaveText('0 recipes')
  await expect(page.getByText('No recipes match.')).toBeVisible()
})

test('page has link-preview metadata and its image is served', async ({
  page,
  request,
}) => {
  await page.goto('/')

  const meta = (property: string) =>
    page.locator(`meta[property="${property}"]`).getAttribute('content')
  expect(await meta('og:title')).toBe('ReBloomify')
  expect(await meta('og:description')).toContain('xBloom recipes')
  expect(await meta('og:image')).toBe('https://rebloomify.com/og.png')

  const image = await request.get('/og.png')
  expect(image.ok()).toBe(true)
  expect(image.headers()['content-type']).toBe('image/png')
  expect((await request.get('/favicon.svg')).ok()).toBe(true)
})

test('community filter narrows to user-submitted recipes', async ({ page }) => {
  // Among xBloom's hub recipes this search finds one, from the community.
  await page.goto('/?q=dial-in+kenya&author=community')
  await expect(page.getByRole('status')).toHaveText('1 recipe')
  await expect(page.getByTestId('recipe-card')).toContainText('by Sam')
  // An xBloom author has no account here, so the name is not a link.
  await expect(page.getByTestId('card-author')).toHaveCount(0)

  await page.getByLabel('Published by').selectOption('official')
  await expect(page.getByRole('status')).toHaveText('0 recipes')

  // Coffees made on ReBloomify are a third kind of publisher: Sam's hub
  // recipe is not among them.
  await page.getByLabel('Published by').selectOption('rebloom')
  await expect(page).toHaveURL(/author=rebloom/)
  await expect(page.getByText('by Sam')).toHaveCount(0)

  await page.getByLabel('Published by').selectOption('community')
  await expect(page.getByRole('status')).toHaveText('1 recipe')
  await expect(page).toHaveURL(/author=community/)
})

test.describe('theme', () => {
  test.use({ colorScheme: 'dark' })

  test('follows the system, and a manual choice survives a reload', async ({
    page,
  }) => {
    await page.goto('/')
    const html = page.locator('html')
    await expect(html).toHaveClass(/dark/)

    await page.getByRole('button', { name: 'Menu' }).click()
    await page.getByRole('menuitem', { name: 'Switch to light theme' }).click()
    await expect(html).not.toHaveClass(/dark/)

    await page.reload()
    await expect(html).not.toHaveClass(/dark/)
    await page.getByRole('button', { name: 'Menu' }).click()
    await expect(
      page.getByRole('menuitem', { name: 'Switch to dark theme' }),
    ).toBeVisible()
  })
})

test('include and exclude tags, from a card and by searching', async ({
  page,
}) => {
  await page.goto('/?q=testbed+roasters')
  await expect(page.getByRole('status')).toHaveText('3 recipes')

  // Include from a card: only the two natural-process fixtures remain.
  await page
    .getByTestId('recipe-card')
    .filter({ hasText: 'Guji Natural' })
    .getByRole('button', { name: 'Filter by Natural' })
    .click()
  await expect(page.getByRole('status')).toHaveText('2 recipes')
  await expect(page).toHaveURL(/tags=Natural/)

  // Search tags by typing (any case, partial), add the match, then click
  // it to exclude: drops the Ethiopian recipe.
  await page.getByLabel('Tags', { exact: true }).fill('ethio')
  await page.getByRole('button', { name: 'Add Ethiopia filter' }).click()
  await expect(page.getByRole('status')).toHaveText('1 recipe')
  await page
    .getByRole('button', { name: 'Including Ethiopia. Switch to exclude.' })
    .click()
  await expect(page.getByRole('status')).toHaveText('1 recipe')
  await expect(page.getByTestId('recipe-card')).toContainText(
    'House Espresso Blend',
  )

  // Flip the include to an exclude: neither natural nor Ethiopian.
  await page
    .getByRole('button', { name: 'Including Natural. Switch to exclude.' })
    .click()
  await expect(page.getByRole('status')).toHaveText('1 recipe')
  await expect(page.getByTestId('recipe-card')).toContainText('Huila Washed')

  // Filters survive a reload, and removing them restores the full search.
  await page.reload()
  await expect(page.getByTestId('tag-exclude')).toHaveCount(2)
  await page.getByRole('button', { name: 'Remove Natural filter' }).click()
  await page.getByRole('button', { name: 'Remove Ethiopia filter' }).click()
  await expect(page.getByRole('status')).toHaveText('3 recipes')
})

test('tag search endpoint matches partial text and treats wildcards literally', async ({
  request,
}) => {
  const search = async (q: string) =>
    (
      (await (
        await request.get(`/api/catalog/tags?q=${encodeURIComponent(q)}`)
      ).json()) as { tags: { value: string; count: number }[] }
    ).tags

  const natural = await search('natur')
  expect(natural[0]?.value).toBe('Natural')
  expect(natural[0]?.count).toBeGreaterThanOrEqual(2)

  expect((await search('APPLE')).map((tag) => tag.value)).toContain('Red Apple')
  expect(await search('%')).toEqual([])
  expect(await search('')).toEqual([])
})

test('roast and growing region filter as tags; badges set the dropdowns', async ({
  page,
  request,
}) => {
  // API: namespaced tags, several at once, include and exclude.
  const titles = async (query: string) =>
    (
      (
        await (
          await request.get(`/api/catalog?q=testbed+roasters&${query}`)
        ).json()
      ).items as { title: string }[]
    )
      .map((item) => item.title)
      .sort()
  expect(await titles('tags=roast:light')).toEqual([
    'Test Roasters Guji Natural',
  ])
  expect(await titles('notTags=roast:light,roast:dark')).toEqual([
    'Test Roasters Huila Washed',
  ])
  expect(await titles('tags=origin:brazil')).toEqual([
    'House Espresso Blend as filter',
  ])
  expect(await titles('tags=roast:nonsense')).toEqual([])

  // UI: roast and region chips add namespaced tags.
  await page.goto('/?q=testbed+roasters')
  const guji = page
    .getByTestId('recipe-card')
    .filter({ hasText: 'Guji Natural' })
  await guji.getByRole('button', { name: 'Filter by roast:light' }).click()
  await expect(page.getByRole('status')).toHaveText('1 recipe')
  await expect(page.getByTestId('tag-include')).toHaveText('roast:light')
  await page
    .getByRole('button', { name: 'Including roast:light. Switch to exclude.' })
    .click()
  await expect(page.getByRole('status')).toHaveText('2 recipes')

  // Tag search finds the namespaced tags too.
  await page.getByLabel('Tags', { exact: true }).fill('origin:col')
  await page.getByRole('button', { name: 'Add origin:Colombia filter' }).click()
  await expect(page.getByRole('status')).toHaveText('1 recipe')

  // Badges set their dropdowns.
  const huila = page.getByTestId('recipe-card').filter({ hasText: 'Huila' })
  await huila
    .getByRole('button', { name: 'Show only Original recipes' })
    .click()
  await huila.getByRole('button', { name: 'Show only xPod recipes' }).click()
  await huila
    .getByRole('button', { name: 'Show only official xBloom recipes' })
    .click()
  await expect(page.getByLabel('Machine')).toHaveValue('original')
  await expect(page.getByLabel('Brewer')).toHaveValue('xpod')
  await expect(page.getByLabel('Published by')).toHaveValue('official')
  await expect(page.getByRole('combobox', { name: 'Roast' })).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: 'Process' })).toHaveCount(0)
})

test('everything clickable shows a pointer cursor', async ({ page }) => {
  await page.goto('/?q=testbed+roasters&tags=Natural')
  const card = page.getByTestId('recipe-card').first()
  await expect(card).toBeVisible()

  for (const target of [
    page.getByRole('button', { name: 'Sign in' }),
    page.getByRole('button', { name: 'Menu' }),
    page.getByLabel('Machine'),
    page.getByRole('button', { name: 'Clear filters' }),
    page.getByRole('button', { name: 'Including Natural. Switch to exclude.' }),
    page.getByRole('button', { name: 'Remove Natural filter' }),
    card.getByRole('link', { name: 'Remix', exact: true }),
    card.getByRole('link', { name: /^View / }),
    card.getByRole('button', { name: 'Add to favourites' }),
    card.getByRole('button', { name: /^Show only .* recipes$/ }).first(),
    card.getByRole('button', { name: /^Filter by / }).first(),
    card.getByRole('link', { name: 'Open on xBloom' }),
    page.getByRole('link', { name: 'ReBloomify' }),
  ]) {
    await expect(target).toHaveCSS('cursor', 'pointer')
  }
})
