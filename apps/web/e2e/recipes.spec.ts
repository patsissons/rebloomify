import { expect, test, type APIRequestContext } from '@playwright/test'

// Recipe records come from e2e/fixtures/share-records.json through the dev
// server's fixture fetcher; nothing here calls xBloom.

async function entryId(request: APIRequestContext, title: string) {
  const page = await (
    await request.get(`/api/catalog?q=${encodeURIComponent(title)}`)
  ).json()
  const entry = (page.items as { id: number; title: string }[]).find(
    (item) => item.title === title,
  )
  if (!entry) throw new Error(`Fixture entry not found: ${title}`)
  return entry.id
}

const GUJI = 'Test Roasters Guji Natural'

test('saving, changing and favouriting recipes need an account', async ({
  request,
}) => {
  const id = await entryId(request, GUJI)

  expect((await request.get(`/api/catalog/${id}/recipe`)).status()).toBe(401)
  expect((await request.put(`/api/catalog/${id}/favourite`)).status()).toBe(401)
  expect((await request.post('/api/iterations', { data: {} })).status()).toBe(
    401,
  )
  expect(
    (await request.patch('/api/iterations/x', { data: {} })).status(),
  ).toBe(401)
  expect((await request.delete('/api/iterations/x')).status()).toBe(401)
  expect((await request.put('/api/iterations/x/favourite')).status()).toBe(401)
})

test('iterate on a catalogue recipe, publish it, edit it and iterate again', async ({
  page,
}) => {
  await page.request.post('/api/dev/login')
  // Start with no xBloom hub account connected, whatever an earlier run of
  // this test left behind.
  await page.request.delete('/api/hub/connect')
  await page.goto(`/?author=official&q=${encodeURIComponent(GUJI)}`)
  const card = page.getByTestId('recipe-card').filter({ hasText: GUJI })

  await card.getByRole('link', { name: 'Remix', exact: true }).click()

  // The editor opens on the recipe as published.
  await expect(
    page.getByRole('heading', { name: new RegExp(`^New iteration: .*Guji`) }),
  ).toBeVisible()
  await expect(page.getByLabel('Dose (g)')).toHaveValue('15')
  await expect(page.getByLabel('Grind', { exact: true })).toHaveValue('55')
  await expect(page.getByText('No differences.')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Save iteration' }),
  ).toBeDisabled()
  // The coffee is the one the recipe is for: there is nothing to fill in.
  await expect(page.getByLabel('Roaster', { exact: true })).toHaveCount(0)

  await page.getByLabel('Grind', { exact: true }).fill('52')
  // Pick the second pour on the timeline, then edit it.
  await page.getByRole('tab', { name: /^Pour 2:/ }).click()
  await page
    .getByRole('group', { name: 'Pour 2' })
    .getByLabel('Temperature (°C)')
    .fill('94')
  const changes = page.getByRole('list', { name: 'Changes' })
  await expect(changes).toContainText('Grind55 → 52')
  await expect(changes).toContainText('Pour 2 temperature92 °C → 94 °C')

  await page.getByLabel('Recipe name').fill('Guji, finer and hotter')
  await page.getByLabel('Notes on this iteration').fill('Tasted thin at 55.')
  await page.getByRole('button', { name: 'Save iteration' }).click()

  // The new recipe has a page of its own, showing what it was based on
  // and the diff against it.
  await expect(page).toHaveURL(/\/recipes\/[^/]+$/)
  const recipeUrl = page.url()
  await expect(
    page.getByRole('heading', { name: 'Guji, finer and hotter' }),
  ).toBeVisible()
  await expect(page.getByTestId('iteration-author')).toContainText(
    'by Test Brewer',
  )
  await expect(page.getByTestId('description')).toHaveText('Tasted thin at 55.')
  const lineage = page.getByRole('list', { name: 'Lineage' })
  await expect(lineage.getByRole('listitem')).toHaveCount(2)
  await expect(lineage).toContainText('Original recipe')
  await expect(lineage).toContainText('Iteration 2: Guji, finer and hotter')
  await expect(page.getByRole('list', { name: 'Changes' })).toContainText(
    'Grind55 → 52',
  )

  // Publish to xBloom: a link to a different recipe is caught…
  await page.getByRole('button', { name: 'Publish to xBloom' }).click()
  const publish = page.getByRole('dialog', { name: 'Publish to xBloom' })
  await publish
    .getByLabel('xBloom share link')
    .fill('https://share-h5.xbloom.com/?id=TESTAAAA%3D%3D')
  await publish.getByRole('button', { name: 'Check and link' }).click()
  await expect(publish.getByRole('alert')).toContainText(
    'not the same as this iteration',
  )
  await expect(publish.getByRole('alert')).toContainText('Grind52 → 55')
  // …something that is not a share link is refused…
  await publish.getByLabel('xBloom share link').fill('https://example.com/x')
  await publish.getByRole('button', { name: 'Check and link' }).click()
  await expect(publish.getByRole('alert')).toContainText(
    'not an xBloom share link',
  )
  // …and the matching recipe links.
  await publish
    .getByLabel('xBloom share link')
    .fill('https://share-h5.xbloom.com/?id=TESTPUB1%3D%3D')
  await publish.getByRole('button', { name: 'Check and link' }).click()
  await expect(
    publish.getByText('Linked. The xBloom recipe matches'),
  ).toBeVisible()
  await expect(
    publish.getByRole('link', { name: /Open the hub’s Share Recipe page/ }),
  ).toHaveAttribute('href', 'https://collective.xbloom.com/share')
  // Step 3 can be done for you: connect an xBloom account by QR code (the
  // stand-in hub approves it), fill in the bean details and submit.
  const hub = publish.getByRole('group', {
    name: 'Share with your xBloom account',
  })
  await hub.getByRole('button', { name: 'Connect your xBloom account' }).click()
  await expect(
    hub.getByRole('img', { name: 'xBloom app login code' }),
  ).toBeVisible()
  await expect(hub.getByText('Connected to xBloom as Hub Tester.')).toBeVisible(
    {
      timeout: 15_000,
    },
  )
  const form = hub.getByRole('form', { name: 'Share on the xBloom hub' })
  const send = form.getByRole('button', { name: 'Share on the xBloom hub' })
  await expect(form.getByLabel('Recipe name on the hub')).toHaveValue(
    'Guji, finer and hotter',
  )
  await expect(send).toBeDisabled()
  await form.getByLabel('Coffee type').selectOption({ label: 'Single Origin' })
  await form
    .getByLabel('Origin', { exact: true })
    .selectOption({ label: 'Ethiopia' })
  await form.getByLabel('Variety').selectOption({ label: 'Heirloom' })
  await form.getByLabel('Processing method').selectOption({ label: 'Natural' })
  await form.getByLabel('Roast level').selectOption({ label: 'Light Roast' })
  await form.getByLabel('Filter flavours').fill('blue')
  await form.getByRole('button', { name: 'Blueberry' }).click()
  await send.click()
  await expect(hub.getByRole('status')).toContainText(
    'Sent to the xBloom Recipe Hub',
  )
  const shares = await (await page.request.get('/api/dev/hub-shares')).json()
  expect(shares.at(-1)).toMatchObject({
    shareLink: 'https://share-h5.xbloom.com/?id=TESTPUB1%3D%3D',
    recipeName: 'Guji, finer and hotter',
    originIdList: ['5'],
    flavorIdList: ['70'],
    roast: 1,
  })

  await page.keyboard.press('Escape')
  await expect(
    page.getByRole('link', { name: /Open in the xBloom app/ }),
  ).toHaveAttribute('href', 'https://share-h5.xbloom.com/?id=TESTPUB1%3D%3D')

  // Nobody else depends on it yet, so it can be changed in place.
  await page.getByRole('link', { name: 'Edit', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: /^Edit: Guji, finer and hotter/ }),
  ).toBeVisible()
  await expect(page.getByLabel('Recipe name')).toHaveValue(
    'Guji, finer and hotter',
  )
  await page.getByLabel('Dose (g)').fill('16')
  // 16 g at 1:16 wants 256 ml, but the pours still total 240 ml.
  await expect(page.getByRole('status')).toContainText(
    'The pours add up to 240 ml',
  )
  await page.getByRole('button', { name: 'Add pour' }).click()
  // Still unbalanced, and the new pour gets a pause the app does not offer:
  // both are pointed out, but saving is allowed.
  await page
    .getByRole('group', { name: 'Pour 4' })
    .getByLabel('Pause after (s)')
    .fill('75')
  const compatibility = page.getByRole('note', { name: 'xBloom compatibility' })
  await expect(compatibility).toContainText(
    'Pours do not add up to dose × ratio',
  )
  await expect(compatibility).toContainText('Pour 4 pause 75 s (0–59 s)')
  await page
    .getByRole('group', { name: 'Pour 4' })
    .getByLabel('Pause after (s)')
    .fill('10')
  await expect(compatibility).not.toContainText('Pour 4 pause')
  await page.getByRole('button', { name: 'Save changes' }).click()

  // The same recipe, changed: still two in the lineage.
  await expect(page).toHaveURL(recipeUrl)
  await expect(lineage.getByRole('listitem')).toHaveCount(2)
  const diff = page.getByRole('list', { name: 'Changes' })
  await expect(diff).toContainText('Dose15 g → 16 g')
  await expect(diff).toContainText('Pour 4added')
  await expect(diff).toContainText('Grind55 → 52')

  // Iterating on it starts a new recipe based on it.
  await page.getByRole('link', { name: 'Iterate on this recipe' }).click()
  await expect(
    page.getByRole('heading', {
      name: /^New iteration: Guji, finer and hotter/,
    }),
  ).toBeVisible()
  await page.getByLabel('Grind', { exact: true }).fill('50')
  await page.getByRole('button', { name: 'Save iteration' }).click()
  await expect(page).toHaveURL(/\/recipes\/[^/]+$/)
  expect(page.url()).not.toBe(recipeUrl)
  await expect(lineage.getByRole('listitem')).toHaveCount(3)
  // Compared with what it was based on by default…
  await expect(diff).toContainText('Grind52 → 50')
  await expect(diff).not.toContainText('Dose')
  // …or with anything further up its lineage.
  const compareWith = page.getByLabel('Compare with')
  await compareWith.selectOption(
    (await compareWith
      .locator('option', { hasText: /^Original recipe/ })
      .getAttribute('value'))!,
  )
  await expect(diff).toContainText('Grind55 → 50')
  await expect(diff).toContainText('Dose15 g → 16 g')
  // The recipe it was based on lists it.
  await lineage.getByRole('link', { name: /Guji, finer and hotter/ }).click()
  await expect(page).toHaveURL(recipeUrl)
  await expect(
    page.getByRole('list', { name: 'Based on this' }).getByRole('listitem'),
  ).toHaveCount(1)

  // Both are listed under the user's recipes.
  await page.goto('/me')
  await expect(
    page.getByRole('link', { name: /Guji, finer and hotter/ }).first(),
  ).toBeVisible()

  // The catalogue card counts what comes from the recipe and links to it:
  // the published recipe plus the two just saved (and any from other runs).
  await page.goto(`/?author=official&q=${encodeURIComponent(GUJI)}`)
  const history = page
    .getByTestId('recipe-card')
    .filter({ hasText: GUJI })
    .getByRole('link', { name: /iterations: view history and remixes/ })
  expect(Number(await history.textContent())).toBeGreaterThanOrEqual(3)
  await history.click()
  await expect(page.getByRole('heading', { name: GUJI })).toBeVisible()
  await expect(page.getByTestId('iteration-author')).toContainText(
    'by Test Roasters',
  )
  await expect(
    page.getByRole('link', { name: 'Guji, finer and hotter' }).first(),
  ).toBeVisible()
  // A recipe from xBloom is not offered publishing or editing.
  await expect(
    page.getByRole('button', { name: 'Publish to xBloom' }),
  ).toHaveCount(0)
  await expect(
    page.getByRole('link', { name: 'Edit', exact: true }),
  ).toHaveCount(0)
})

test('favourites are remembered and listed', async ({ page }) => {
  await page.request.post('/api/dev/login?as=fan')
  // Start without it as a favourite, whatever an earlier run left behind.
  // A favourite is of the recipe the card stands for, once that is stored.
  const stored = async () =>
    (
      await (
        await page.request.get(
          `/api/catalog?author=official&q=${encodeURIComponent(GUJI)}`,
        )
      ).json()
    ).items[0].iterationId as string | null
  const earlier = await stored()
  if (earlier) {
    await page.request.delete(`/api/iterations/${earlier}/favourite`)
  }

  await page.goto(`/?author=official&q=${encodeURIComponent(GUJI)}`)
  const card = page.getByTestId('recipe-card').filter({ hasText: GUJI })
  const count = card.getByTestId('favourite-count')
  const before = Number(await count.textContent())
  await card.getByRole('button', { name: 'Add to favourites' }).click()
  await expect(
    card.getByRole('button', { name: 'Remove from favourites' }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(count).toHaveText(String(before + 1))
  // The hub's like count is shown separately, as approximate.
  await expect(card.getByTestId('source-likes')).toHaveText(
    ' · ~420 likes there',
  )

  await page.reload()
  await expect(
    card.getByRole('button', { name: 'Remove from favourites' }),
  ).toBeVisible()
  await expect(count).toHaveText(String(before + 1))

  // It is the stored recipe that is the favourite: listed on your own page
  // and on your public profile, and marked on the recipe's own page.
  const iterationId = await stored()
  expect(iterationId).toBeTruthy()
  const { user } = await (await page.request.get('/api/auth/me')).json()
  for (const path of ['/me', `/users/${user.id}`]) {
    await page.goto(path)
    await expect(
      page
        .getByRole('region', { name: 'Favourite recipes' })
        .locator(`a[href="/recipes/${iterationId}"]`),
    ).toBeVisible()
  }
  await page.goto(`/recipes/${iterationId}`)
  await expect(
    page.getByRole('button', { name: 'Remove this iteration from favourites' }),
  ).toBeVisible()

  // Taking it back from the card takes it off the recipe too.
  await page.goto(`/?author=official&q=${encodeURIComponent(GUJI)}`)
  await card.getByRole('button', { name: 'Remove from favourites' }).click()
  await expect(count).toHaveText(String(before))
  await page.goto('/me')
  await expect(
    page
      .getByRole('region', { name: 'Favourite recipes' })
      .locator(`a[href="/recipes/${iterationId}"]`),
  ).toHaveCount(0)
})

test('write a recipe from scratch, iterate on it, and favourite one exact iteration', async ({
  page,
}) => {
  await page.request.post('/api/dev/login?as=author')
  await page.goto('/')
  await page.getByRole('link', { name: 'New recipe' }).click()

  // A new recipe starts from sensible defaults. It needs to say which
  // coffee it is for; its own name is optional.
  await expect(page.getByRole('heading', { name: 'New recipe' })).toBeVisible()
  await expect(page.getByLabel('Dose (g)')).toHaveValue('15')
  await expect(page.getByText('Your changes')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Save recipe' })).toBeDisabled()
  await expect(
    page.getByText('Fill in the coffee’s name to save.'),
  ).toBeVisible()
  await page.getByRole('radio', { name: 'xPod' }).click()
  const number = Date.now()
  const coffee = `Scratch coffee ${number}`
  await page.getByLabel('Coffee', { exact: true }).fill(coffee)
  await page.getByLabel('Roaster', { exact: true }).fill('Home Roaster')
  await page.getByLabel('Growing region').fill('Huila, Colombia')
  await page
    .getByLabel('Notes on this iteration')
    .fill('Sweet and clean.\nGreat iced.')
  await page.getByRole('button', { name: 'Save recipe' }).click()

  // It is the coffee's first recipe, by the author, with no name of its own.
  await expect(page).toHaveURL(/\/recipes\/[^/]+$/)
  const firstUrl = page.url()
  await expect(
    page.getByRole('heading', { name: 'Original recipe' }),
  ).toBeVisible()
  await expect(page.getByText('First recipe for this coffee')).toBeVisible()

  // It has a short code, and buttons to share its short address.
  const shown = (await page.getByTestId('recipe-code').textContent()) ?? ''
  expect(shown).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/)
  const code = shown.replace('-', '')
  const shortUrl = `${new URL(firstUrl).origin}/r/${code}`
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const stack = page.getByTestId('share-stack')
  await stack.getByRole('button', { name: 'Copy link to this recipe' }).click()
  await expect(stack.getByRole('status')).toHaveText('Link copied')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    shortUrl,
  )
  await stack.getByRole('button', { name: 'QR code for this recipe' }).click()
  const qr = page.getByRole('dialog')
  await expect(qr.getByTestId('share-url')).toHaveText(shortUrl)
  await expect(qr.getByRole('img')).toBeVisible()
  await page.keyboard.press('Escape')
  // The short address, typed in lower case with its hyphen, opens it.
  await page.goto(`/r/${shown.toLowerCase()}`)
  await expect(
    page.getByRole('heading', { name: 'Original recipe' }),
  ).toBeVisible()
  await expect(page.getByTestId('recipe-code')).toHaveText(shown)
  await page.goto(firstUrl)
  await expect(page.getByTestId('description')).toHaveText(
    'Sweet and clean.\nGreat iced.',
  )
  await expect(page.getByTestId('iteration-author')).toContainText(
    'by Test author',
  )
  await expect(page.getByTestId('coffee-link')).toHaveText(
    `Home Roaster · ${coffee}`,
  )
  await expect(page.getByText('Roasted by Home Roaster')).toBeVisible()
  await expect(page.getByText('Huila, Colombia')).toBeVisible()
  await expect(page.getByText('xPod').first()).toBeVisible()
  await expect(page.getByRole('list', { name: 'Lineage' })).toContainText(
    'Original recipe',
  )

  // A second recipe based on it, with a name, then favourite the first.
  await page.getByRole('link', { name: 'Iterate on this recipe' }).click()
  await page.getByLabel('Grind', { exact: true }).fill('50')
  await page.getByLabel('Recipe name').fill('Finer')
  await page.getByRole('button', { name: 'Save iteration' }).click()
  await expect(page.getByRole('heading', { name: 'Finer' })).toBeVisible()
  await expect(page.getByText('First recipe for this coffee')).toHaveCount(0)
  await page
    .getByRole('list', { name: 'Lineage' })
    .getByRole('link', { name: /Original recipe/ })
    .click()
  await expect(page).toHaveURL(firstUrl)
  const heart = page.getByRole('button', {
    name: 'Add this iteration to favourites',
  })
  await expect(page.getByTestId('iteration-favourite-count')).toHaveText('0')
  await heart.click()
  await expect(page.getByTestId('iteration-favourite-count')).toHaveText('1')
  await expect(
    page.getByRole('button', { name: 'Remove this iteration from favourites' }),
  ).toHaveAttribute('aria-pressed', 'true')

  // The second one is not a favourite; the choice is per iteration.
  await page
    .getByRole('list', { name: 'Based on this' })
    .getByRole('link', { name: 'Finer' })
    .click()
  await expect(
    page.getByRole('button', { name: 'Add this iteration to favourites' }),
  ).toBeVisible()
  await expect(page.getByTestId('iteration-favourite-count')).toHaveText('0')

  // It is listed on the user's page and links straight to that iteration.
  await page.goto('/me')
  await page
    .getByRole('region', { name: 'Favourite recipes' })
    .getByRole('link', {
      name: `Original recipe for Home Roaster · ${coffee}`,
    })
    .click()
  await expect(page).toHaveURL(firstUrl)
  await expect(
    page.getByRole('button', { name: 'Remove this iteration from favourites' }),
  ).toBeVisible()

  expect(
    (
      await page.request.put('/api/iterations/does-not-exist/favourite')
    ).status(),
  ).toBe(404)
  // A recipe for no coffee in particular is refused.
  const nameless = await page.request.post('/api/iterations', {
    data: {
      recipe: (
        await (
          await page.request.get(
            firstUrl.replace('/recipes/', '/api/iterations/'),
          )
        ).json()
      ).iteration.recipe,
    },
  })
  expect(nameless.status()).toBe(400)
  expect((await nameless.json()).error).toBe('coffee-required')
})

test('a community recipe that names an official recipe is based on it', async ({
  page,
}) => {
  await page.request.post('/api/dev/login')
  const id = await entryId(page.request, 'Home dial-in: Kenya AA')

  // Saving a recipe based on it is what stores the community recipe; it
  // arrives based on the official recipe it names, in that one's coffee.
  const preview = await (
    await page.request.get(`/api/catalog/${id}/recipe`)
  ).json()
  const saved = await page.request.post('/api/iterations', {
    data: { fromEntryId: id, name: 'Kenya, my way', recipe: preview.recipe },
  })
  expect(saved.status()).toBe(201)
  const mine = await (
    await page.request.get(
      `/api/iterations/${(await saved.json()).iterationId}`,
    )
  ).json()
  const community = mine.lineage.at(-2)
  expect(mine.lineage.at(-1).name).toBe('Kenya, my way')
  expect(community.authorName).toBe('Sam')
  expect(community.imported).toBe(true)
  expect(community.name).toBe('Home dial-in: Kenya AA')
  expect(community.brewableId).toBe(mine.iteration.brewableId)
  // A database that held this recipe before recipes stood on their own
  // may have it filed under a coffee of its own; a clean one (E2E_CLEAN)
  // must have it based on the official recipe.
  const official = mine.lineage.at(-3)
  if (official || process.env.E2E_CLEAN) {
    expect(official.name).toBe(GUJI)
    expect(community.baseId).toBe(official.id)
    // All three are recipes for the same coffee.
    expect(official.brewableId).toBe(mine.iteration.brewableId)
  }

  // Basing another on it reuses the stored recipe rather than storing it
  // again.
  const again = await (
    await page.request.get(`/api/catalog/${id}/recipe`)
  ).json()
  expect(again.existing.iterationId).toBe(community.id)

  // Its page says where it came from.
  await page.goto(`/recipes/${community.id}`)
  await expect(
    page.getByRole('heading', { name: 'Home dial-in: Kenya AA' }),
  ).toBeVisible()
  await expect(page.getByText('As published on xBloom').first()).toBeVisible()
  if (official) {
    await expect(page.getByRole('list', { name: 'Lineage' })).toContainText(
      GUJI,
    )
  }
})

test('recipes that cannot be loaded say why', async ({ page }) => {
  await page.request.post('/api/dev/login')

  await page.goto('/?author=official&q=Huila')
  await page.getByRole('link', { name: 'Remix', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('without its pours')

  await page.goto('/?author=official&q=House+Espresso')
  await page.getByRole('link', { name: 'Remix', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('xBloom did not respond')
})

test('only its owner can change a recipe, until others depend on it; recipes are validated', async ({
  browser,
}) => {
  const owner = await browser.newContext()
  await owner.request.post(`/api/dev/login?as=owner${Date.now()}`)
  const id = await entryId(owner.request, GUJI)
  const preview = await (
    await owner.request.get(`/api/catalog/${id}/recipe`)
  ).json()
  const created = await owner.request.post('/api/iterations', {
    data: { fromEntryId: id, name: 'Owner only', recipe: preview.recipe },
  })
  expect(created.status()).toBe(201)
  const { iterationId } = await created.json()
  const detail = await (
    await owner.request.get(`/api/iterations/${iterationId}`)
  ).json()
  expect(detail.editBlock).toBeNull()
  expect(detail.deleteBlock).toBeNull()
  const upstream = detail.lineage.at(-2) as { id: string }
  // A body naming two origins is rejected.
  expect(
    (
      await owner.request.post('/api/iterations', {
        data: { recipe: preview.recipe, fromEntryId: id, baseId: 'anything' },
      })
    ).status(),
  ).toBe(400)

  const other = await browser.newContext()
  await other.request.post(`/api/dev/login?as=intruder${Date.now()}`)
  const change = { data: { recipe: preview.recipe, message: 'mine now' } }
  // Nobody else can change it, or delete it.
  expect(
    (
      await other.request.patch(`/api/iterations/${iterationId}`, change)
    ).status(),
  ).toBe(403)
  expect(
    (await other.request.delete(`/api/iterations/${iterationId}`)).status(),
  ).toBe(403)
  // Nobody changes a recipe that came from xBloom: not someone who does
  // not own it (403), and not the person who stored it (409).
  expect([403, 409]).toContain(
    (
      await owner.request.patch(`/api/iterations/${upstream.id}`, change)
    ).status(),
  )

  // Nor can anyone else link the owner's iteration to an xBloom recipe.
  expect(
    (
      await other.request.post(`/api/iterations/${iterationId}/publish`, {
        data: { shareUrl: 'https://share-h5.xbloom.com/?id=TESTAAAA%3D%3D' },
      })
    ).status(),
  ).toBe(403)

  // Hub sharing: needs an account, the owner, a linked recipe and a
  // connected hub account, in that order.
  const share = (context: typeof owner) =>
    context.request.post(`/api/iterations/${iterationId}/hub-share`, {
      data: {
        recipeName: 'x',
        coffeeTypeId: '95',
        originIds: ['5'],
        varietalIds: ['30'],
        processIds: ['86'],
        flavorIds: ['70'],
        roast: 1,
      },
    })
  expect((await share(other)).status()).toBe(403)
  const notLinked = await share(owner)
  expect(notLinked.status()).toBe(409)
  expect((await notLinked.json()).error).toBe('not-linked')
  expect(
    (
      await owner.request.post(`/api/iterations/${iterationId}/hub-share`, {
        data: {},
      })
    ).status(),
  ).toBe(400)
  expect((await owner.request.get('/api/hub/connection')).ok()).toBe(true)

  // The owner can change it in place, as long as the recipe is valid.
  const invalid = await owner.request.patch(`/api/iterations/${iterationId}`, {
    data: { recipe: { ...preview.recipe, pours: [] } },
  })
  expect(invalid.status()).toBe(400)
  expect(
    (
      await owner.request.patch(`/api/iterations/${iterationId}`, change)
    ).status(),
  ).toBe(200)
  expect(
    (await (await owner.request.get(`/api/iterations/${iterationId}`)).json())
      .iteration.message,
  ).toBe('mine now')

  // Anyone can base a recipe of their own on it. Once someone has, the
  // owner can no longer change or delete it.
  const based = await other.request.post('/api/iterations', {
    data: { baseId: iterationId, recipe: preview.recipe },
  })
  expect(based.status()).toBe(201)
  const locked = await owner.request.patch(
    `/api/iterations/${iterationId}`,
    change,
  )
  expect(locked.status()).toBe(409)
  expect((await locked.json()).error).toBe('others-depend')
  expect(
    (await owner.request.delete(`/api/iterations/${iterationId}`)).status(),
  ).toBe(409)
  const after = await (
    await owner.request.get(`/api/iterations/${iterationId}`)
  ).json()
  expect(after.editBlock).toBe('others-depend')
  expect(after.deleteBlock).toBe('others-depend')
  expect(after.children).toHaveLength(1)
  // The page says so, and no longer offers Edit or Delete.
  const page = await owner.newPage()
  await page.goto(`/recipes/${iterationId}`)
  await expect(page.getByTestId('locked-note')).toContainText(
    'This recipe can no longer be changed or deleted. Someone else has brewed it or based a recipe on it',
  )
  await expect(
    page.getByRole('link', { name: 'Edit', exact: true }),
  ).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Delete', exact: true }),
  ).toHaveCount(0)
  await page.goto(`/edit/${iterationId}`)
  await expect(page.getByRole('alert')).toContainText(
    'This recipe cannot be changed.',
  )
  await expect(
    page.getByRole('link', { name: 'Base a new recipe on it' }),
  ).toHaveAttribute('href', `/remix/${iterationId}`)

  // Removing what depends on it frees it again.
  expect(
    (
      await other.request.delete(
        `/api/iterations/${(await based.json()).iterationId}`,
      )
    ).status(),
  ).toBe(200)
  expect(
    (await owner.request.delete(`/api/iterations/${iterationId}`)).status(),
  ).toBe(200)

  await owner.close()
  await other.close()
})

test('opening a recipe in the editor stores nothing until it is saved', async ({
  page,
}) => {
  await page.request.post('/api/dev/login')
  const title = 'Look, do not save'
  const stored = async () => {
    const result = await (
      await page.request.get(
        `/api/catalog?author=official&q=${encodeURIComponent(title)}`,
      )
    ).json()
    const { iterationId, iterations } = result.items[0]
    return { iterationId, iterations }
  }

  await page.goto(`/?author=official&q=${encodeURIComponent(title)}`)
  await page.getByRole('link', { name: 'Remix', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: `New iteration: ${title}` }),
  ).toBeVisible()
  await expect(page.getByText('as published on xBloom')).toBeVisible()
  // Edit something, then walk away without saving.
  await page.getByLabel('Grind', { exact: true }).fill('40')
  await expect(page.getByRole('list', { name: 'Changes' })).toContainText(
    'Grind55 → 40',
  )
  // Undo takes the edit back; Reset returns to the original, and can itself
  // be undone.
  const undo = page.getByRole('button', { name: 'Undo' })
  const reset = page.getByRole('button', { name: 'Reset' })
  const grind = page.getByLabel('Grind', { exact: true })
  await undo.click()
  await expect(grind).toHaveValue('55')
  await expect(undo).toBeDisabled()
  await expect(reset).toBeDisabled()
  await grind.fill('40')
  await page.getByRole('button', { name: 'Increase dose' }).click()
  await reset.click()
  await expect(page.getByText('No differences.')).toBeVisible()
  await undo.click()
  await expect(grind).toHaveValue('40')
  await expect(page.getByLabel('Dose (g)')).toHaveValue('15.5')
  await page.goto('/')

  // Nothing was stored for the recipe.
  // (The recipe itself counts as one.)
  expect(await stored()).toEqual({ iterationId: null, iterations: 1 })
})

test('fill in the coffee details from a photo of the bag', async ({ page }) => {
  await page.request.post('/api/dev/login?as=scanner')
  await page.request.delete('/api/ai/connect')

  // Not connected yet: the form points at Settings, and scanning is refused.
  await page.goto('/new')
  await expect(
    page.getByRole('link', { name: 'Set up an AI connection' }),
  ).toHaveAttribute('href', '/settings#ai')
  const refused = await page.request.post('/api/ai/scan-label', {
    data: { image: 'data:image/jpeg;base64,AAAA' },
  })
  expect(refused.status()).toBe(409)

  // Connect with OpenRouter from Settings: the start redirects to OpenRouter
  // with a PKCE challenge, and the callback (answered by the stand-in)
  // stores the key and returns to Settings.
  await page.goto('/settings')
  const card = page.getByRole('listitem', { name: 'OpenRouter' })
  await expect(card.getByTestId('ai-status')).toHaveText('Not connected')
  await expect(
    card.getByRole('link', { name: 'Connect with OpenRouter' }),
  ).toHaveAttribute('href', '/api/ai/connect/openrouter?return_to=%2Fsettings')
  const start = await page.request.get(
    '/api/ai/connect/openrouter?return_to=/settings',
    { maxRedirects: 0 },
  )
  expect(start.status()).toBe(302)
  const approval = new URL(start.headers()['location']!)
  expect(approval.origin + approval.pathname).toBe('https://openrouter.ai/auth')
  expect(approval.searchParams.get('code_challenge_method')).toBe('S256')
  expect(approval.searchParams.get('callback_url')).toBe(
    'http://localhost:5173/api/ai/callback',
  )
  await page.goto('/api/ai/callback?code=dev-code')
  await expect(page).toHaveURL(/\/settings\?ai=connected$/)
  await expect(card.getByTestId('ai-status')).toHaveText('Connected')

  // Scan: only what the label shows is filled in; the rest is left alone.
  await page.goto('/new')
  await page.getByLabel('Variety').fill('Typed by hand')
  await page
    .getByLabel('Photo of the coffee bag')
    .setInputFiles('e2e/fixtures/bag.png')
  await expect(page.getByRole('img', { name: 'The coffee bag' })).toBeVisible()
  await page
    .getByRole('button', { name: 'Fill in details from the photo' })
    .click()
  await expect(page.getByRole('status')).toContainText(
    'Filled in from the photo',
  )
  await expect(page.getByLabel('Coffee', { exact: true })).toHaveValue(
    'La Esperanza Lot 12',
  )
  await expect(page.getByLabel('Roaster', { exact: true })).toHaveValue(
    'Bright Side Roasters',
  )
  await expect(page.getByLabel('Roaster location')).toHaveValue(
    'Leeds, United Kingdom',
  )
  await expect(page.getByLabel('Growing region')).toHaveValue('Huila, Colombia')
  await expect(page.getByLabel('Process')).toHaveValue('Washed')
  await expect(page.getByLabel('Variety')).toHaveValue('Typed by hand')
  // The roast shown on the bag sets the roast (3 is Medium).
  await expect(page.getByLabel('Roast', { exact: true })).toHaveValue('3')

  // The scanned details are saved with the coffee the recipe is for. (A
  // name of its own, so the coffee is new and belongs to this person.)
  const scanned = `Scanned coffee ${Date.now()}`
  await page.getByLabel('Coffee', { exact: true }).fill(scanned)
  await page.getByRole('button', { name: 'Save recipe' }).click()
  await expect(page.getByTestId('roaster')).toHaveText(
    'Roasted by Bright Side Roasters · Leeds, United Kingdom',
  )
  await expect(page.getByText('Huila, Colombia · Washed')).toBeVisible()

  // The photo was saved with the coffee and is served as an image.
  const saved = page.getByTestId('recipe-photo')
  await expect(saved).toBeVisible()
  const photoUrl = (await saved.getAttribute('src'))!
  expect(photoUrl).toMatch(/^\/api\/media\/reblooms\/.+\.jpg$/)
  const served = await page.request.get(photoUrl)
  expect(served.ok()).toBe(true)
  expect(served.headers()['content-type']).toBe('image/jpeg')
  expect(served.headers()['cache-control']).toContain('immutable')

  // Only the coffee's owner can change it, and only real images are
  // accepted.
  const iterationId = new URL(page.url()).pathname.split('/').pop()!
  const { brewable } = await (
    await page.request.get(`/api/iterations/${iterationId}`)
  ).json()
  expect(brewable).toMatchObject({ name: scanned, roast: 3, photoUrl })
  const upload = (context: typeof page, body: Buffer) =>
    context.request.put(`/api/reblooms/${brewable.id}/photo`, {
      headers: { 'Content-Type': 'image/jpeg' },
      data: body,
    })
  expect((await upload(page, Buffer.from('<svg onload="x"/>'))).status()).toBe(
    415,
  )
  expect((await upload(page, Buffer.alloc(2_100_000, 0xff))).status()).toBe(413)
  const stranger = await page.context().browser()!.newContext()
  const strangerPage = await stranger.newPage()
  await strangerPage.request.post('/api/dev/login?as=stranger')
  expect(
    (
      await upload(strangerPage, Buffer.from([0xff, 0xd8, 0xff, 0xe0]))
    ).status(),
  ).toBe(403)
  expect(
    (
      await strangerPage.request.delete(`/api/reblooms/${brewable.id}/photo`)
    ).status(),
  ).toBe(403)
  await stranger.close()

  // The owner can remove it from the coffee's Edit details; the old file
  // is gone too.
  await page.getByTestId('coffee-link').click()
  await expect(page.getByTestId('brewable-photo')).toBeVisible()
  await page.getByRole('button', { name: 'Edit details' }).click()
  const details = page.getByRole('dialog', { name: 'Edit this coffee' })
  await expect(
    details.getByRole('img', { name: 'The coffee bag' }),
  ).toBeVisible()
  await details.getByRole('button', { name: 'Remove photo' }).click()
  await details.getByRole('button', { name: 'Save details' }).click()
  await expect(page.getByTestId('brewable-photo')).toHaveCount(0)
  expect((await page.request.get(photoUrl)).status()).toBe(404)

  // A bad image is rejected, and a callback with no pending connect fails.
  expect(
    (
      await page.request.post('/api/ai/scan-label', {
        data: { image: 'https://example.com/bag.jpg' },
      })
    ).status(),
  ).toBe(400)
  await page.context().clearCookies({ name: 'rb_ai_connect' })
  await page.goto('/api/ai/callback?code=dev-code')
  await expect(page.getByRole('alert')).toContainText(
    'Connecting did not complete',
  )
})

test('settings: connect an AI provider by pasting a key, and disconnect', async ({
  page,
}) => {
  // Signed out, settings ask you to sign in.
  await page.goto('/settings')
  await expect(page.getByText('Sign in to manage your settings.')).toBeVisible()

  await page.request.post('/api/dev/login?as=keyholder')
  await page.request.delete('/api/ai/connect')
  await page.goto('/')
  await page.getByTestId('account-menu').click()
  await page.getByRole('menuitem', { name: 'Settings' }).click()
  await expect(
    page.getByRole('heading', { name: 'AI connections' }),
  ).toBeVisible()
  const card = page.getByRole('listitem', { name: 'OpenRouter' })
  const key = card.getByLabel('Or paste an existing API key')
  const save = card.getByRole('button', { name: 'Save key' })

  // The key field hides what is typed, and a wrong key is refused.
  await expect(key).toHaveAttribute('type', 'password')
  await key.fill('sk-or-not-a-real-key')
  await save.click()
  await expect(card.getByRole('alert')).toContainText('was not accepted')
  await expect(card.getByTestId('ai-status')).toHaveText('Not connected')

  // If the provider cannot be asked, the key is not called invalid.
  await key.fill('outage-key')
  await save.click()
  await expect(card.getByRole('alert')).toContainText('could not be checked')

  // A working key connects, and is never shown again.
  await key.fill('dev-openrouter-key')
  await save.click()
  await expect(card.getByTestId('ai-status')).toHaveText('Connected')
  await expect(key).toHaveCount(0)
  expect(
    await (await page.request.get('/api/ai/connection')).json(),
  ).toMatchObject({
    connected: true,
    provider: 'openrouter',
  })
  await page.reload()
  await expect(card.getByTestId('ai-status')).toHaveText('Connected')

  await card.getByRole('button', { name: 'Disconnect OpenRouter' }).click()
  await expect(card.getByTestId('ai-status')).toHaveText('Not connected')

  // The xBloom hub account can be connected here ahead of time, with the
  // same QR code as in the publish dialog (approved by the stand-in hub).
  await page.request.delete('/api/hub/connect')
  await page.reload()
  const hub = page.getByRole('region', { name: 'xBloom account' })
  // Both connections say how the credential is kept.
  await expect(hub.getByTestId('stored-safely')).toContainText(
    'Your xBloom sign-in token is never stored in plain text',
  )
  await expect(
    page
      .getByRole('region', { name: 'AI connections' })
      .getByTestId('stored-safely'),
  ).toContainText('Your OpenRouter key is never stored in plain text')
  await expect(hub.getByTestId('hub-status')).toHaveText('Not connected.')
  await hub.getByRole('button', { name: 'Connect your xBloom account' }).click()
  await expect(
    hub.getByRole('img', { name: 'xBloom app login code' }),
  ).toBeVisible()
  await expect(hub.getByText('Connected as Hub Tester.')).toBeVisible({
    timeout: 15_000,
  })
  await hub.getByRole('button', { name: 'Disconnect xBloom' }).click()
  await expect(hub.getByTestId('hub-status')).toHaveText('Not connected.')

  // Unknown providers and signed-out saves are rejected.
  expect(
    (
      await page.request.put('/api/ai/key', {
        data: { provider: 'nope', key: 'dev-openrouter-key' },
      })
    ).status(),
  ).toBe(400)
  expect((await page.request.get('/api/ai/connect/nope')).status()).toBe(404)
})

test('add a bag photo by dropping or pasting, scaled down before it is saved', async ({
  page,
}) => {
  await page.request.post('/api/dev/login?as=photographer')
  await page.goto('/new')
  const preview = page.getByRole('img', { name: 'The coffee bag' })
  const size = () =>
    preview.evaluate((img: HTMLImageElement) => ({
      width: img.naturalWidth,
      height: img.naturalHeight,
      jpeg: img.src.startsWith('data:image/jpeg'),
      // Approximate decoded size of the data URL, in bytes.
      bytes: Math.round((img.src.length * 3) / 4),
    }))

  // Deliver a large PNG (3000×2000, as a phone might produce) the way a
  // drop or a paste would, built in the page so no big fixture is needed.
  const deliver = (how: 'drop' | 'paste', width: number, height: number) =>
    page.evaluate(
      async ([kind, w, h]) => {
        const canvas = document.createElement('canvas')
        canvas.width = w as number
        canvas.height = h as number
        const context = canvas.getContext('2d')!
        context.fillStyle = kind === 'drop' ? '#a0522d' : '#2d6aa0'
        context.fillRect(0, 0, canvas.width, canvas.height)
        const blob = await new Promise<Blob>((resolve) =>
          canvas.toBlob((result: Blob | null) => resolve(result!), 'image/png'),
        )
        const transfer = new DataTransfer()
        transfer.items.add(new File([blob], 'bag.png', { type: 'image/png' }))
        if (kind === 'drop') {
          document
            .querySelector('[data-testid="photo-drop"]')!
            .dispatchEvent(
              new DragEvent('drop', { dataTransfer: transfer, bubbles: true }),
            )
        } else {
          document.dispatchEvent(
            new ClipboardEvent('paste', {
              clipboardData: transfer,
              bubbles: true,
              cancelable: true,
            }),
          )
        }
      },
      [how, width, height] as const,
    )

  await deliver('drop', 3000, 2000)
  await expect(preview).toBeVisible()
  expect(await size()).toMatchObject({ width: 1280, height: 853, jpeg: true })
  expect((await size()).bytes).toBeLessThan(400_000)

  // Pasting replaces it; a tall image is limited on its long edge too.
  await deliver('paste', 1000, 4000)
  await expect.poll(async () => (await size()).height).toBe(1280)
  expect(await size()).toMatchObject({ width: 320, jpeg: true })

  // A paste with no image in it (ordinary text) is left for the page.
  const swallowed = await page.evaluate(() => {
    const transfer = new DataTransfer()
    transfer.setData('text/plain', 'Pasted Roasters')
    const event = new ClipboardEvent('paste', {
      clipboardData: transfer,
      bubbles: true,
      cancelable: true,
    })
    document.dispatchEvent(event)
    return event.defaultPrevented
  })
  expect(swallowed).toBe(false)

  // Clicking the box opens a file chooser.
  const chooser = page.waitForEvent('filechooser')
  await page.getByTestId('photo-drop').click()
  await (await chooser).setFiles('e2e/fixtures/bag.png')
  await expect.poll(async () => (await size()).width).toBe(1)

  // The processed photo is what gets saved.
  await deliver('drop', 3000, 2000)
  await expect.poll(async () => (await size()).width).toBe(1280)
  await page
    .getByLabel('Coffee', { exact: true })
    .fill(`Photo coffee ${Date.now()}`)
  await page.getByRole('button', { name: 'Save recipe' }).click()
  const saved = page.getByTestId('recipe-photo')
  await expect(saved).toBeVisible()
  await expect
    .poll(() => saved.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBe(1280)
  const stored = await page.request.get((await saved.getAttribute('src'))!)
  expect(stored.headers()['content-type']).toBe('image/jpeg')
  expect((await stored.body()).length).toBeLessThan(400_000)
})

test('a scanned bag is matched to its coffee, and a recipe is drafted from the roaster’s advice', async ({
  page,
  browser,
}) => {
  await page.request.post('/api/dev/login?as=drafter')
  // Signed in but with no AI connection: drafting is refused and not offered.
  await page.request.delete('/api/ai/connect')
  const coffee = {
    name: 'La Esperanza Lot 12',
    roaster: 'Bright Side Roasters',
  }
  expect(
    (
      await page.request.post('/api/ai/draft-recipe', { data: coffee })
    ).status(),
  ).toBe(409)
  await page.goto('/new')
  await expect(page.getByLabel('Recipe name')).toBeVisible()
  await expect(page.getByTestId('draft-recipe')).toHaveCount(0)

  const connected = await page.request.put('/api/ai/key', {
    data: { provider: 'openrouter', key: 'dev-openrouter-key' },
  })
  expect(connected.ok()).toBe(true)
  // The coffee on the fixture bag is already on ReBloomify.
  const seeded = await page.request.post('/api/ai/draft-recipe', {
    data: { ...coffee, kind: 'coffee' },
  })
  expect(seeded.ok()).toBe(true)
  const made = await page.request.post('/api/iterations', {
    data: {
      name: `Seed ${Date.now()}`,
      recipe: (await seeded.json()).recipe,
      coffee: { ...coffee, roasterRegion: null, origin: null },
    },
  })
  expect(made.status()).toBe(201)

  // Nothing to search for yet: the button waits for a name.
  await page.goto('/new')
  const draft = page.getByTestId('draft-recipe')
  await expect(
    draft.getByRole('button', { name: 'Draft a recipe for this coffee' }),
  ).toBeDisabled()
  await expect(draft).toContainText(
    'Fill in the coffee’s name or roaster first',
  )

  // Scanning the bag finds the coffee that is already here.
  await page
    .getByLabel('Photo of the coffee bag')
    .setInputFiles('e2e/fixtures/bag.png')
  await page
    .getByRole('button', { name: 'Fill in details from the photo' })
    .click()
  const matches = page.getByTestId('scan-matches')
  await expect(matches).toContainText(
    'This looks like a coffee already on ReBloomify',
  )
  await expect(matches).toContainText(
    /Bright Side Roasters · La Esperanza Lot 12 · \d+ recipes?/,
  )
  await expect(
    matches.getByRole('link', { name: 'See its recipes' }).first(),
  ).toHaveAttribute('href', /^\/reblooms\//)
  await matches
    .getByRole('button', { name: 'Keep my recipe with it' })
    .first()
    .click()
  await expect(page.getByTestId('linked-coffee')).toBeVisible()
  await expect(matches).toHaveCount(0)

  // Draft a recipe: the suggestion is tidied to fit the machine, replaces
  // the recipe in the editor and says where it came from.
  await expect(page.getByLabel('Dose (g)')).toHaveValue('15')
  await draft
    .getByRole('button', { name: 'Draft a recipe for this coffee' })
    .click()
  await expect(draft.getByRole('status')).toContainText(
    'Drafted from the roaster’s advice. Check it before saving',
  )
  await expect(draft.getByRole('status')).toContainText('35 second bloom')
  // The dose in the editor is kept (the model suggested 16 g); the rest
  // of the recipe is the draft's.
  await expect(page.getByLabel('Dose (g)')).toHaveValue('15')
  await expect(page.getByLabel('Grind', { exact: true })).toHaveValue('62')
  const sources = draft.getByRole('list', { name: 'Sources' })
  await expect(sources.getByRole('listitem')).toHaveCount(1)
  await expect(
    sources.getByRole('link', { name: 'La Esperanza brew guide' }),
  ).toHaveAttribute('href', 'https://brightside.example/coffees/la-esperanza')
  // The pours add up, so there is nothing to warn about.
  await expect(
    page.getByRole('note', { name: 'xBloom compatibility' }),
  ).toHaveCount(0)

  // Undo brings back the recipe the draft replaced.
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByLabel('Grind', { exact: true })).not.toHaveValue('62')

  // A coffee the model finds nothing usable for is a failure, said plainly.
  await page.getByLabel('Coffee', { exact: true }).fill('Unsearchable')
  await draft
    .getByRole('button', { name: 'Draft a recipe for this coffee' })
    .click()
  await expect(draft.getByRole('alert')).toContainText(
    'A recipe could not be drafted',
  )

  // Drafting needs an account and something to search for.
  expect(
    (await page.request.post('/api/ai/draft-recipe', { data: {} })).status(),
  ).toBe(400)
  const visitor = await browser.newContext()
  expect(
    (
      await visitor.request.post('/api/ai/draft-recipe', { data: coffee })
    ).status(),
  ).toBe(401)
  await visitor.close()
})

test('start a new recipe from one photo of the bag, connecting AI on the way', async ({
  page,
  browser,
}) => {
  // Signed out, the option is explained and asks for an account.
  await page.goto('/new')
  const card = page.getByTestId('start-from-photo')
  const start = card.getByRole('button', {
    name: 'Start from a photo of the bag',
  })
  await expect(card).toContainText('Have the bag in front of you?')
  await expect(start).toBeDisabled()
  await expect(card.getByRole('link', { name: 'Sign in' })).toBeVisible()

  // Signed in with no AI account: the card walks through connecting one,
  // and the approval page comes back to this page.
  await page.request.post(`/api/dev/login?as=photostart${Date.now()}`)
  await page.goto('/new')
  const connect = card.getByTestId('start-from-photo-connect')
  await expect(connect).toContainText('First, connect an AI account (once)')
  await expect(start).toBeDisabled()
  const link = connect.getByRole('link', { name: 'Connect with OpenRouter' })
  await expect(link).toHaveAttribute(
    'href',
    '/api/ai/connect/openrouter?return_to=%2Fnew',
  )
  const begun = await page.request.get(
    '/api/ai/connect/openrouter?return_to=%2Fnew',
    { maxRedirects: 0 },
  )
  expect(begun.status()).toBe(302)
  await page.goto('/api/ai/callback?code=dev-code')
  await expect(page).toHaveURL(/\/new\?ai=connected$/)
  await expect(connect).toHaveCount(0)
  await expect(card.getByRole('status')).toContainText(
    'Your AI account is connected. Now take or choose a photo of the bag.',
  )
  await expect(start).toBeEnabled()

  // One photo fills in the coffee, names the recipe and drafts it.
  await expect(page.getByLabel('Grind', { exact: true })).not.toHaveValue('62')
  await card
    .getByLabel('Photo of the bag to start from')
    .setInputFiles('e2e/fixtures/bag.png')
  await expect(card.getByRole('status')).toContainText(
    'The details and the recipe below are filled in from the photo. Drafted from the roaster’s advice.',
  )
  await expect(
    card.getByRole('link', { name: 'La Esperanza brew guide' }),
  ).toBeVisible()
  await expect(page.getByLabel('Coffee', { exact: true })).toHaveValue(
    'La Esperanza Lot 12',
  )
  await expect(page.getByLabel('Dose (g)')).toHaveValue('15')
  await expect(page.getByLabel('Grind', { exact: true })).toHaveValue('62')
  await expect(page.getByRole('img', { name: 'The coffee bag' })).toBeVisible()
  // Undo brings back the recipe the draft replaced.
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByLabel('Grind', { exact: true })).not.toHaveValue('62')

  // Pasting a key connects without leaving the page.
  const other = await browser.newContext()
  await other.request.post(`/api/dev/login?as=photokey${Date.now()}`)
  const otherPage = await other.newPage()
  await otherPage.goto('/new')
  const otherCard = otherPage.getByTestId('start-from-photo')
  await otherCard
    .getByLabel('Or paste an existing API key')
    .fill('dev-openrouter-key')
  await otherCard.getByRole('button', { name: 'Save key' }).click()
  await expect(
    otherCard.getByRole('button', { name: 'Start from a photo of the bag' }),
  ).toBeEnabled()
  await expect(otherCard.getByRole('status')).toContainText(
    'Your AI account is connected',
  )
  await other.close()

  // Not offered when the recipe is for a coffee that is already chosen.
  await page.goto('/remix/link')
  await expect(page.getByTestId('start-from-photo')).toHaveCount(0)
})

test('draft again on your own recipe, with the roaster’s page and a clear reason when it fails', async ({
  page,
}) => {
  const number = Date.now()
  await page.request.post(`/api/dev/login?as=redrafter${number}`)
  await page.request.put('/api/ai/key', {
    data: { provider: 'openrouter', key: 'dev-openrouter-key' },
  })

  // A failed draft says what the AI provider said, on both tries.
  await page.goto('/new')
  const draft = page.getByTestId('draft-recipe')
  await page.getByLabel('Coffee', { exact: true }).fill('Overloaded')
  await draft
    .getByRole('button', { name: 'Draft a recipe for this coffee' })
    .click()
  await expect(draft.getByRole('alert')).toContainText(
    'A recipe could not be drafted',
  )
  await expect(draft.getByTestId('draft-problem-detail')).toHaveText(
    'What went wrong: With a web search: OpenRouter responded 503: The model is overloaded. Without one: OpenRouter responded 503: The model is overloaded',
  )

  // When only the web search fails, the draft is made without it.
  await page.getByLabel('Coffee', { exact: true }).fill('Searchless')
  await draft
    .getByRole('button', { name: 'Draft a recipe for this coffee' })
    .click()
  await expect(draft.getByRole('status')).toContainText(
    'The web search did not work this time, so this was drafted without one.',
  )

  // The roaster's page for the coffee is part of the coffee's details. An
  // address that is not a page is refused before anything is sent.
  await page
    .getByLabel('Coffee', { exact: true })
    .fill(`Redraft coffee ${number}`)
  await page.getByLabel('Roaster', { exact: true }).fill('Bright Side Roasters')
  await page.getByLabel('Roast', { exact: true }).selectOption('5')
  const again = draft.getByRole('button', {
    name: 'Draft a recipe for this coffee',
  })
  const address = page.locator('#coffee-page-url')
  await address.fill('roaster.test/la-esperanza')
  await expect(again).toBeDisabled()
  await expect(page.getByText('Give the full address').first()).toBeVisible()

  // A page that cannot be read does not stop the draft, and is mentioned.
  await address.fill('https://roaster.test/missing')
  await again.click()
  await expect(draft.getByTestId('draft-page-problem')).toHaveText(
    'The page you gave was not used: The page answered with an error (404).',
  )

  // A page that can be read is the first source.
  await address.fill('https://roaster.test/la-esperanza')
  await again.click()
  await expect(draft.getByRole('status')).toContainText(
    'Read from the page given.',
  )
  const sources = draft.getByRole('list', { name: 'Sources' })
  await expect(sources.getByRole('link').first()).toHaveAttribute(
    'href',
    'https://roaster.test/la-esperanza',
  )
  await expect(draft.getByTestId('draft-page-problem')).toHaveCount(0)
  await expect(page.getByLabel('Grind', { exact: true })).toHaveValue('62')

  // The draft is made for the dose in the editor.
  await page.getByLabel('Dose (g)').fill('18')
  await again.click()
  await expect(draft.getByRole('status')).toContainText(
    'Read from the page given.',
  )
  await expect(page.getByLabel('Dose (g)')).toHaveValue('18')
  await expect(
    page.getByRole('note', { name: 'xBloom compatibility' }),
  ).toHaveCount(0)

  // Saving keeps the roast and the page with the coffee.
  await page.getByLabel('Recipe name').fill(`Redraft ${number}`)
  await page.getByRole('button', { name: 'Save recipe' }).click()
  await expect(page).toHaveURL(/\/recipes\/[^/]+$/)
  const recipeUrl = page.url()
  const iterationId = recipeUrl.split('/recipes/')[1]!
  const { brewable } = await (
    await page.request.get(`/api/iterations/${iterationId}`)
  ).json()
  expect(brewable).toMatchObject({
    roast: 5,
    pageUrl: 'https://roaster.test/la-esperanza',
  })

  // The owner can draft again while editing the recipe in place: the
  // coffee's page is used without being asked for.
  await page.getByRole('link', { name: 'Edit', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: `Edit: Redraft ${number} for` }),
  ).toBeVisible()
  await page.getByLabel('Grind', { exact: true }).fill('40')
  await again.click()
  await expect(draft.getByRole('status')).toContainText(
    'Read from the page given.',
  )
  await expect(page.getByLabel('Grind', { exact: true })).toHaveValue('62')
  await expect(page.getByLabel('Dose (g)')).toHaveValue('18')
  await page.getByLabel('Recipe name').fill(`Redrafted ${number}`)
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page).toHaveURL(recipeUrl)
  await expect(
    page.getByRole('heading', { name: `Redrafted ${number}` }),
  ).toBeVisible()
  await expect(
    page.getByRole('list', { name: 'Lineage' }).getByRole('listitem'),
  ).toHaveCount(1)
})

test('view a catalogue recipe without keeping it', async ({
  page,
  request,
}) => {
  // A recipe nobody has acted on yet.
  const number = Date.now() % 1e9
  const title = `Viewable ${number}`
  const seeded = await request.post('/api/dev/seed', {
    data: [
      {
        communityRecipeId: 800000000 + number,
        recipeId: 700000000 + number,
        recipeName: title,
        userName: 'View Roasters',
        official: 1,
        model: 'Studio',
        cupTypeInt: 2,
        type: 'Single Origin',
        roast: 2,
        origin: ['Kenya'],
        varietal: ['SL28'],
        process: ['Washed'],
        flavor: ['Blackcurrant'],
        likesCount: 1,
        dose: 15,
        grinderSize: 60,
        rpm: 60,
        pourCount: 3,
        grandWater: 14,
        shareRecipeLink: `https://share-h5.xbloom.com/?id=TESTDYN${number}`,
      },
    ],
  })
  expect(seeded.ok()).toBe(true)

  await page.request.post(`/api/dev/login?as=viewer${number}`)
  await page.goto(`/?author=official&q=${encodeURIComponent(title)}`)
  const card = page.getByTestId('recipe-card').filter({ hasText: title })
  await card.getByRole('link', { name: `View ${title}` }).click()
  await expect(page).toHaveURL(/\/recipes\/entry\/\d+$/)
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await expect(page.getByText('as published on xBloom')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Recipe' })).toContainText(
    'Ratio',
  )

  // Looking stored nothing.
  const id = Number(page.url().split('/').at(-1))
  const listed = await (
    await request.get(
      `/api/catalog?author=official&q=${encodeURIComponent(title)}`,
    )
  ).json()
  const found = listed.items[0]
  expect(found.id).toBe(id)
  expect(found.iterationId).toBeNull()

  // From here it can be remixed.
  await page.getByRole('link', { name: 'Remix this recipe' }).click()
  await expect(page).toHaveURL(new RegExp(`/remix/entry/${id}$`))

  // Once it is stored (favouriting does that), View opens its own page.
  await page.goto(`/?author=official&q=${encodeURIComponent(title)}`)
  await card.getByRole('button', { name: /favourite/i }).click()
  await expect(card.getByTestId('favourite-count')).toHaveText('1')
  await page.reload()
  await card.getByRole('link', { name: `View ${title}` }).click()
  await expect(page).toHaveURL(/\/recipes\/[^/]+$/)

  // Signed out, viewing asks for an account.
  const visitor = await page.context().browser()!.newContext()
  const visitorPage = await visitor.newPage()
  await visitorPage.goto(`/recipes/entry/${id}`)
  await expect(visitorPage).toHaveURL(/\/recipes\//)
  await visitor.close()
})

test('choose which model reads bags and which drafts recipes', async ({
  page,
}) => {
  await page.request.post(`/api/dev/login?as=chooser${Date.now()}`)
  // Nothing to choose until an account is connected.
  expect(
    (
      await page.request.put('/api/ai/models', {
        data: {
          scan: 'anthropic/claude-haiku-5.5',
          draft: 'anthropic/claude-sonnet-5.5',
        },
      })
    ).status(),
  ).toBe(409)
  await page.request.put('/api/ai/key', {
    data: { provider: 'openrouter', key: 'dev-openrouter-key' },
  })

  await page.goto('/settings')
  const card = page.getByRole('listitem', { name: 'OpenRouter' })
  const scan = card.getByLabel('Reading a bag photo')
  const draft = card.getByLabel('Drafting a recipe')
  await expect(scan).toHaveValue('deepseek/deepseek-v4.1-flash-1214')
  await expect(draft).toHaveValue('deepseek/deepseek-v4.1-flash-1214')
  await expect(draft.locator('option:checked')).toContainText(
    'DeepSeek V4.1 Flash (under 1¢ each) · default',
  )
  await expect(
    draft.locator('option', { hasText: 'Claude Sonnet 5.5' }),
  ).toContainText('about 4¢ each')

  await draft.selectOption('anthropic/claude-sonnet-5.5')
  await expect(card.getByRole('status')).toHaveText('Saved.')
  await scan.selectOption('google/gemini-4-hydrogen')
  await expect(card.getByRole('status')).toHaveText('Saved.')

  // The choice is kept, and is what the connection reports.
  await page.reload()
  await expect(scan).toHaveValue('google/gemini-4-hydrogen')
  await expect(draft).toHaveValue('anthropic/claude-sonnet-5.5')
  const connection = await (await page.request.get('/api/ai/connection')).json()
  expect(connection.models).toEqual({
    scan: 'google/gemini-4-hydrogen',
    draft: 'anthropic/claude-sonnet-5.5',
  })

  // Only the models on offer can be chosen.
  expect(
    (
      await page.request.put('/api/ai/models', {
        data: { scan: 'anthropic/claude-haiku-5.5', draft: 'made/up' },
      })
    ).status(),
  ).toBe(400)
})

test('a draft is shown xBloom’s own recipes for similar coffees, fetched by the browser', async ({
  page,
}) => {
  await page.request.post(`/api/dev/login?as=evidence${Date.now()}`)
  await page.request.put('/api/ai/key', {
    data: { provider: 'openrouter', key: 'dev-openrouter-key' },
  })
  // The server only names similar catalogue recipes: official ones for
  // the Studio, and never their brew settings.
  const named = await page.request.post('/api/ai/draft-evidence', {
    data: {
      name: 'Some natural Ethiopian',
      process: 'Natural',
      origin: 'Guji, Ethiopia',
      roast: 1,
    },
  })
  expect(named.ok()).toBe(true)
  const { entries } = await named.json()
  const titles = entries.map((entry: { title: string }) => entry.title)
  expect(titles).toContain('Test Roasters Guji Natural')
  expect(titles).not.toContain('Home dial-in: Kenya AA')
  expect(titles).not.toContain('Test Roasters Huila Washed')
  expect(Object.keys(entries[0]).sort()).toEqual(['id', 'shareUrl', 'title'])

  // The browser fetches those recipes itself (from the stand-in here,
  // from xBloom in production) and sends them with the draft.
  const fetched: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('RecipeDetail.html')) fetched.push(request.url())
  })
  await page.goto('/new')
  await page
    .getByLabel('Coffee', { exact: true })
    .fill('Some natural Ethiopian')
  await page.getByLabel('Process').fill('Natural')
  await page.getByLabel('Growing region').fill('Guji, Ethiopia')
  await page.getByLabel('Roast', { exact: true }).selectOption('1')
  const draft = page.getByTestId('draft-recipe')
  await draft
    .getByRole('button', { name: 'Draft a recipe for this coffee' })
    .click()
  await expect(draft.getByRole('status')).toContainText(
    'Official recipes were compared.',
  )
  const official = draft.getByTestId('draft-official')
  await expect(official).toContainText(
    'Built like xBloom’s own recipes for similar coffees',
  )
  await expect(
    official.getByRole('link', { name: 'Test Roasters Guji Natural' }),
  ).toHaveAttribute('href', /^\/recipes\/entry\/\d+$/)
  expect(fetched.length).toBeGreaterThan(0)
  expect(
    fetched.every((url) =>
      url.startsWith('http://localhost:5173/api/dev/xbloom/'),
    ),
  ).toBe(true)

  // Signed out, nothing is named.
  const visitor = await page.context().browser()!.newContext()
  expect(
    (
      await visitor.request.post('/api/ai/draft-evidence', {
        data: { name: 'x' },
      })
    ).status(),
  ).toBe(401)
  await visitor.close()
})

test('generate a recipe, look at it, then delete it', async ({
  page,
  browser,
}) => {
  const number = Date.now()
  await page.request.post(`/api/dev/login?as=deleter${number}`)
  await page.goto('/new')
  await page.getByLabel('Recipe name').fill(`Throwaway ${number}`)
  await page
    .getByLabel('Coffee', { exact: true })
    .fill(`Throwaway coffee ${number}`)
  await page.getByRole('button', { name: 'Save recipe' }).click()
  await expect(page).toHaveURL(/\/recipes\/[^/]+$/)
  const iterationId = page.url().split('/recipes/')[1]!
  const { brewable } = await (
    await page.request.get(`/api/iterations/${iterationId}`)
  ).json()

  // Someone else cannot delete it, and is not offered to.
  const stranger = await browser.newContext()
  await stranger.request.post(`/api/dev/login?as=notowner${number}`)
  expect(
    (await stranger.request.delete(`/api/iterations/${iterationId}`)).status(),
  ).toBe(403)
  expect(
    (await stranger.request.delete(`/api/reblooms/${brewable.id}`)).status(),
  ).toBe(403)
  const strangerPage = await stranger.newPage()
  await strangerPage.goto(`/recipes/${iterationId}`)
  await expect(
    strangerPage.getByRole('heading', { name: `Throwaway ${number}` }),
  ).toBeVisible()
  await expect(
    strangerPage.getByRole('button', { name: 'Delete', exact: true }),
  ).toHaveCount(0)

  // Someone else's brew stands in the way: neither the recipe nor its
  // coffee can be deleted, and the page says why.
  const logged = await stranger.request.post(
    `/api/iterations/${iterationId}/brews`,
    { data: { rating: 4, notes: '' } },
  )
  expect(logged.ok()).toBe(true)
  const { brewId } = await logged.json()
  await page.reload()
  await expect(page.getByTestId('locked-note')).toContainText(
    'can no longer be changed or deleted',
  )
  await expect(
    page.getByRole('button', { name: 'Delete', exact: true }),
  ).toHaveCount(0)
  expect(
    (await page.request.delete(`/api/iterations/${iterationId}`)).status(),
  ).toBe(409)
  await page.goto(`/reblooms/${brewable.id}`)
  await expect(page.getByTestId('brewable-locked')).toContainText(
    'It can no longer be deleted',
  )
  expect(
    (await page.request.delete(`/api/reblooms/${brewable.id}`)).status(),
  ).toBe(409)
  expect((await stranger.request.delete(`/api/brews/${brewId}`)).ok()).toBe(
    true,
  )
  await stranger.close()

  // Your own recipe based on it, and your own brew, do not stand in the
  // way: they go with it.
  const mine = await page.request.post('/api/iterations', {
    data: {
      baseId: iterationId,
      name: 'My second go',
      recipe: (
        await (await page.request.get(`/api/iterations/${iterationId}`)).json()
      ).iteration.recipe,
    },
  })
  expect(mine.status()).toBe(201)
  const second = (await mine.json()).iterationId
  await page.request.post(`/api/iterations/${second}/brews`, {
    data: { rating: 5, notes: '' },
  })

  // Deleting the coffee's first recipe deletes the coffee, after saying so.
  await page.goto(`/recipes/${iterationId}`)
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Delete this recipe?' })
  await expect(dialog).toContainText(
    'Your recipes based on it, and their brews, go with it.',
  )
  await expect(dialog).toContainText(
    'It is the first recipe for this coffee, so the coffee itself',
  )
  await dialog.getByRole('button', { name: 'Keep it' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await dialog.getByRole('button', { name: 'Delete recipe' }).click()
  await expect(page).toHaveURL(/\/me$/)
  for (const path of [
    `/api/iterations/${iterationId}`,
    `/api/iterations/${second}`,
    `/api/reblooms/${brewable.id}`,
  ]) {
    expect((await page.request.get(path)).status()).toBe(404)
  }
  await expect(page.getByText(`Throwaway ${number}`)).toHaveCount(0)
})

test('delete a later recipe and keep the coffee; delete a whole coffee from its page', async ({
  page,
}) => {
  const number = Date.now()
  await page.request.post(`/api/dev/login?as=pruner${number}`)
  const recipe = (
    await (
      await page.request.get(
        `/api/catalog/${await entryId(page.request, GUJI)}/recipe`,
      )
    ).json()
  ).recipe
  const first = await (
    await page.request.post('/api/iterations', {
      data: {
        recipe,
        coffee: {
          name: `Pruned coffee ${number}`,
          roaster: null,
          roasterRegion: null,
          origin: null,
        },
      },
    })
  ).json()
  const later = await (
    await page.request.post('/api/iterations', {
      data: { baseId: first.iterationId, name: 'Later', recipe },
    })
  ).json()

  // Deleting a recipe that is not the first leaves the coffee and the rest.
  await page.goto(`/recipes/${later.iterationId}`)
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Delete this recipe?' })
  await expect(dialog).not.toContainText('the coffee itself')
  await dialog.getByRole('button', { name: 'Delete recipe' }).click()
  await expect(page).toHaveURL(new RegExp(`/reblooms/${first.brewableId}$`))
  await expect(page.getByTestId('brewable-stats')).toContainText('1 recipe')

  // The coffee's own page deletes the whole coffee.
  await page.getByRole('button', { name: 'Delete this coffee' }).click()
  const whole = page.getByRole('dialog', { name: 'Delete this coffee?' })
  await expect(whole).toContainText(`“Pruned coffee ${number}”`)
  await whole.getByRole('button', { name: 'Delete coffee' }).click()
  await expect(page).toHaveURL(/\/me$/)
  expect(
    (await page.request.get(`/api/reblooms/${first.brewableId}`)).status(),
  ).toBe(404)
  expect(
    (await page.request.get(`/api/iterations/${first.iterationId}`)).status(),
  ).toBe(404)
})

test('the roaster’s page is saved with the recipe, and its photo is offered', async ({
  page,
}) => {
  const number = Date.now()
  await page.request.post(`/api/dev/login?as=pagesaver${number}`)
  await page.goto('/new')
  await page.getByLabel('Recipe name').fill(`With a page ${number}`)
  await page
    .getByLabel('Coffee', { exact: true })
    .fill(`Paged coffee ${number}`)
  await page.getByLabel('Roaster', { exact: true }).fill('Bright Side Roasters')

  // A page with no photo offers nothing.
  const address = page.locator('#coffee-page-url')
  await address.fill('https://roaster.test/no-photo')
  await expect(page.getByTestId('page-photo-offer')).toHaveCount(0)

  // A page with a photo offers it; nothing changes until it is taken.
  await address.fill('https://roaster.test/la-esperanza')
  const offer = page.getByTestId('page-photo-offer')
  await expect(offer).toContainText(
    'The roaster’s page has a photo of this coffee. Use it as the recipe’s photo?',
  )
  await expect(page.getByRole('img', { name: 'The coffee bag' })).toHaveCount(0)
  await offer.getByRole('button', { name: 'Use the roaster’s photo' }).click()
  await expect(page.getByRole('img', { name: 'The coffee bag' })).toBeVisible()
  await expect(
    page.getByText('Using the photo from the roaster’s page.'),
  ).toBeVisible()

  await page.getByRole('button', { name: 'Save recipe' }).click()
  await expect(page).toHaveURL(/\/recipes\/[^/]+$/)
  await expect(page.getByTestId('roaster-page')).toHaveAttribute(
    'href',
    'https://roaster.test/la-esperanza',
  )
  await expect(page.getByTestId('roaster-page')).toHaveText(
    'Bright Side Roasters’s page for it',
  )
  await expect(page.getByTestId('recipe-photo')).toBeVisible()
  const iterationId = page.url().split('/recipes/')[1]!
  const { brewable } = await (
    await page.request.get(`/api/iterations/${iterationId}`)
  ).json()
  expect(brewable.pageUrl).toBe('https://roaster.test/la-esperanza')

  // The page belongs to the coffee: it is on the coffee's own page, and
  // its owner changing it there changes what every recipe for it shows.
  await page.goto(`/reblooms/${brewable.id}`)
  await expect(page.getByTestId('brewable-page')).toHaveAttribute(
    'href',
    'https://roaster.test/la-esperanza',
  )
  await page.getByRole('button', { name: 'Edit details' }).click()
  const edit = page.getByRole('dialog', { name: 'Edit this coffee' })
  await edit.locator('#brewable-page-url').fill('https://roaster.test/moved')
  await edit.getByRole('button', { name: 'Save details' }).click()
  await expect(page.getByTestId('brewable-page')).toHaveAttribute(
    'href',
    'https://roaster.test/moved',
  )
  await expect(page.getByTestId('brewable-change').first()).toContainText(
    'roaster’s page',
  )
  await page.goto(`/recipes/${iterationId}`)
  await expect(page.getByTestId('roaster-page')).toHaveAttribute(
    'href',
    'https://roaster.test/moved',
  )

  // An address that is not a public https page is refused by the server.
  expect(
    (
      await page.request.patch(`/api/reblooms/${brewable.id}`, {
        data: {
          name: brewable.name,
          roaster: brewable.roaster,
          roasterRegion: null,
          origin: null,
          process: null,
          varietal: null,
          roast: null,
          pageUrl: 'http://roaster.test/plain',
        },
      })
    ).status(),
  ).toBe(400)
  const visitor = await page.context().browser()!.newContext()
  expect(
    (
      await visitor.request.post('/api/ai/page-photo', {
        data: { url: 'https://roaster.test/la-esperanza' },
      })
    ).status(),
  ).toBe(401)
  await visitor.close()
})

test('a draft adjusts the recipe being iterated on, from how your own brews of it tasted', async ({
  page,
  browser,
  request,
}) => {
  const number = Date.now()
  await page.request.post(`/api/dev/login?as=adjuster${number}`)
  await page.request.put('/api/ai/key', {
    data: { provider: 'openrouter', key: 'dev-openrouter-key' },
  })
  const made = await page.request.post('/api/iterations', {
    data: {
      name: `Adjust ${number}`,
      message: 'Finer than the roaster says',
      recipe: {
        machine: 'studio',
        cupType: 'omni',
        doseG: 15,
        ratio: 16,
        grindSize: 48,
        rpm: 100,
        bypass: null,
        pours: [
          {
            volumeMl: 240,
            temperatureC: 92,
            flowRateMlPerS: 3.4,
            pattern: 'circular',
            pauseS: 0,
            agitateBefore: false,
            agitateAfter: false,
          },
        ],
      },
      coffee: {
        name: `Adjust coffee ${number}`,
        roaster: 'Bright Side Roasters',
        roasterRegion: null,
        origin: null,
      },
    },
  })
  expect(made.status()).toBe(201)
  const { iterationId } = (await made.json()) as { iterationId: string }
  const brews = `/api/iterations/${iterationId}/brews`
  await page.request.post(brews, {
    data: { rating: 2, notes: 'Sour and thin' },
  })
  await page.request.post(brews, { data: { rating: null, notes: '' } })
  const other = await browser.newContext()
  await other.request.post(`/api/dev/login?as=adjustfan${number}`)
  await other.request.post(brews, {
    data: { rating: 5, notes: 'Someone else loved it' },
  })

  // Only the brews of the person asking; none for someone signed out.
  const mine = await (await page.request.get(`${brews}?mine=1`)).json()
  expect(mine.brews).toHaveLength(2)
  expect((await (await other.request.get(brews)).json()).brews).toHaveLength(3)
  expect((await (await request.get(`${brews}?mine=1`)).json()).brews).toEqual(
    [],
  )
  await other.close()

  // A new iteration: the box starts with the recipe's notes and how this
  // person's brews of it tasted, and not with anyone else's.
  await page.goto(`/remix/${iterationId}`)
  const draft = page.getByTestId('draft-recipe')
  const box = draft.getByTestId('draft-notes')
  const again = draft.getByRole('button', {
    name: 'Draft a recipe for this coffee',
  })
  await expect(
    draft.getByText('How it tasted, and what to change'),
  ).toBeVisible()
  await expect(box).toHaveValue(
    /^Notes on the recipe: Finer than the roaster says\nBrew on \d{4}-\d\d-\d\d, rated 2 of 5: Sour and thin$/,
  )

  // What is in the box when drafting is what is sent, with the recipe the
  // editor started from (not what has been changed in it since). The
  // stand-in's trigger words are harmless in what a person writes.
  await page.getByLabel('Grind', { exact: true }).fill('40')
  await box.fill('Sour and thin. Overloaded with acidity; make it sweeter.')
  const evidenceSent = page.waitForRequest('**/api/ai/draft-evidence')
  const draftSent = page.waitForRequest('**/api/ai/draft-recipe')
  await again.click()
  const evidence = (await evidenceSent).postDataJSON() as Record<
    string,
    unknown
  >
  expect(evidence).not.toHaveProperty('givenNotes')
  expect(evidence).not.toHaveProperty('base')
  const sent = (await draftSent).postDataJSON() as {
    givenNotes: string
    base: { grindSize: number }
    doseG: number
  }
  expect(sent.givenNotes).toBe(
    'Sour and thin. Overloaded with acidity; make it sweeter.',
  )
  expect(sent.base.grindSize).toBe(48)
  expect(sent.doseG).toBe(15)
  const status = draft.getByRole('status')
  await expect(status).toContainText(
    'Adjusted from the recipe you started from.',
  )
  await expect(status).toContainText('Notes were read.')
  await expect(status).toContainText('The recipe given was adjusted.')
  await expect(page.getByLabel('Grind', { exact: true })).toHaveValue('62')
  // The pour kept the flow rate it had: the stand-in gave none.
  await expect(
    page.getByRole('radio', { name: '3.4 ml/s' }).first(),
  ).toBeChecked()

  // With the box cleared the recipe is still adjusted, from the advice.
  await box.fill('')
  const bare = page.waitForResponse('**/api/ai/draft-recipe')
  await again.click()
  expect(
    ((await bare).request().postDataJSON() as { givenNotes: unknown })
      .givenNotes,
  ).toBeNull()
  await expect(status).toContainText('The recipe given was adjusted.')
  await expect(status).not.toContainText('Notes were read.')

  // A new recipe: the box is empty, what is typed reaches the model, and
  // there is no recipe to adjust.
  await page.goto('/new')
  await expect(box).toHaveValue('')
  await expect(draft.getByText('Anything to take into account')).toBeVisible()
  await page
    .getByLabel('Coffee', { exact: true })
    .fill(`Adjust new coffee ${number}`)
  await box.fill('The roaster says 1:17 at 96 C.')
  const fresh = page.waitForRequest('**/api/ai/draft-recipe')
  await again.click()
  expect(
    (await fresh).postDataJSON() as { base: unknown; givenNotes: string },
  ).toMatchObject({ base: null, givenNotes: 'The roaster says 1:17 at 96 C.' })
  await expect(status).toContainText('Notes were read.')
  await expect(status).not.toContainText('adjusted')
  await expect(status).not.toContainText('Adjusted')

  // An xBloom recipe that is not stored yet has no brews to tell of, and
  // is the recipe adjusted.
  await page.goto(
    `/remix/link?url=${encodeURIComponent(`https://share-h5.xbloom.com/?id=TESTDYN${number}`)}`,
  )
  await expect(again).toBeEnabled()
  await expect(box).toHaveValue('')
  const linked = page.waitForRequest('**/api/ai/draft-recipe')
  await again.click()
  expect(
    ((await linked).postDataJSON() as { base: unknown }).base,
  ).not.toBeNull()
  await expect(status).toContainText('The recipe given was adjusted.')
})
