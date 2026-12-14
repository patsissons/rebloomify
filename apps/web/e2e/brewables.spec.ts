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
  // Every recipe is for a coffee; one that names none gets its own.
  const response = await request.post('/api/iterations', {
    data: {
      name: title,
      recipe: RECIPE,
      coffee: {
        name: coffee.name ?? `Coffee for ${title}`,
        roaster: coffee.roaster ?? null,
        roasterRegion: null,
        origin: null,
      },
    },
  })
  expect(response.status()).toBe(201)
  const { iterationId, brewableId } = await response.json()
  return {
    iterationId: iterationId as string,
    brewableId: brewableId as string,
  }
}

test('brews, share links and changing coffees need an account', async ({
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
  // Changing or deleting a coffee needs one too.
  expect((await request.patch('/api/reblooms/x', { data: {} })).status()).toBe(
    401,
  )
  expect((await request.delete('/api/reblooms/x')).status()).toBe(401)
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
  await page.goto(`/?author=official&q=${encodeURIComponent(title)}`)
  const card = page.getByTestId('recipe-card').filter({ hasText: title })

  await card.getByRole('button', { name: 'Brew' }).click()
  const dialog = page.getByRole('dialog', { name: 'Log a brew' })
  await dialog.getByRole('radio', { name: '4 out of 5' }).click()
  await dialog.getByLabel('Tasting notes').fill(`Sweet and clean ${who}`)
  await dialog.getByRole('button', { name: 'Log brew' }).click()

  // The card says so and links to the brew, and from there to the recipe,
  // which is now stored.
  await card.getByRole('link', { name: 'See your brew' }).click()
  await expect(page).toHaveURL(/\/brews\/[^/]+$/)
  await page
    .getByTestId('brew')
    .getByRole('link', { name: new RegExp(`^${title} for `) })
    .click()
  await expect(page).toHaveURL(/\/recipes\/[^/]+$/)
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  const brew = page.getByTestId('brew').filter({ hasText: who })
  await expect(brew).toContainText(`Test ${who}`)
  await expect(brew.getByRole('img', { name: '4 out of 5' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Lineage' })).toContainText(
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
  await expect(mine).toContainText(`${title} for `)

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

test('start from a pasted xBloom share link: keep it as it is, or iterate on it', async ({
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
    page.getByRole('heading', {
      name: `New iteration: Dynamic recipe ${number}`,
    }),
  ).toBeVisible()
  await expect(page.getByText('Link Author’s recipe')).toBeVisible()
  await expect(page.getByLabel('Dose (g)')).toHaveValue('15')

  // Looking stored nothing; keeping it stores the recipe as published.
  await page.getByRole('button', { name: 'Keep it as it is' }).click()
  await expect(
    page.getByRole('heading', {
      name: new RegExp(`^Dynamic recipe ${number}`),
    }),
  ).toBeVisible()
  await expect(page.getByText('First recipe for this coffee')).toBeVisible()
  await expect(page.getByText('As published on xBloom').first()).toBeVisible()
  await expect(page.getByTestId('iteration-author')).toContainText(
    'Link Author',
  )
  const upstreamUrl = page.url()
  // It is xBloom's recipe, kept by this person: they can delete it, but
  // nobody changes it.
  await expect(page.getByTestId('locked-note')).toContainText(
    'It came from xBloom and is kept as published there',
  )
  await expect(
    page.getByRole('link', { name: 'Edit', exact: true }),
  ).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Delete' })).toBeVisible()

  // Pasting the same link again finds the stored copy and bases on that.
  await page.goto('/new')
  await page.getByRole('textbox', { name: 'xBloom share link' }).fill(link)
  await page.getByRole('button', { name: 'Open recipe' }).click()
  await expect(
    page.getByRole('link', {
      name: new RegExp(`^Dynamic recipe ${number}`),
    }),
  ).toHaveAttribute('href', new URL(upstreamUrl).pathname)
  await expect(
    page.getByRole('button', { name: 'Keep it as it is' }),
  ).toHaveCount(0)
  await page.getByLabel('Grind', { exact: true }).fill('50')
  await page.getByLabel('Recipe name').fill(`Linked ${number}`)
  await page.getByRole('button', { name: 'Save iteration' }).click()
  await expect(
    page.getByRole('heading', { name: `Linked ${number}` }),
  ).toBeVisible()
  await page
    .getByRole('list', { name: 'Lineage' })
    .getByRole('link', { name: new RegExp(`Dynamic recipe ${number}`) })
    .click()
  await expect(page).toHaveURL(upstreamUrl)
  // Now that a recipe is based on it, even by the same person, it is
  // still theirs to delete: nobody else depends on it.
  await expect(page.getByRole('button', { name: 'Delete' })).toBeVisible()

  // Keeping the same link twice gives the same recipe, not a copy.
  const again = await page.request.post('/api/share-link/import', {
    data: { shareUrl: link },
  })
  expect(upstreamUrl).toContain((await again.json()).iterationId)
})

test('saving a recipe based on an unstored share link stores the original first', async ({
  page,
}) => {
  await page.request.post('/api/dev/login')
  const number = unique()
  await page.goto(
    `/remix/link?url=${encodeURIComponent(shareLink(`TESTDYN${number}`))}`,
  )
  await page.getByLabel('Grind', { exact: true }).fill('48')
  await page.getByRole('button', { name: 'Save iteration' }).click()
  // It has no name of its own, so it is called by its place.
  await expect(
    page.getByRole('heading', { name: 'Iteration', exact: true }),
  ).toBeVisible()
  const lineage = page.getByRole('list', { name: 'Lineage' })
  await expect(lineage.getByRole('listitem')).toHaveCount(2)
  await expect(lineage).toContainText(
    `Original recipe: Dynamic recipe ${number}`,
  )
  // Both are recipes for the original's coffee, which came from xBloom:
  // it belongs to the person who stored it, with details nobody changes.
  await page.getByTestId('coffee-link').click()
  await expect(
    page.getByRole('heading', { name: `Dynamic coffee ${number}` }),
  ).toBeVisible()
  await expect(page.getByTestId('brewable-stats')).toContainText('2 recipes')
  await expect(page.getByTestId('brewable-added-by')).toHaveText(
    'From xBloom, added by Test Brewer',
  )
  await expect(page.getByRole('button', { name: 'Edit details' })).toHaveCount(
    0,
  )
  await expect(page.getByTestId('brewable-locked')).toContainText(
    'came from xBloom, so its details are kept as published there',
  )
  // Its owner can still delete it, since everything in it is theirs.
  await expect(
    page.getByRole('button', { name: 'Delete this coffee' }),
  ).toBeVisible()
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

  // The second is based on the first: a coffee has one root recipe.
  const secondDetail = await (
    await page.request.get(`/api/iterations/${second.iterationId}`)
  ).json()
  expect(secondDetail.iteration.baseId).toBe(first.iterationId)
  expect(secondDetail.brewable.rootIterationId).toBe(first.iterationId)

  // The coffee is in the catalogue on the home page, next to xBloom's
  // recipes, published as a ReBloom. Find it by searching.
  await page.goto('/')
  await page
    .getByRole('searchbox', { name: 'Search recipes' })
    .fill(`prueba ${number} tostador`)
  const card = page.getByTestId('recipe-card')
  await expect(card).toHaveCount(1)
  await expect(card).toContainText(`Café Tostador · Finca Prueba ${number}`)
  await expect(card).toContainText(`by Test first${number}`)
  // The name of someone with an account here opens their profile.
  await expect(card.getByTestId('card-author')).toHaveText(
    `Test first${number}`,
  )
  await expect(card.getByTestId('card-author')).toHaveAttribute(
    'href',
    /^\/users\/[0-9A-Z]{26}$/,
  )
  await expect(card).toContainText('Made on ReBloomify')
  // It counts every recipe for the coffee, opens on the coffee's first
  // recipe, and has no xBloom page to open.
  await expect(
    card.getByRole('link', { name: /^2 iterations: all recipes for / }),
  ).toHaveAttribute('href', `/reblooms/${first.brewableId}`)
  await expect(
    card.getByRole('link', {
      name: `Café Tostador · Finca Prueba ${number}`,
      exact: true,
    }),
  ).toHaveAttribute('href', `/recipes/${first.iterationId}`)
  await expect(card.getByRole('link', { name: 'Open on xBloom' })).toHaveCount(
    0,
  )
  // Its badge filters to coffees made here; xBloom's filters leave it out.
  await card
    .getByRole('button', {
      name: 'Show only coffees and teas made on ReBloomify',
    })
    .click()
  await expect(page).toHaveURL(/author=rebloom/)
  await expect(card).toHaveCount(1)
  await page.getByLabel('Published by').selectOption('official')
  await expect(page.getByText('No recipes match')).toBeVisible()
  await page.getByLabel('Published by').selectOption('rebloom')
  await card
    .getByRole('link', {
      name: `All recipes for Café Tostador · Finca Prueba ${number}`,
    })
    .click()
  await expect(
    page.getByRole('heading', { name: `Finca Prueba ${number}` }),
  ).toBeVisible()
  await expect(page.getByText('Roasted by Café Tostador')).toBeVisible()
  await expect(page.getByTestId('brewable-added-by')).toHaveText(
    `Owned by Test first${number}`,
  )
  const recipes = page.getByRole('region', { name: 'Recipes' })
  await expect(recipes.getByTestId('recipe')).toHaveCount(2)
  await expect(recipes).toContainText(`by Test second${number}`)
  await expect(recipes.getByText('First recipe')).toHaveCount(1)
  // Each later recipe says what it is based on.
  await expect(recipes.getByTestId('based-on')).toHaveText(
    `Based on First ${number} by Test first${number}`,
  )

  // Compare the two from here: pick one, then the other.
  await recipes.getByRole('button', { name: `Compare First ${number}` }).click()
  const bar = recipes.getByTestId('compare-bar')
  await expect(bar).toContainText(
    `Pick a second recipe to compare with “First ${number}”`,
  )
  await expect(
    bar.getByRole('link', { name: 'find one to compare it with' }),
  ).toHaveAttribute('href', `/compare?a=${first.iterationId}`)
  await recipes
    .getByRole('button', { name: `Compare Second ${number}` })
    .click()
  await bar.getByRole('link', { name: 'Compare these two' }).click()
  await expect(
    page
      .getByRole('table', { name: 'Side by side' })
      .getByRole('columnheader', {
        name: new RegExp(`^Second ${number} for .* · Test second${number}$`),
      }),
  ).toBeVisible()
  await expect(page.getByTestId('difference-count')).toHaveText(
    'No differences.',
  )
  await page.goBack()

  // Start a new recipe for it: there is no coffee to fill in, and it is
  // saved as an iteration based on the coffee's first recipe.
  await page.getByRole('link', { name: 'New recipe for this coffee' }).click()
  await expect(
    page.getByRole('heading', {
      name: `New recipe for Café Tostador · Finca Prueba ${number}`,
    }),
  ).toBeVisible()
  await expect(page.getByLabel('Coffee', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Save recipe' }).click()
  await expect(
    page.getByRole('list', { name: 'Lineage' }).getByRole('listitem'),
  ).toHaveCount(2)
  await page.getByTestId('coffee-link').click()
  await expect(page.getByTestId('brewable-stats')).toContainText('3 recipes')

  // Typing a coffee that is already here offers it; picking it saves the
  // recipe for that coffee.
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
  // Even typed a little differently, with no roaster, picking it is what
  // decides which coffee the recipe is for.
  await page
    .getByLabel('Coffee', { exact: true })
    .fill(`finca prueba ${number}`)
  await page
    .getByRole('list', { name: 'Matching coffees' })
    .getByRole('button', { name: /Café Tostador/ })
    .click()
  await page.getByRole('button', { name: 'Save recipe' }).click()
  await page.getByTestId('coffee-link').click()
  await expect(page.getByTestId('brewable-stats')).toContainText('4 recipes')
})

test('a recipe from xBloom that names no coffee is filed under its own title', async ({
  page,
}) => {
  const number = unique()
  await page.request.post(`/api/dev/login?as=keeper${number}`)
  const imported = await page.request.post('/api/share-link/import', {
    data: { shareUrl: shareLink(`TESTDYNX${number}`) },
  })
  expect(imported.status()).toBe(201)
  const { iterationId } = await imported.json()
  const detail = await (
    await page.request.get(`/api/iterations/${iterationId}`)
  ).json()
  // Every recipe belongs to a brewable: with no coffee named, the recipe's
  // own title stands in.
  expect(detail.brewable).toMatchObject({
    name: detail.iteration.name,
    imported: true,
    rootIterationId: iterationId,
  })

  await page.goto(`/recipes/${iterationId}`)
  await expect(page.getByTestId('coffee-link')).toHaveText(
    detail.iteration.name,
  )
  await expect(page.getByText('As published on xBloom').first()).toBeVisible()
})

test('tea recipes open, iterate and save like coffee, worded as steeps', async ({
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
      name: `New iteration: Dynamic tea recipe ${number}`,
    }),
  ).toBeVisible()
  await expect(page.getByRole('region', { name: 'Steeps' })).toBeVisible()
  await expect(page.getByRole('tab', { name: /^Steep 1:/ })).toBeVisible()
  await expect(page.getByLabel('Steep time (s)')).toHaveValue('150')
  await expect(page.getByLabel('Dose (g)')).toHaveValue('5')
  // Tea's long steeps and strong ratio are normal, not warnings.
  await expect(
    page.getByRole('note', { name: 'xBloom compatibility' }),
  ).toHaveCount(0)

  await page.getByLabel('Steep time (s)').fill('180')
  await expect(page.getByRole('list', { name: 'Changes' })).toContainText(
    'Steep 1 steep time150 s → 180 s',
  )
  await page.getByLabel('Recipe name').fill(`Longer steep ${number}`)
  await page.getByRole('button', { name: 'Save iteration' }).click()

  await expect(
    page.getByRole('heading', { name: `Longer steep ${number}` }),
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
    page.getByRole('heading', {
      name: `New recipe for Leaf Collective · Dynamic tea ${number}`,
    }),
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
  expect(await search(`zesty ${number}`)).toEqual([made.iterationId])
  expect(await search(`finder${number}`)).toEqual([made.iterationId])
  expect(await search(`montana aneja ${number}`)).toEqual([made.iterationId])
  expect(await search(`tueste ${number}`)).toEqual([made.iterationId])
  // Every word has to match, and wildcards are ordinary characters.
  expect(await search(`zesty ${number} nothingmatches`)).toEqual([])
  expect(await search(`100%_sure ${number}`)).toEqual([made.iterationId])
  expect(await search(`1_0%_sure ${number}`)).toEqual([])
  // With nothing typed, recipes are listed without a filter.
  expect((await search('')).length).toBeGreaterThan(0)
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
  // A recipe based on the first: a finer grind.
  const added = await request.post('/api/iterations', {
    data: {
      baseId: first.iterationId,
      name: 'Finer',
      recipe: { ...RECIPE, grindSize: 50 },
    },
  })
  expect(added.status()).toBe(201)
  const finerId = (await added.json()).iterationId as string
  // Another recipe altogether, for another coffee: a bigger dose and a
  // second pour.
  const response = await request.post('/api/iterations', {
    data: {
      name: `Compare B ${number}`,
      recipe: {
        ...RECIPE,
        doseG: 18,
        pours: [...RECIPE.pours, { ...RECIPE.pours[0], volumeMl: 48 }],
      },
      coffee: {
        name: `Other compare coffee ${number}`,
        roaster: null,
        roasterRegion: null,
        origin: null,
      },
    },
  })
  const { iterationId: otherId } = await response.json()

  // A recipe against the one it is based on: the short list, then side
  // by side.
  await page.goto(`/recipes/${finerId}`)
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
    table.getByRole('columnheader', {
      name: `Original recipe: Compare A ${number}`,
    }),
  ).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: 'Iteration 2: Finer' }),
  ).toBeVisible()
  // Settings that are the same are still listed.
  await expect(table.getByRole('row', { name: /Dose/ })).toContainText('15 g')

  // Any other recipe: found by searching.
  await page.getByRole('link', { name: 'Compare', exact: true }).click()
  await expect(page).toHaveURL(/\/compare\?a=/)
  await page.getByLabel('Find the second recipe').fill(`Compare B ${number}`)
  const choice = page.getByTestId('compare-choice')
  await expect(choice).toHaveCount(1)
  await choice.click()
  await expect(page).toHaveURL(/[?&]b=/)
  const wide = page.getByRole('table', { name: 'Side by side' })
  await expect(
    wide.getByRole('columnheader', {
      name: new RegExp(`^Finer for Compare coffee ${number} · `),
    }),
  ).toBeVisible()
  await expect(
    wide.getByRole('columnheader', {
      name: new RegExp(`^Compare B ${number} for `),
    }),
  ).toBeVisible()
  await expect(wide.getByRole('row', { name: /Dose/ })).toContainText(
    /15 g.*18 g/,
  )
  // The second pour exists only in the other recipe.
  await expect(
    wide.getByRole('row', { name: /Volume.*—.*48 ml/ }),
  ).toBeVisible()

  // Step the first side back to the recipe it was based on; the link
  // keeps both.
  await page.getByLabel('Version of the first recipe').selectOption({
    label: `Original: Compare A ${number} (Test comparer${number})`,
  })
  await expect(
    wide.getByRole('columnheader', {
      name: new RegExp(`^Compare A ${number} for `),
    }),
  ).toBeVisible()
  await page.reload()
  await expect(wide.getByRole('row', { name: /^Grind 55/ })).toContainText(
    /55.*55/,
  )
  await expect(
    page.getByRole('link', { name: new RegExp(`^Compare B ${number} for `) }),
  ).toHaveAttribute('href', `/recipes/${otherId}`)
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
  await page.goto(`/compare?a=${mine.iterationId}`)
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
    table.getByRole('columnheader', {
      name: new RegExp(`^Mine ${number} for `),
    }),
  ).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'The second recipe' }),
  ).toContainText('From xBloom')

  // Comparing it has not saved it on ReBloomify.
  const found = await (
    await page.request.get(
      `/api/catalog?author=official&q=${encodeURIComponent(UNSAVED)}`,
    )
  ).json()
  expect(found.items[0].iterationId).toBeNull()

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
  await page.goto(
    `/?author=official&q=${encodeURIComponent('Look, do not save')}`,
  )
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

test('only the owner of one of two coffees can merge them, and only its owner edits one', async ({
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
    `Owned by Test adder${number}`,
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
  // The owner can also change the coffee from its recipe's page; nobody
  // else is offered that.
  await page.goto(`/recipes/${first.iterationId}`)
  await page.getByRole('button', { name: 'Edit coffee' }).click()
  await expect(
    page.getByRole('dialog', { name: 'Edit this coffee' }),
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await strangerPage.goto(`/recipes/${first.iterationId}`)
  await expect(
    strangerPage.getByRole('link', { name: 'Compare', exact: true }),
  ).toBeVisible()
  await expect(
    strangerPage.getByRole('button', { name: 'Edit coffee' }),
  ).toHaveCount(0)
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

  // Someone else is not offered editing or deleting, and is refused both.
  await strangerPage.keyboard.press('Escape')
  await expect(
    strangerPage.getByRole('button', { name: 'Edit details' }),
  ).toHaveCount(0)
  await expect(
    strangerPage.getByRole('button', { name: 'Delete this coffee' }),
  ).toHaveCount(0)
  const details = {
    name: `Hijacked ${number}`,
    roaster: null,
    roasterRegion: null,
    origin: null,
    process: null,
    varietal: null,
    roast: null,
    pageUrl: null,
  }
  expect(
    (
      await stranger.request.patch(`/api/reblooms/${first.brewableId}`, {
        data: details,
      })
    ).status(),
  ).toBe(403)
  expect(
    (
      await stranger.request.delete(`/api/reblooms/${first.brewableId}`)
    ).status(),
  ).toBe(403)

  // Owning one side is enough to merge.
  expect(
    (
      await stranger.request.post(`/api/reblooms/${theirs.brewableId}/merge`, {
        data: { intoId: second.brewableId },
      })
    ).status(),
  ).toBe(200)
  // The merged coffee's first recipe now hangs from the other's: one root.
  const merged = await (
    await page.request.get(`/api/reblooms/${second.brewableId}`)
  ).json()
  expect(merged.brewable.rootIterationId).toBe(second.iterationId)
  expect(
    merged.iterations.filter(
      (item: { baseId: string | null }) => item.baseId === null,
    ),
  ).toHaveLength(1)
  expect(
    merged.iterations.find(
      (item: { id: string }) => item.id === theirs.iterationId,
    ).baseId,
  ).toBe(second.iterationId)
  // With someone else's recipe in it, its owner can still correct its
  // details but can no longer delete it.
  expect(merged.editBlock).toBeNull()
  expect(merged.deleteBlock).toBe('others-depend')
  expect(
    (
      await page.request.patch(`/api/reblooms/${second.brewableId}`, {
        data: {
          ...details,
          name: `Owned coffee two ${number}`,
          origin: 'Peru',
        },
      })
    ).status(),
  ).toBe(200)
  expect(
    (await page.request.delete(`/api/reblooms/${second.brewableId}`)).status(),
  ).toBe(409)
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

test('crop a coffee photo: the photo is kept whole and shown cropped', async ({
  page,
  browser,
}) => {
  const number = unique()
  await page.request.post(`/api/dev/login?as=cropper${number}`)
  const made = await createRecipe(page.request, `Cropped ${number}`, {
    name: `Cropped coffee ${number}`,
  })
  // A 200×400 picture: a dark bag in the middle of a wide white margin.
  await page.goto('/')
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 200
    canvas.height = 400
    const context = canvas.getContext('2d')!
    context.fillStyle = '#fff'
    context.fillRect(0, 0, 200, 400)
    context.fillStyle = '#3a2a1a'
    context.fillRect(50, 100, 100, 200)
    return canvas.toDataURL('image/png').split(',')[1]!
  })
  const photo = await page.request.put(
    `/api/reblooms/${made.brewableId}/photo`,
    {
      headers: { 'Content-Type': 'image/png' },
      data: Buffer.from(png, 'base64'),
    },
  )
  expect(photo.ok()).toBe(true)
  const { photoUrl } = await photo.json()

  await page.goto(`/reblooms/${made.brewableId}`)
  await expect(page.getByTestId('brewable-photo')).not.toHaveAttribute(
    'data-cropped',
    'true',
  )
  await page.getByRole('button', { name: 'Edit details' }).click()
  await page.getByRole('button', { name: 'Crop photo' }).click()
  const cropper = page.getByRole('dialog', { name: 'Crop the photo' })
  const area = cropper.getByTestId('crop-area')
  await expect(area).toHaveAttribute('data-area', '0.000 0.000 1.000 1.000')
  // The bag is the middle half each way; trimming leaves a little room.
  await cropper.getByRole('button', { name: 'Trim the margins' }).click()
  await expect(area).toHaveAttribute('data-area', '0.240 0.240 0.520 0.520')
  // A corner moves with the arrow keys.
  await cropper
    .getByRole('button', { name: /^Top left corner/ })
    .press('ArrowRight')
  await expect(area).toHaveAttribute('data-area', '0.250 0.240 0.510 0.520')
  await cropper.getByRole('button', { name: 'Use this crop' }).click()
  await expect(cropper).toHaveCount(0)
  await expect(page.getByTestId('photo-preview')).toHaveAttribute(
    'data-cropped',
    'true',
  )
  await page.getByRole('button', { name: 'Save details' }).click()

  // Shown cropped on the coffee and on its recipes; the photo is the same.
  const shown = page.getByTestId('brewable-photo')
  await expect(shown).toHaveAttribute('data-cropped', 'true')
  await expect(shown.locator('img')).toHaveAttribute('src', photoUrl)
  const box = (await shown.boundingBox())!
  // 51% of 200 wide by 52% of 400 tall.
  expect(box.width / box.height).toBeCloseTo(102 / 208, 1)
  await page.goto(`/recipes/${made.iterationId}`)
  await expect(page.getByTestId('recipe-photo')).toHaveAttribute(
    'data-cropped',
    'true',
  )
  const saved = await (
    await page.request.get(`/api/reblooms/${made.brewableId}`)
  ).json()
  expect(saved.brewable.photoUrl).toBe(photoUrl)
  expect(saved.brewable.photoCrop).toMatchObject({ x: 0.25, y: 0.24 })
  expect((await page.request.get(photoUrl)).ok()).toBe(true)

  // The owner's browser also keeps the cropped part as its own image,
  // which is what a link preview of the coffee or its recipes shows.
  const previewed = async () =>
    (await (await page.request.get(`/api/reblooms/${made.brewableId}`)).json())
      .brewable.photoPreviewUrl as string | null
  await expect.poll(previewed).toMatch(/^\/api\/media\/reblooms\//)
  const previewUrl = (await previewed())!
  expect(previewUrl).not.toBe(photoUrl)
  const copy = await page.request.get(previewUrl)
  expect(copy.headers()['content-type']).toBe('image/jpeg')
  const shape = await page.evaluate(async (src) => {
    const bitmap = await createImageBitmap(await (await fetch(src)).blob())
    return [bitmap.width, bitmap.height]
  }, previewUrl)
  expect(shape).toEqual([102, 208])
  for (const path of [
    `/recipes/${made.iterationId}`,
    `/reblooms/${made.brewableId}`,
  ]) {
    expect(await (await page.request.get(path)).text()).toContain(
      `<meta property="og:image" content="https://rebloomify.com${previewUrl}"`,
    )
  }

  // Only the owner crops it, and only to something inside the photo.
  const crop = `/api/reblooms/${made.brewableId}/photo/crop`
  const stranger = await browser.newContext()
  expect(
    (await stranger.request.put(crop, { data: { crop: null } })).status(),
  ).toBe(401)
  await stranger.request.post(`/api/dev/login?as=noncropper${number}`)
  expect(
    (await stranger.request.put(crop, { data: { crop: null } })).status(),
  ).toBe(403)
  await stranger.close()
  expect(
    (
      await page.request.put(crop, {
        data: { crop: { x: 0.6, y: 0, width: 0.6, height: 1, aspect: 1 } },
      })
    ).status(),
  ).toBe(400)

  // Showing the whole photo again, then a new photo, which starts whole.
  await page.goto(`/reblooms/${made.brewableId}`)
  await page.getByRole('button', { name: 'Edit details' }).click()
  await page.getByRole('button', { name: 'Crop photo' }).click()
  await cropper.getByRole('button', { name: 'Show the whole photo' }).click()
  await cropper.getByRole('button', { name: 'Use this crop' }).click()
  await page.getByRole('button', { name: 'Save details' }).click()
  await expect(page.getByTestId('brewable-photo')).not.toHaveAttribute(
    'data-cropped',
    'true',
  )
  // The copy went with the crop, and previews show the whole photo again.
  expect(await previewed()).toBeNull()
  expect((await page.request.get(previewUrl)).status()).toBe(404)
  expect(
    await (await page.request.get(`/reblooms/${made.brewableId}`)).text(),
  ).toContain(
    `<meta property="og:image" content="https://rebloomify.com${photoUrl}"`,
  )
  expect(
    (
      await page.request.put(crop, {
        data: {
          crop: { x: 0.25, y: 0.25, width: 0.5, height: 0.5, aspect: 0.5 },
        },
      })
    ).ok(),
  ).toBe(true)
  await page.request.put(`/api/reblooms/${made.brewableId}/photo`, {
    headers: { 'Content-Type': 'image/png' },
    data: Buffer.from(png, 'base64'),
  })
  const replaced = await (
    await page.request.get(`/api/reblooms/${made.brewableId}`)
  ).json()
  expect(replaced.brewable.photoCrop).toBeNull()
})
