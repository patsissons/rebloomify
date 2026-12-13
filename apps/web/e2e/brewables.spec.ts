import { expect, test, type APIRequestContext } from '@playwright/test'

// Brew logging, pasted share links, shared coffees and public profiles.
// Recipe records come from the dev server's fixture fetcher (share ids
// starting with TEST); nothing here calls xBloom. The local database is
// not reset between runs, so each test makes data with a number of its own.

// Short enough to be a recipe id in a made-up share record.
const unique = () =>
  `${Date.now() % 1e10}${Math.floor(Math.random() * 900) + 100}`
const shareLink = (id: string) => `https://share-h5.xbloom.com/?id=${id}`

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

async function createRecipe(
  request: APIRequestContext,
  title: string,
  coffee: { name: string | null; roaster?: string | null },
) {
  const response = await request.post('/api/branches', {
    data: {
      title,
      recipe: RECIPE,
      coffee: {
        name: coffee.name,
        roaster: coffee.roaster ?? null,
        roasterRegion: null,
        origin: null,
      },
    },
  })
  expect(response.status()).toBe(201)
  const { branchId } = await response.json()
  const branch = await (await request.get(`/api/branches/${branchId}`)).json()
  return {
    branchId: branchId as string,
    brewableId: branch.brewableId as string | null,
    iterationId: branch.iterations[0].id as string,
  }
}

test('brews, share links and attaching coffees need an account', async ({
  request,
}) => {
  const brew = { data: { rating: 4, notes: '' } }
  expect((await request.post('/api/iterations/x/brews', brew)).status()).toBe(
    401,
  )
  expect((await request.post('/api/catalog/1/brews', brew)).status()).toBe(401)
  expect((await request.delete('/api/brews/x')).status()).toBe(401)
  expect((await request.get('/api/me/brews')).status()).toBe(401)
  expect(
    (
      await request.post('/api/share-link/preview', {
        data: { shareUrl: shareLink('TESTAAAA%3D%3D') },
      })
    ).status(),
  ).toBe(401)
  expect(
    (
      await request.put('/api/branches/x/brewable', {
        data: { brewableId: 'x' },
      })
    ).status(),
  ).toBe(401)
  // Anyone can read coffees and profiles.
  expect((await request.get('/api/reblooms')).status()).toBe(200)
  expect((await request.get('/api/users/nobody')).status()).toBe(404)
})

test('log a brew from the catalogue; it shows on the recipe, your page and your public profile', async ({
  page,
  browser,
}) => {
  const who = `brewer${unique()}`
  await page.request.post(`/api/dev/login?as=${who}`)
  const title = 'Test Roasters Guji Natural'
  await page.goto(`/?q=${encodeURIComponent(title)}`)
  const card = page.getByTestId('recipe-card').filter({ hasText: title })

  await card.getByRole('button', { name: 'Brew' }).click()
  const dialog = page.getByRole('dialog', { name: 'Log a brew' })
  await dialog.getByRole('radio', { name: '4 out of 5' }).click()
  await dialog.getByLabel('Tasting notes').fill(`Sweet and clean ${who}`)
  await dialog.getByRole('button', { name: 'Log brew' }).click()

  // The card says so and links to the recipe, which is now stored.
  await card.getByRole('link', { name: 'See it on the recipe' }).click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  const brew = page.getByTestId('brew').filter({ hasText: who })
  await expect(brew).toContainText(`Test ${who}`)
  await expect(brew).toContainText('Iteration 1')
  await expect(brew.getByRole('img', { name: '4 out of 5' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Iterations' })).toContainText(
    /\d+ brews?/,
  )

  // Log a second one from the recipe page, without a rating.
  await page.getByRole('button', { name: 'Log a brew' }).click()
  await page
    .getByRole('dialog', { name: 'Log a brew' })
    .getByRole('button', { name: 'Log brew' })
    .click()
  await expect(page.getByTestId('brew').filter({ hasText: who })).toHaveCount(2)

  // Both are on the brewer's own page.
  await page.goto('/me')
  const mine = page.getByRole('region', { name: 'My brews' })
  await expect(mine.getByTestId('brew')).toHaveCount(2)
  await expect(mine).toContainText(`${title}: iteration 1`)

  // The public profile shows them to someone who is not signed in.
  const { user } = await (await page.request.get('/api/auth/me')).json()
  const visitor = await browser.newPage()
  await visitor.goto(`/users/${user.id}`)
  await expect(
    visitor.getByRole('heading', { name: `Test ${who}` }),
  ).toBeVisible()
  await expect(visitor.getByTestId('brew')).toHaveCount(2)
  await expect(visitor.getByText(`Sweet and clean ${who}`)).toBeVisible()
  // Nothing private is in the profile, and visitors cannot remove brews.
  const profile = await (
    await visitor.request.get(`/api/users/${user.id}`)
  ).text()
  expect(profile).not.toContain('@example.com')
  await expect(
    visitor.getByRole('button', { name: 'Remove this brew' }),
  ).toHaveCount(0)
  await visitor.close()

  // The brewer can remove one.
  await mine.getByRole('button', { name: 'Remove this brew' }).first().click()
  await expect(mine.getByTestId('brew')).toHaveCount(1)

  // Ratings outside 1 to 5 are refused.
  const bad = await page.request.post(`/api/catalog/999999/brews`, {
    data: { rating: 9 },
  })
  expect(bad.status()).toBe(400)
})

test('someone else cannot remove your brew', async ({ page, browser }) => {
  await page.request.post(`/api/dev/login?as=owner${unique()}`)
  const { iterationId } = await createRecipe(page.request, 'Brew guard', {
    name: null,
  })
  const logged = await page.request.post(
    `/api/iterations/${iterationId}/brews`,
    { data: { rating: 5, notes: 'mine' } },
  )
  expect(logged.status()).toBe(201)
  const { brewId } = await logged.json()

  const other = await browser.newContext()
  await other.request.post(`/api/dev/login?as=other${unique()}`)
  expect((await other.request.delete(`/api/brews/${brewId}`)).status()).toBe(
    404,
  )
  await other.close()
  expect((await page.request.delete(`/api/brews/${brewId}`)).status()).toBe(200)
})

test('start from a pasted xBloom share link: keep it as it is, or remix it', async ({
  page,
}) => {
  await page.request.post('/api/dev/login')
  const number = unique()
  const link = shareLink(`TESTDYN${number}`)

  // Something that is not a share link is explained, not fetched.
  await page.goto('/new')
  await page
    .getByRole('textbox', { name: 'xBloom share link' })
    .fill('https://example.com/recipe')
  await page.getByRole('button', { name: 'Open recipe' }).click()
  await expect(page.getByRole('alert')).toContainText(
    'That is not an xBloom share link',
  )

  await page.goto('/new')
  await page.getByRole('textbox', { name: 'xBloom share link' }).fill(link)
  await page.getByRole('button', { name: 'Open recipe' }).click()
  await expect(
    page.getByRole('heading', { name: `Remix: Dynamic recipe ${number}` }),
  ).toBeVisible()
  await expect(page.getByText('Link Author’s recipe')).toBeVisible()
  await expect(page.getByLabel('Dose (g)')).toHaveValue('15')

  // Looking stored nothing; keeping it stores the recipe as published.
  await page.getByRole('button', { name: 'Keep it as it is' }).click()
  await expect(
    page.getByRole('heading', {
      name: `Dynamic recipe ${number}`,
      exact: true,
    }),
  ).toBeVisible()
  await expect(page.getByText('As published on xBloom').first()).toBeVisible()
  await expect(page.getByTestId('iteration-author')).toContainText(
    'Link Author',
  )
  const upstreamUrl = page.url()

  // Pasting the same link again finds the stored copy and remixes that.
  await page.goto('/new')
  await page.getByRole('textbox', { name: 'xBloom share link' }).fill(link)
  await page.getByRole('button', { name: 'Open recipe' }).click()
  await expect(
    page.getByRole('link', { name: `Dynamic recipe ${number}`, exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Keep it as it is' }),
  ).toHaveCount(0)
  await page.getByLabel('Grind', { exact: true }).fill('50')
  await page.getByLabel('Name for your version').fill(`Linked ${number}`)
  await page.getByRole('button', { name: 'Save iteration' }).click()
  await expect(
    page.getByRole('heading', { name: `Linked ${number}` }),
  ).toBeVisible()
  await page
    .getByRole('link', { name: `Dynamic recipe ${number}`, exact: true })
    .click()
  await expect(page).toHaveURL(upstreamUrl)

  // Keeping the same link twice gives the same recipe, not a copy.
  const again = await page.request.post('/api/share-link/import', {
    data: { shareUrl: link },
  })
  expect(upstreamUrl).toContain((await again.json()).branchId)
})

test('saving a remix of an unstored share link stores the original as its origin', async ({
  page,
}) => {
  await page.request.post('/api/dev/login')
  const number = unique()
  await page.goto(
    `/remix/link?url=${encodeURIComponent(shareLink(`TESTDYN${number}`))}`,
  )
  await page.getByLabel('Grind', { exact: true }).fill('48')
  await page.getByRole('button', { name: 'Save iteration' }).click()
  await expect(
    page.getByRole('heading', { name: `Dynamic recipe ${number} (remix)` }),
  ).toBeVisible()
  await expect(
    page.getByText(`Forked from Dynamic recipe ${number}`),
  ).toBeVisible()
  // The remix is kept with the original's coffee.
  await page.getByTestId('coffee-link').click()
  await expect(
    page.getByRole('heading', { name: `Dynamic coffee ${number}` }),
  ).toBeVisible()
  await expect(page.getByTestId('brewable-stats')).toContainText('2 recipes')
})

test('recipes for the same coffee are kept together, however it is spelled', async ({
  page,
  browser,
}) => {
  const number = unique()
  await page.request.post(`/api/dev/login?as=first${number}`)
  const first = await createRecipe(page.request, `First ${number}`, {
    name: `Finca Prueba ${number}`,
    roaster: 'Café Tostador',
  })
  expect(first.brewableId).toBeTruthy()

  // Someone else spells it differently; it is still the same coffee.
  const other = await browser.newContext()
  await other.request.post(`/api/dev/login?as=second${number}`)
  const second = await createRecipe(other.request, `Second ${number}`, {
    name: `finca  prueba-${number}`,
    roaster: 'cafe tostador',
  })
  expect(second.brewableId).toBe(first.brewableId)
  // A different roaster's coffee of the same name is a different coffee.
  const elsewhere = await createRecipe(other.request, `Third ${number}`, {
    name: `Finca Prueba ${number}`,
    roaster: 'Another Roaster',
  })
  expect(elsewhere.brewableId).not.toBe(first.brewableId)
  await other.close()

  // Find the coffee by searching, and see both recipes on its page.
  await page.goto('/')
  await page.getByRole('link', { name: 'ReBlooms' }).click()
  await page.getByLabel('Search ReBlooms').fill(`prueba ${number} tostador`)
  const result = page.getByTestId('brewable')
  await expect(result).toHaveCount(1)
  // Switching to Recipes lists the recipes made for it instead: the same
  // search, one list at a time.
  await page.getByRole('button', { name: 'Recipes', exact: true }).click()
  await expect(page).toHaveURL(/show=recipes/)
  await expect(page.getByTestId('branch')).toHaveCount(2)
  await expect(page.getByTestId('brewable')).toHaveCount(0)
  await page.getByRole('button', { name: 'Coffees and teas' }).click()
  await expect(page.getByTestId('branch')).toHaveCount(0)
  await expect(result).toHaveCount(1)
  await expect(result).toContainText(`Café Tostador · Finca Prueba ${number}`)
  await expect(result).toContainText('2 recipes')
  await result.click()
  await expect(
    page.getByRole('heading', { name: `Finca Prueba ${number}` }),
  ).toBeVisible()
  await expect(page.getByText('Roasted by Café Tostador')).toBeVisible()
  const recipes = page.getByRole('region', { name: 'Recipes' })
  await expect(recipes.getByTestId('branch')).toHaveCount(2)
  await expect(recipes).toContainText(`by Test second${number}`)

  // Compare the two from here: pick one, then the other.
  await recipes.getByRole('button', { name: `Compare First ${number}` }).click()
  const bar = recipes.getByTestId('compare-bar')
  await expect(bar).toContainText(
    `Pick a second recipe to compare with “First ${number}”`,
  )
  await expect(
    bar.getByRole('link', { name: 'find one to compare it with' }),
  ).toHaveAttribute('href', `/compare?a=recipe:${first.branchId}`)
  await recipes
    .getByRole('button', { name: `Compare Second ${number}` })
    .click()
  await bar.getByRole('link', { name: 'Compare these two' }).click()
  await expect(
    page
      .getByRole('table', { name: 'Side by side' })
      .getByRole('columnheader', { name: `Second ${number} · iteration 1` }),
  ).toBeVisible()
  await expect(page.getByTestId('difference-count')).toHaveText(
    'No differences.',
  )
  await page.goBack()

  // Start a new recipe for it: the coffee is filled in and stays attached.
  await page.getByRole('link', { name: 'New recipe for this coffee' }).click()
  await expect(page.getByLabel('Coffee', { exact: true })).toHaveValue(
    `Finca Prueba ${number}`,
  )
  await expect(page.getByLabel('Roaster', { exact: true })).toHaveValue(
    'Café Tostador',
  )
  await expect(page.getByTestId('linked-coffee')).toBeVisible()
  await page.getByRole('button', { name: 'Save recipe' }).click()
  await page.getByTestId('coffee-link').click()
  await expect(page.getByTestId('brewable-stats')).toContainText('3 recipes')

  // Typing a coffee that is already here offers it; picking it attaches.
  await page.goto('/new')
  await page
    .getByLabel('Coffee', { exact: true })
    .fill(`finca prueba ${number}`)
  await page
    .getByRole('list', { name: 'Matching coffees' })
    .getByRole('button', { name: /Café Tostador/ })
    .click()
  await expect(page.getByLabel('Coffee', { exact: true })).toHaveValue(
    `Finca Prueba ${number}`,
  )
  await expect(page.getByTestId('linked-coffee')).toBeVisible()
  // Renaming the coffee drops the choice: it is a different coffee now.
  await page.getByLabel('Coffee', { exact: true }).fill('Something else')
  await expect(page.getByTestId('linked-coffee')).toHaveCount(0)

  // Renaming a saved recipe's coffee moves it to that coffee.
  const renamed = await page.request.patch(`/api/branches/${first.branchId}`, {
    data: {
      coffee: {
        name: `Otra Finca ${number}`,
        roaster: 'Café Tostador',
        roasterRegion: null,
        origin: null,
      },
    },
  })
  expect(renamed.status()).toBe(200)
  const moved = await (
    await page.request.get(`/api/branches/${first.branchId}`)
  ).json()
  expect(moved.brewableId).toBeTruthy()
  expect(moved.brewableId).not.toBe(first.brewableId)
})

test('a recipe from xBloom with no coffee can be attached to one by hand, once', async ({
  page,
  browser,
}) => {
  const number = unique()
  await page.request.post(`/api/dev/login?as=attacher${number}`)
  const target = await createRecipe(page.request, `Target ${number}`, {
    name: `Attach Estate ${number}`,
  })
  const imported = await page.request.post('/api/share-link/import', {
    data: { shareUrl: shareLink(`TESTDYNX${number}`) },
  })
  const { branchId } = await imported.json()

  await page.goto(`/branches/${branchId}`)
  await expect(page.getByTestId('coffee-link')).toHaveCount(0)
  await page.getByRole('button', { name: 'Attach to a coffee' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Find the coffee').fill(`attach estate ${number}`)
  await dialog
    .getByRole('button', { name: new RegExp(`Attach Estate ${number}`) })
    .click()

  await expect(page.getByTestId('coffee-link')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Attach to a coffee' }),
  ).toHaveCount(0)
  const attached = await (
    await page.request.get(`/api/branches/${branchId}`)
  ).json()
  expect(attached.brewableId).toBe(target.brewableId)

  // Once attached, only an owner could move it; this recipe has none.
  const other = await browser.newContext()
  await other.request.post(`/api/dev/login?as=mover${number}`)
  const moved = await other.request.put(`/api/branches/${branchId}/brewable`, {
    data: { name: 'Somewhere else', roaster: null },
  })
  expect(moved.status()).toBe(403)
  // Nor can someone attach a recipe that belongs to another person.
  const theirs = await other.request.put(
    `/api/branches/${target.branchId}/brewable`,
    { data: { name: 'Somewhere else', roaster: null } },
  )
  expect(theirs.status()).toBe(403)
  await other.close()
})

test('tea recipes open, remix and save like coffee, worded as steeps', async ({
  page,
}) => {
  await page.request.post('/api/dev/login')
  const number = unique()

  // A tea recipe from xBloom opens in the editor with its steeps.
  await page.goto(
    `/remix/link?url=${encodeURIComponent(shareLink(`TESTDYNT${number}`))}`,
  )
  await expect(
    page.getByRole('heading', {
      name: `Remix: Dynamic tea recipe ${number}`,
    }),
  ).toBeVisible()
  await expect(page.getByRole('region', { name: 'Steeps' })).toBeVisible()
  await expect(page.getByRole('tab', { name: /^Steep 1:/ })).toBeVisible()
  await expect(page.getByLabel('Steep time (s)')).toHaveValue('150')
  await expect(page.getByLabel('Dose (g)')).toHaveValue('5')
  // The producer comes from xBloom's record.
  await expect(page.getByLabel('Producer', { exact: true })).toHaveValue(
    'Leaf Collective',
  )
  // Tea's long steeps and strong ratio are normal, not warnings.
  await expect(
    page.getByRole('note', { name: 'xBloom compatibility' }),
  ).toHaveCount(0)

  await page.getByLabel('Steep time (s)').fill('180')
  await expect(page.getByRole('list', { name: 'Changes' })).toContainText(
    'Steep 1 steep time150 s → 180 s',
  )
  await page.getByRole('button', { name: 'Save iteration' }).click()

  await expect(
    page.getByRole('heading', { name: `Dynamic tea recipe ${number} (remix)` }),
  ).toBeVisible()
  await expect(
    page.getByRole('columnheader', { name: 'Steep time' }),
  ).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Steep 1' })).toBeVisible()

  // It is kept with the original under a tea, by its producer.
  await page.getByTestId('coffee-link').click()
  await expect(
    page.getByRole('heading', { name: `Dynamic tea ${number}` }),
  ).toContainText('Tea')
  await expect(page.getByText('From Leaf Collective')).toBeVisible()
  await expect(page.getByTestId('brewable-stats')).toContainText('2 recipes')

  // A new recipe for the tea starts as a tea recipe.
  await page.getByRole('link', { name: 'New recipe for this tea' }).click()
  await expect(
    page.getByRole('heading', { name: 'New tea recipe' }),
  ).toBeVisible()
  await expect(page.getByRole('region', { name: 'Steeps' })).toBeVisible()
})

test('write a tea recipe from scratch', async ({ page }) => {
  await page.request.post('/api/dev/login')
  const number = unique()
  await page.goto('/new')
  await page.getByRole('link', { name: 'Start a tea recipe' }).click()
  await expect(
    page.getByRole('heading', { name: 'New tea recipe' }),
  ).toBeVisible()
  await expect(page.getByLabel('Dose (g)')).toHaveValue('5')
  await expect(page.getByRole('tab', { name: /^Steep/ })).toHaveCount(2)

  await page.getByLabel('Recipe name').fill(`Scratch tea ${number}`)
  await page
    .getByRole('textbox', { name: 'Tea', exact: true })
    .fill(`Scratch leaf ${number}`)
  await page.getByRole('button', { name: 'Save recipe' }).click()
  await expect(
    page.getByRole('heading', { name: `Scratch tea ${number}` }),
  ).toBeVisible()
  await expect(page.getByText('Tea brewer')).toBeVisible()

  // Its shared record is marked as a tea.
  const found = await (
    await page.request.get(`/api/reblooms?q=scratch leaf ${number}`)
  ).json()
  expect(found.brewables).toHaveLength(1)
  expect(found.brewables[0].kind).toBe('tea')
})

test('search recipes by title, author, coffee or roaster', async ({
  page,
  request,
}) => {
  const number = unique()
  await request.post(`/api/dev/login?as=finder${number}`)
  const made = await createRecipe(request, `Zesty 100%_sure ${number}`, {
    name: `Montaña Añeja ${number}`,
    roaster: 'Tueste Fino',
  })
  const search = async (text: string) => {
    const response = await request.get(
      `/api/recipes?q=${encodeURIComponent(text)}`,
    )
    expect(response.status()).toBe(200)
    const { recipes } = await response.json()
    return (recipes as { id: string }[]).map((recipe) => recipe.id)
  }
  // By title, whatever the case; by author; by coffee without its accents.
  expect(await search(`zesty ${number}`)).toEqual([made.branchId])
  expect(await search(`finder${number}`)).toEqual([made.branchId])
  expect(await search(`montana aneja ${number}`)).toEqual([made.branchId])
  expect(await search(`tueste ${number}`)).toEqual([made.branchId])
  // Every word has to match, and wildcards are ordinary characters.
  expect(await search(`zesty ${number} nothingmatches`)).toEqual([])
  expect(await search(`100%_sure ${number}`)).toEqual([made.branchId])
  expect(await search(`1_0%_sure ${number}`)).toEqual([])
  // With nothing typed, recipes are listed without a filter.
  expect((await search('')).length).toBeGreaterThan(0)

  // On the page, the recipe links to itself and to its author.
  await page.goto('/reblooms?show=recipes')
  await page.getByLabel('Search ReBlooms').fill(`zesty ${number}`)
  const found = page
    .getByRole('region', { name: 'Recipes' })
    .getByTestId('branch')
  await expect(found).toHaveCount(1)
  await expect(found).toContainText(`by Test finder${number}`)
  await found.getByRole('link', { name: /Zesty/ }).click()
  await expect(page).toHaveURL(new RegExp(`/branches/${made.branchId}$`))
})

test('compare iterations side by side, and any two recipes', async ({
  page,
  request,
}) => {
  const number = unique()
  await request.post(`/api/dev/login?as=comparer${number}`)
  const first = await createRecipe(request, `Compare A ${number}`, {
    name: `Compare coffee ${number}`,
  })
  // A second iteration of the first recipe: a finer grind.
  const added = await request.post(
    `/api/branches/${first.branchId}/iterations`,
    { data: { recipe: { ...RECIPE, grindSize: 50 }, message: 'Finer' } },
  )
  expect(added.status()).toBe(201)
  // Another recipe altogether: a bigger dose and a second pour.
  const response = await request.post('/api/branches', {
    data: {
      title: `Compare B ${number}`,
      recipe: {
        ...RECIPE,
        doseG: 18,
        pours: [...RECIPE.pours, { ...RECIPE.pours[0], volumeMl: 48 }],
      },
    },
  })
  const { branchId: otherId } = await response.json()

  // Two iterations of one recipe: the short list, then side by side.
  await page.goto(`/branches/${first.branchId}`)
  await expect(page.getByRole('list', { name: 'Changes' })).toContainText(
    'Grind',
  )
  await page.getByRole('button', { name: 'Side by side' }).click()
  const table = page.getByRole('table', { name: 'Side by side' })
  await expect(page.getByTestId('difference-count')).toHaveText(
    '1 setting differs, highlighted below.',
  )
  await expect(table.locator('tr[data-changed="true"]')).toHaveCount(1)
  await expect(table.locator('tr[data-changed="true"]')).toContainText(
    /Grind.*55.*50/,
  )
  await expect(
    table.getByRole('columnheader', { name: 'Iteration 1' }),
  ).toBeVisible()
  // Settings that are the same are still listed.
  await expect(table.getByRole('row', { name: /Dose/ })).toContainText('15 g')

  // Any other recipe: found by searching, compared at its latest iteration.
  await page.getByRole('link', { name: 'Compare with another recipe' }).click()
  await expect(page).toHaveURL(/\/compare\?a=/)
  await page.getByLabel('Find the second recipe').fill(`Compare B ${number}`)
  const choice = page.getByTestId('compare-choice')
  await expect(choice).toHaveCount(1)
  await choice.click()
  await expect(page).toHaveURL(/[?&]b=/)
  const wide = page.getByRole('table', { name: 'Side by side' })
  await expect(
    wide.getByRole('columnheader', {
      name: `Compare A ${number} · iteration 2`,
    }),
  ).toBeVisible()
  await expect(
    wide.getByRole('columnheader', {
      name: `Compare B ${number} · iteration 1`,
    }),
  ).toBeVisible()
  await expect(wide.getByRole('row', { name: /Dose/ })).toContainText(
    /15 g.*18 g/,
  )
  // The second pour exists only in the other recipe.
  await expect(
    wide.getByRole('row', { name: /Volume.*—.*48 ml/ }),
  ).toBeVisible()

  // Switch the first side to its earlier iteration; the link keeps both.
  await page.getByLabel('Iteration of the first recipe').selectOption({
    label: `Iteration 1 (Test comparer${number})`,
  })
  await expect(
    wide.getByRole('columnheader', {
      name: `Compare A ${number} · iteration 1`,
    }),
  ).toBeVisible()
  await page.reload()
  await expect(wide.getByRole('row', { name: /^Grind 55/ })).toContainText(
    /55.*55/,
  )
  await expect(
    page.getByRole('link', { name: `Compare B ${number}` }),
  ).toHaveAttribute('href', new RegExp(`/branches/${otherId}`))
  // The short list of changes is one click away here too.
  await page.getByRole('button', { name: 'Changes only' }).click()
  await expect(page.getByRole('list', { name: 'Changes' })).toContainText(
    'Dose',
  )
})

test('compare a saved recipe with one straight from the xBloom catalogue', async ({
  page,
  browser,
}) => {
  const number = unique()
  const UNSAVED = 'Look, do not save'
  await page.request.post(`/api/dev/login?as=catalogue${number}`)
  const mine = await createRecipe(page.request, `Mine ${number}`, {
    name: null,
  })

  // Search finds recipes in the xBloom catalogue that nobody has saved.
  await page.goto(`/compare?a=recipe:${mine.branchId}`)
  await page.getByLabel('Find the second recipe').fill(UNSAVED)
  const choice = page
    .getByRole('region', { name: 'xBloom catalogue' })
    .getByTestId('compare-catalogue-choice')
    .filter({ hasText: UNSAVED })
  await choice.click()
  await expect(page).toHaveURL(/b=entry(:|%3A)\d+/)
  const table = page.getByRole('table', { name: 'Side by side' })
  await expect(
    table.getByRole('columnheader', { name: `${UNSAVED} · xBloom` }),
  ).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: `Mine ${number} · iteration 1` }),
  ).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'The second recipe' }),
  ).toContainText('From xBloom')

  // Comparing it has not saved it on ReBloomify.
  const found = await (
    await page.request.get(`/api/catalog?q=${encodeURIComponent(UNSAVED)}`)
  ).json()
  expect(found.items[0].branchId).toBeNull()

  // Reading an unsaved xBloom recipe needs an account; the link says so.
  const visitor = await browser.newContext()
  const anonymous = await visitor.newPage()
  await anonymous.goto(page.url())
  await expect(
    anonymous.getByRole('region', { name: 'The second recipe' }),
  ).toContainText('Sign in to compare it')
  await expect(
    anonymous.getByRole('region', { name: 'The first recipe' }),
  ).toContainText(`Mine ${number}`)
  await visitor.close()
})

test('pick two recipes to compare from their cards on the home page', async ({
  page,
}) => {
  await page.request.post('/api/dev/login')
  await page.goto(`/?q=${encodeURIComponent('Look, do not save')}`)
  const card = (title: string) =>
    page.getByTestId('recipe-card').filter({ hasText: title })
  await card('Look, do not save')
    .getByRole('button', { name: 'Compare Look, do not save' })
    .click()
  const bar = page.getByTestId('compare-bar')
  await expect(bar).toContainText(
    'Pick a second recipe to compare with “Look, do not save”',
  )

  // The pick is kept while searching for the other recipe.
  await page.getByLabel('Search recipes').fill('Guji Natural')
  const second = card('Guji Natural')
  await expect(second).toBeVisible()
  await expect(bar).toBeVisible()
  await second.getByRole('button', { name: /^Compare / }).click()
  await expect(
    second.getByRole('button', { name: /^Compare / }),
  ).toHaveAttribute('aria-pressed', 'true')
  await bar.getByRole('link', { name: 'Compare these two' }).click()

  const table = page.getByRole('table', { name: 'Side by side' })
  await expect(
    table.getByRole('columnheader', { name: /^Look, do not save/ }),
  ).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /Guji Natural/ }),
  ).toBeVisible()

  // Cancelling clears the pick.
  await page.goto('/')
  const any = page.getByTestId('recipe-card').first()
  await any.getByRole('button', { name: /^Compare / }).click()
  await expect(bar).toBeVisible()
  await bar.getByRole('button', { name: 'Cancel' }).click()
  await expect(bar).toHaveCount(0)
})

test('anyone signed in can correct a shared coffee, and the change is recorded', async ({
  page,
  browser,
}) => {
  const number = unique()
  await page.request.post(`/api/dev/login?as=editor${number}`)
  const made = await createRecipe(page.request, `Typo ${number}`, {
    name: `Guij Natrual ${number}`,
  })

  // Signed out: the details can be read but not changed.
  const visitor = await browser.newPage()
  await visitor.goto(`/reblooms/${made.brewableId}`)
  await expect(
    visitor.getByRole('heading', { name: `Guij Natrual ${number}` }),
  ).toBeVisible()
  await expect(
    visitor.getByRole('button', { name: 'Edit details' }),
  ).toHaveCount(0)
  expect(
    (
      await visitor.request.patch(`/api/reblooms/${made.brewableId}`, {
        data: {},
      })
    ).status(),
  ).toBe(401)
  await visitor.close()

  await page.goto(`/reblooms/${made.brewableId}`)
  await page.getByRole('button', { name: 'Edit details' }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit this coffee' })
  await dialog
    .getByLabel('Coffee', { exact: true })
    .fill(`Guji Natural ${number}`)
  await dialog.getByLabel('Roaster', { exact: true }).fill('Bright Side')
  await dialog.getByLabel('Growing region').fill('Guji, Ethiopia')
  await dialog
    .getByLabel('Roast', { exact: true })
    .selectOption({ label: 'Light' })
  await dialog.getByRole('button', { name: 'Save details' }).click()

  await expect(
    page.getByRole('heading', { name: `Guji Natural ${number}` }),
  ).toBeVisible()
  await expect(page.getByText('Roasted by Bright Side')).toBeVisible()
  await expect(page.getByText('Guji, Ethiopia · Light roast')).toBeVisible()
  await expect(page.getByTestId('brewable-change')).toContainText(
    `Test editor${number} changed the name, roaster, growing region and roast`,
  )

  // A recipe that arrives under the old spelling joins the corrected coffee.
  const again = await createRecipe(page.request, `Typo again ${number}`, {
    name: `guij natrual ${number}`,
  })
  expect(again.brewableId).toBe(made.brewableId)
})

test('only someone who added one of two coffees can merge them', async ({
  page,
  browser,
}) => {
  const number = unique()
  await page.request.post(`/api/dev/login?as=adder${number}`)
  const first = await createRecipe(page.request, `Owned ${number}`, {
    name: `Owned coffee ${number}`,
  })
  const second = await createRecipe(page.request, `Owned too ${number}`, {
    name: `Owned coffee two ${number}`,
  })
  await page.goto(`/reblooms/${first.brewableId}`)
  await expect(page.getByTestId('brewable-added-by')).toHaveText(
    `Added by Test adder${number}`,
  )

  // Someone who added neither is refused, and is offered neither to pick.
  const stranger = await browser.newContext()
  await stranger.request.post(`/api/dev/login?as=outsider${number}`)
  expect(
    (
      await stranger.request.post(`/api/reblooms/${first.brewableId}/merge`, {
        data: { intoId: second.brewableId },
      })
    ).status(),
  ).toBe(403)
  const theirs = await createRecipe(stranger.request, `Mine ${number}`, {
    name: `Owned coffee mine ${number}`,
  })
  const strangerPage = await stranger.newPage()
  await strangerPage.goto(`/reblooms/${first.brewableId}`)
  await strangerPage.getByRole('button', { name: 'Merge into another' }).click()
  const dialog = strangerPage.getByRole('dialog', {
    name: 'Merge into another coffee',
  })
  await expect(dialog).toContainText(
    'You did not add this coffee, so you can only merge it into one you added.',
  )
  await dialog
    .getByLabel('Find the coffee to merge into')
    .fill(`Owned coffee ${number}`)
  // Only the one they added themselves is offered.
  await expect(dialog.getByRole('listitem')).toHaveCount(1)
  await expect(dialog.getByRole('listitem')).toContainText(
    `Owned coffee mine ${number}`,
  )

  // Having added one side is enough.
  expect(
    (
      await stranger.request.post(`/api/reblooms/${theirs.brewableId}/merge`, {
        data: { intoId: second.brewableId },
      })
    ).status(),
  ).toBe(200)
  await stranger.close()
})

test('merge a coffee that is listed twice; its recipes and its address move', async ({
  page,
}) => {
  const number = unique()
  await page.request.post(`/api/dev/login?as=merger${number}`)
  const kept = await createRecipe(page.request, `Kept ${number}`, {
    name: `Kiambu AA ${number}`,
    roaster: 'Merge Roasters',
  })
  const extra = await createRecipe(page.request, `Extra ${number}`, {
    name: `Kiambu AA lot ${number}`,
  })
  expect(extra.brewableId).not.toBe(kept.brewableId)

  await page.goto(`/reblooms/${extra.brewableId}`)
  await page.getByRole('button', { name: 'Merge into another' }).click()
  const dialog = page.getByRole('dialog', { name: 'Merge into another coffee' })
  await dialog
    .getByLabel('Find the coffee to merge into')
    .fill(`Kiambu AA ${number}`)
  // The coffee being merged is not offered as its own target.
  await expect(dialog.getByRole('listitem')).toHaveCount(1)
  await dialog.getByRole('button', { name: /Merge Roasters/ }).click()
  await expect(dialog.getByTestId('merge-confirm')).toContainText(
    `Merge Kiambu AA lot ${number} into Merge Roasters · Kiambu AA ${number}? Its 1 recipe moves there.`,
  )
  await dialog.getByRole('button', { name: 'Merge', exact: true }).click()

  await expect(page).toHaveURL(new RegExp(`/reblooms/${kept.brewableId}$`))
  await expect(page.getByTestId('brewable-stats')).toContainText('2 recipes')
  await expect(page.getByTestId('brewable-change')).toContainText(
    `Test merger${number} merged “Kiambu AA lot ${number}” into this`,
  )

  // The old address leads to the merged coffee, in the app and for crawlers.
  await page.goto(`/reblooms/${extra.brewableId}`)
  await expect(page).toHaveURL(new RegExp(`/reblooms/${kept.brewableId}$`))
  const moved = await page.request.get(`/reblooms/${extra.brewableId}`, {
    maxRedirects: 0,
  })
  expect(moved.status()).toBe(301)
  expect(moved.headers().location).toContain(`/reblooms/${kept.brewableId}`)

  // Renaming a coffee to one that exists offers the merge instead.
  const third = await createRecipe(page.request, `Third ${number}`, {
    name: `Kiambu AB ${number}`,
    roaster: 'Merge Roasters',
  })
  await page.goto(`/reblooms/${third.brewableId}`)
  await page.getByRole('button', { name: 'Edit details' }).click()
  const edit = page.getByRole('dialog', { name: 'Edit this coffee' })
  await edit.getByLabel('Coffee', { exact: true }).fill(`Kiambu AA ${number}`)
  await edit.getByRole('button', { name: 'Save details' }).click()
  await expect(edit.getByRole('alert')).toContainText(
    'already has this name and roaster',
  )
  await edit.getByRole('button', { name: 'Merge into it' }).click()
  await expect(page).toHaveURL(new RegExp(`/reblooms/${kept.brewableId}$`))
  await expect(page.getByTestId('brewable-stats')).toContainText('3 recipes')

  // Merging into itself or into nothing is refused.
  expect(
    (
      await page.request.post(`/api/reblooms/${kept.brewableId}/merge`, {
        data: { intoId: kept.brewableId },
      })
    ).status(),
  ).toBe(400)
  expect(
    (
      await page.request.post(`/api/reblooms/${kept.brewableId}/merge`, {
        data: { intoId: 'nope' },
      })
    ).status(),
  ).toBe(404)
})
