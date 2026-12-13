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

test('remixing and favouriting need an account', async ({ request }) => {
  const id = await entryId(request, GUJI)

  expect((await request.get(`/api/catalog/${id}/recipe`)).status()).toBe(401)
  expect((await request.put(`/api/catalog/${id}/favourite`)).status()).toBe(401)
  expect((await request.post('/api/branches', { data: {} })).status()).toBe(401)
  expect((await request.put('/api/iterations/x/favourite')).status()).toBe(401)
})

test('remix a catalogue recipe, save iterations and compare them', async ({
  page,
}) => {
  await page.request.post('/api/dev/login')
  // Start with no xBloom hub account connected, whatever an earlier run of
  // this test left behind.
  await page.request.delete('/api/hub/connect')
  await page.goto(`/?q=${encodeURIComponent(GUJI)}`)
  const card = page.getByTestId('recipe-card').filter({ hasText: GUJI })

  await card.getByRole('button', { name: 'Remix' }).click()

  // The editor opens on the recipe as published.
  await expect(
    page.getByRole('heading', { name: `Remix: ${GUJI}` }),
  ).toBeVisible()
  await expect(page.getByLabel('Dose (g)')).toHaveValue('15')
  await expect(page.getByLabel('Grind', { exact: true })).toHaveValue('55')
  await expect(page.getByText('No differences.')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Save iteration' }),
  ).toBeDisabled()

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

  await page.getByLabel('Name for your version').fill('Guji, finer and hotter')
  // Say who roasted the coffee and where; the growing region carries over
  // from the original recipe.
  await page.getByLabel('Roaster', { exact: true }).fill('Test Roasters')
  await page.getByLabel('Roaster location').fill('Portland, USA')
  await expect(page.getByLabel('Growing region')).toHaveValue('Ethiopia')
  await page.getByLabel('Notes on this iteration').fill('Tasted thin at 55.')
  await page.getByRole('button', { name: 'Save iteration' }).click()

  // The new branch shows its origin and the diff against it.
  await expect(
    page.getByRole('heading', { name: 'Guji, finer and hotter' }),
  ).toBeVisible()
  await expect(page.getByText('by Test Brewer').first()).toBeVisible()
  await expect(page.getByTestId('roaster')).toHaveText(
    'Roasted by Test Roasters · Portland, USA',
  )
  // The owner can correct the details afterwards.
  await page.getByRole('button', { name: 'Edit details' }).click()
  const details = page.getByRole('dialog', { name: 'Recipe details' })
  await details.getByLabel('Roaster location').fill('Seattle, USA')
  await details.getByLabel('Growing region').fill('Guji, Ethiopia')
  await details.getByRole('button', { name: 'Save details' }).click()
  await expect(page.getByTestId('roaster')).toHaveText(
    'Roasted by Test Roasters · Seattle, USA',
  )
  await expect(
    page.getByText('Guji, Ethiopia · Natural · Heirloom'),
  ).toBeVisible()
  await expect(page.getByRole('link', { name: GUJI })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Iterations' })).toContainText(
    'Tasted thin at 55.',
  )
  await expect(page.getByRole('list', { name: 'Changes' })).toContainText(
    'Grind55 → 52',
  )

  // Every iteration credits its author.
  await expect(page.getByTestId('iteration-author')).toContainText(
    'by Test Brewer',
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

  // A second iteration on the same branch.
  await page.getByRole('link', { name: 'Edit this recipe' }).click()
  await expect(
    page.getByRole('heading', {
      name: 'New iteration: Guji, finer and hotter',
    }),
  ).toBeVisible()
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
  await page.getByRole('button', { name: 'Save iteration' }).click()

  const iterations = page.getByRole('list', { name: 'Iterations' })
  await expect(iterations.getByRole('button')).toHaveCount(2)
  await expect(page.getByRole('heading', { name: 'Iteration 2' })).toBeVisible()
  const diff = page.getByRole('list', { name: 'Changes' })
  await expect(diff).toContainText('Dose15 g → 16 g')
  await expect(diff).toContainText('Pour 4added')
  // Unchanged from iteration 1, so not part of this diff.
  await expect(diff).not.toContainText('Grind')

  // Compare against the original instead.
  await page
    .getByLabel('Compare with')
    .selectOption({ label: 'Forked from: Test Roasters' })
  await expect(diff).toContainText('Grind55 → 52')

  // It is listed under the user's recipes.
  await page.goto('/me')
  await expect(
    page.getByRole('link', { name: 'Guji, finer and hotter' }).first(),
  ).toBeVisible()

  // The catalogue card now counts the iterations and links to the history:
  // the published recipe plus the two just saved (and any from other runs).
  await page.goto(`/?q=${encodeURIComponent(GUJI)}`)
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
  // Only the owner of a branch is offered publishing.
  await expect(
    page.getByRole('button', { name: 'Publish to xBloom' }),
  ).toHaveCount(0)
})

test('favourites are remembered and listed', async ({ page }) => {
  await page.request.post('/api/dev/login?as=fan')
  const id = await entryId(page.request, GUJI)
  await page.request.delete(`/api/catalog/${id}/favourite`)

  await page.goto(`/?q=${encodeURIComponent(GUJI)}`)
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

  await page.goto('/me')
  await expect(
    page
      .getByRole('region', { name: 'Favourites', exact: true })
      .getByText(GUJI),
  ).toBeVisible()
})

test('write a recipe from scratch, then favourite a specific iteration of it', async ({
  page,
}) => {
  await page.request.post('/api/dev/login?as=author')
  await page.goto('/')
  await page.getByRole('link', { name: 'New recipe' }).click()

  // A new recipe starts from sensible defaults and can be saved as it is.
  await expect(page.getByRole('heading', { name: 'New recipe' })).toBeVisible()
  await expect(page.getByLabel('Dose (g)')).toHaveValue('15')
  await expect(page.getByText('Your changes')).toHaveCount(0)
  await page.getByRole('radio', { name: 'xPod' }).click()
  const name = `Scratch ${Date.now()}`
  await page.getByLabel('Recipe name').fill(name)
  await page
    .getByLabel('Description (optional)')
    .fill('Sweet and clean.\nGreat iced.')
  await page.getByLabel('Roaster', { exact: true }).fill('Home Roaster')
  await page.getByLabel('Growing region').fill('Huila, Colombia')
  await page.getByRole('button', { name: 'Save recipe' }).click()
  await expect(page.getByTestId('description')).toHaveText(
    'Sweet and clean.\nGreat iced.',
  )

  // It is its own root: no "forked from", one iteration by the author.
  await expect(page.getByRole('heading', { name })).toBeVisible()
  await expect(page.getByText('Forked from')).toHaveCount(0)
  await expect(page.getByTestId('iteration-author')).toContainText(
    'by Test author',
  )
  await expect(page.getByText('Roasted by Home Roaster')).toBeVisible()
  await expect(page.getByText('xPod').first()).toBeVisible()

  // Add a second iteration, then favourite the first one specifically.
  await page.getByRole('link', { name: 'Edit this recipe' }).click()
  await page.getByLabel('Grind', { exact: true }).fill('50')
  await page.getByRole('button', { name: 'Save iteration' }).click()
  await expect(page.getByRole('heading', { name: 'Iteration 2' })).toBeVisible()
  await page
    .getByRole('list', { name: 'Iterations' })
    .getByRole('button', { name: /Iteration 1/ })
    .click()
  const heart = page.getByRole('button', {
    name: 'Add this iteration to favourites',
  })
  await expect(page.getByTestId('iteration-favourite-count')).toHaveText('0')
  await heart.click()
  await expect(page.getByTestId('iteration-favourite-count')).toHaveText('1')
  await expect(
    page.getByRole('button', { name: 'Remove this iteration from favourites' }),
  ).toHaveAttribute('aria-pressed', 'true')

  // Iteration 2 is not a favourite; the choice is per iteration.
  await page
    .getByRole('list', { name: 'Iterations' })
    .getByRole('button', { name: /Iteration 2/ })
    .click()
  await expect(
    page.getByRole('button', { name: 'Add this iteration to favourites' }),
  ).toBeVisible()
  await expect(page.getByTestId('iteration-favourite-count')).toHaveText('0')

  // It is listed on the user's page and links straight to that iteration.
  await page.goto('/me')
  await page
    .getByRole('region', { name: 'Favourite iterations' })
    .getByRole('link', { name: `${name}: iteration 1` })
    .click()
  await expect(page.getByRole('heading', { name: 'Iteration 1' })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Remove this iteration from favourites' }),
  ).toBeVisible()

  expect(
    (
      await page.request.put('/api/iterations/does-not-exist/favourite')
    ).status(),
  ).toBe(404)
})

test('a community recipe that names an official recipe becomes its fork', async ({
  page,
}) => {
  await page.request.post('/api/dev/login')
  const id = await entryId(page.request, 'Home dial-in: Kenya AA')

  // Saving a remix is what stores the community recipe; it arrives as a
  // fork of the official recipe it names.
  const preview = await (
    await page.request.get(`/api/catalog/${id}/recipe`)
  ).json()
  const saved = await page.request.post('/api/branches', {
    data: { fromEntryId: id, title: 'Kenya, my way', recipe: preview.recipe },
  })
  expect(saved.status()).toBe(201)
  const mine = await (
    await page.request.get(`/api/branches/${(await saved.json()).branchId}`)
  ).json()
  const branch = await (
    await page.request.get(`/api/branches/${mine.forkedFrom.branchId}`)
  ).json()

  expect(branch.ownerId).toBeNull()
  expect(branch.iterations).toHaveLength(1)
  expect(branch.iterations[0].authorName).toBe('Sam')
  expect(branch.forkedFrom.branchTitle).toBe(GUJI)

  // Remixing it again reuses the stored recipe rather than creating another.
  const again = await (
    await page.request.get(`/api/catalog/${id}/recipe`)
  ).json()
  expect(again.existing.branchId).toBe(branch.id)

  // Its page says where it came from. (The official recipe's own list of
  // remixes is capped, and the local database keeps every earlier run's.)
  await page.goto(`/branches/${branch.id}`)
  await expect(
    page.getByRole('heading', { name: 'Home dial-in: Kenya AA' }),
  ).toBeVisible()
  await expect(page.getByText('As published on xBloom').first()).toBeVisible()
  await expect(page.getByText(`Forked from ${GUJI}`)).toBeVisible()
})

test('recipes that cannot be loaded say why', async ({ page }) => {
  await page.request.post('/api/dev/login')

  await page.goto('/?q=Huila')
  await page.getByRole('button', { name: 'Remix' }).click()
  await expect(page.getByRole('alert')).toContainText('without its pours')

  await page.goto('/?q=House+Espresso')
  await page.getByRole('button', { name: 'Remix' }).click()
  await expect(page.getByRole('alert')).toContainText('xBloom did not respond')
})

test('only the owner can add iterations, and recipes are validated', async ({
  browser,
}) => {
  const owner = await browser.newContext()
  await owner.request.post('/api/dev/login?as=owner')
  const id = await entryId(owner.request, GUJI)
  const preview = await (
    await owner.request.get(`/api/catalog/${id}/recipe`)
  ).json()
  const created = await owner.request.post('/api/branches', {
    data: { fromEntryId: id, title: 'Owner only', recipe: preview.recipe },
  })
  expect(created.status()).toBe(201)
  const { branchId } = await created.json()
  const upstream = (
    await (await owner.request.get(`/api/branches/${branchId}`)).json()
  ).forkedFrom as { branchId: string }
  const iteration = { recipe: preview.recipe, branchId: upstream.branchId }
  // A body naming both origins is rejected.
  expect(
    (
      await owner.request.post('/api/branches', {
        data: {
          title: 'x',
          recipe: preview.recipe,
          fromEntryId: id,
          fromIterationId: 'anything',
        },
      })
    ).status(),
  ).toBe(400)

  const other = await browser.newContext()
  await other.request.post('/api/dev/login?as=intruder')
  const body = { data: { recipe: iteration.recipe, message: 'mine now' } }
  expect(
    (
      await other.request.post(`/api/branches/${branchId}/iterations`, body)
    ).status(),
  ).toBe(403)
  // Nobody can write to an upstream branch either.
  expect(
    (
      await owner.request.post(
        `/api/branches/${iteration.branchId}/iterations`,
        body,
      )
    ).status(),
  ).toBe(403)

  // Nor can anyone else change its details.
  expect(
    (
      await other.request.patch(`/api/branches/${branchId}`, {
        data: { title: 'Hijacked' },
      })
    ).status(),
  ).toBe(403)
  expect(
    (
      await owner.request.patch(`/api/branches/${upstream.branchId}`, {
        data: { title: 'Rewritten original' },
      })
    ).status(),
  ).toBe(403)

  // Nor can anyone else link the owner's iteration to an xBloom recipe.
  const { iterations } = await (
    await owner.request.get(`/api/branches/${branchId}`)
  ).json()
  expect(
    (
      await other.request.post(`/api/iterations/${iterations[0].id}/publish`, {
        data: { shareUrl: 'https://share-h5.xbloom.com/?id=TESTAAAA%3D%3D' },
      })
    ).status(),
  ).toBe(403)

  // Hub sharing: needs an account, the owner, a linked recipe and a
  // connected hub account, in that order.
  const share = (context: typeof owner, iterationId: string) =>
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
  expect((await share(other, iterations[0].id)).status()).toBe(403)
  const notLinked = await share(owner, iterations[0].id)
  expect(notLinked.status()).toBe(409)
  expect((await notLinked.json()).error).toBe('not-linked')
  expect(
    (
      await owner.request.post(
        `/api/iterations/${iterations[0].id}/hub-share`,
        { data: {} },
      )
    ).status(),
  ).toBe(400)
  expect((await owner.request.get('/api/hub/connection')).ok()).toBe(true)

  const invalid = await owner.request.post(
    `/api/branches/${branchId}/iterations`,
    {
      data: { recipe: { ...iteration.recipe, pours: [] } },
    },
  )
  expect(invalid.status()).toBe(400)
  expect(
    (
      await owner.request.post(`/api/branches/${branchId}/iterations`, body)
    ).status(),
  ).toBe(201)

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
      await page.request.get(`/api/catalog?q=${encodeURIComponent(title)}`)
    ).json()
    const { branchId, iterations } = result.items[0]
    return { branchId, iterations }
  }

  await page.goto(`/?q=${encodeURIComponent(title)}`)
  await page.getByRole('button', { name: 'Remix' }).click()
  await expect(
    page.getByRole('heading', { name: `Remix: ${title}` }),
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

  // No branch and no iterations were created for the recipe.
  expect(await stored()).toEqual({ branchId: null, iterations: 0 })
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

  // The scanned details are saved with the recipe.
  await page.getByLabel('Recipe name').fill(`Scanned ${Date.now()}`)
  await page.getByRole('button', { name: 'Save recipe' }).click()
  await expect(page.getByTestId('roaster')).toHaveText(
    'Roasted by Bright Side Roasters · Leeds, United Kingdom',
  )

  // The photo was saved with the recipe and is served as an image.
  const saved = page.getByTestId('recipe-photo')
  await expect(saved).toBeVisible()
  const photoUrl = (await saved.getAttribute('src'))!
  expect(photoUrl).toMatch(/^\/api\/media\/branches\/.+\.jpg$/)
  const served = await page.request.get(photoUrl)
  expect(served.ok()).toBe(true)
  expect(served.headers()['content-type']).toBe('image/jpeg')
  expect(served.headers()['cache-control']).toContain('immutable')

  // Only the owner can change it, and only real images are accepted.
  const branchId = new URL(page.url()).pathname.split('/').pop()!
  const upload = (context: typeof page, body: Buffer) =>
    context.request.put(`/api/branches/${branchId}/photo`, {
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
      await strangerPage.request.delete(`/api/branches/${branchId}/photo`)
    ).status(),
  ).toBe(403)
  await stranger.close()

  // The owner can remove it from Edit details; the old file is gone too.
  await page.getByRole('button', { name: 'Edit details' }).click()
  const details = page.getByRole('dialog', { name: 'Recipe details' })
  await expect(
    details.getByRole('img', { name: 'The coffee bag' }),
  ).toBeVisible()
  await details.getByRole('button', { name: 'Remove photo' }).click()
  await details.getByRole('button', { name: 'Save details' }).click()
  await expect(page.getByTestId('recipe-photo')).toHaveCount(0)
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
  await page.getByRole('link', { name: 'Settings' }).click()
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
  await page.getByLabel('Recipe name').fill(`Photo ${Date.now()}`)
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
  const made = await page.request.post('/api/branches', {
    data: {
      title: `Seed ${Date.now()}`,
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
  await expect(page.getByLabel('Recipe name')).toHaveValue(
    'La Esperanza Lot 12',
  )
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

  // Save a recipe with the roast set, then come back to it as its owner.
  await page.getByLabel('Recipe name').fill(`Redraft ${number}`)
  await page
    .getByLabel('Coffee', { exact: true })
    .fill(`Redraft coffee ${number}`)
  await page.getByLabel('Roaster', { exact: true }).fill('Bright Side Roasters')
  await page.getByLabel('Roast', { exact: true }).selectOption('5')
  await page.getByRole('button', { name: 'Save recipe' }).click()
  await expect(page).toHaveURL(/\/branches\//)
  const branchId = page.url().split('/branches/')[1]!.split('?')[0]!
  const branch = await (
    await page.request.get(`/api/branches/${branchId}`)
  ).json()
  expect(branch.coffee.roast).toBe(5)
  const coffee = await (
    await page.request.get(`/api/reblooms/${branch.brewableId}`)
  ).json()
  expect(coffee.brewable.roast).toBe(5)

  // The owner edits the recipe, and can draft it again there. An address
  // that is not a page is refused before anything is sent.
  await page.getByRole('link', { name: 'Edit this recipe' }).click()
  await expect(
    page.getByRole('heading', { name: `New iteration: Redraft ${number}` }),
  ).toBeVisible()
  const again = draft.getByRole('button', {
    name: 'Draft a recipe for this coffee',
  })
  const address = draft.getByLabel(/The roaster’s page for this coffee/)
  await address.fill('roaster.test/la-esperanza')
  await expect(again).toBeDisabled()
  await expect(draft).toContainText('Give the full address')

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
  await page.getByRole('button', { name: 'Save iteration' }).click()
  await expect(page).toHaveURL(/\/branches\//)
  await expect(page.getByText('Iteration 2').first()).toBeVisible()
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
  await page.goto(`/?q=${encodeURIComponent(title)}`)
  const card = page.getByTestId('recipe-card').filter({ hasText: title })
  await card.getByRole('button', { name: `View ${title}` }).click()
  await expect(page).toHaveURL(/\/recipes\/entry\/\d+$/)
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await expect(page.getByText('as published on xBloom')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Recipe' })).toContainText(
    'Ratio',
  )

  // Looking stored nothing.
  const id = Number(page.url().split('/').at(-1))
  const listed = await (
    await request.get(`/api/catalog?q=${encodeURIComponent(title)}`)
  ).json()
  const found = listed.items[0]
  expect(found.id).toBe(id)
  expect(found.branchId).toBeNull()

  // From here it can be remixed.
  await page.getByRole('link', { name: 'Remix this recipe' }).click()
  await expect(page).toHaveURL(new RegExp(`/remix/entry/${id}$`))

  // Once it is stored (favouriting does that), View opens its own page.
  await page.goto(`/?q=${encodeURIComponent(title)}`)
  await card.getByRole('button', { name: /favourite/i }).click()
  await expect(card.getByTestId('favourite-count')).toHaveText('1')
  await page.reload()
  await card.getByRole('button', { name: `View ${title}` }).click()
  await expect(page).toHaveURL(/\/branches\//)

  // Signed out, viewing asks for an account.
  const visitor = await page.context().browser()!.newContext()
  const visitorPage = await visitor.newPage()
  await visitorPage.goto(`/recipes/entry/${id}`)
  await expect(visitorPage).toHaveURL(/\/branches\/|\/recipes\/entry\//)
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
  await expect(scan).toHaveValue('deepseek/deepseek-v4.1-flash-1017')
  await expect(draft).toHaveValue('deepseek/deepseek-v4.1-flash-1017')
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
  await expect(page).toHaveURL(/\/branches\//)
  const branchId = page.url().split('/branches/')[1]!.split('?')[0]!
  const { brewableId } = await (
    await page.request.get(`/api/branches/${branchId}`)
  ).json()

  // Someone else cannot delete it, and is not offered to.
  const stranger = await browser.newContext()
  await stranger.request.post(`/api/dev/login?as=notowner${number}`)
  expect(
    (await stranger.request.delete(`/api/branches/${branchId}`)).status(),
  ).toBe(403)
  const strangerPage = await stranger.newPage()
  await strangerPage.goto(`/branches/${branchId}`)
  await expect(
    strangerPage.getByRole('heading', { name: `Throwaway ${number}` }),
  ).toBeVisible()
  await expect(
    strangerPage.getByRole('button', { name: 'Delete recipe' }),
  ).toHaveCount(0)

  // A brew stands in the way, and the reason is given.
  const logged = await stranger.request.post(
    `/api/iterations/${(await (await page.request.get(`/api/branches/${branchId}`)).json()).iterations[0].id}/brews`,
    { data: { rating: 4, notes: '' } },
  )
  expect(logged.ok()).toBe(true)
  const { brewId } = await logged.json()
  await page.getByRole('button', { name: 'Delete recipe' }).click()
  const dialog = page.getByRole('dialog', { name: 'Delete this recipe?' })
  await dialog.getByRole('button', { name: 'Delete recipe' }).click()
  await expect(dialog.getByRole('alert')).toContainText(
    'It cannot be deleted: Brews have been logged of this recipe.',
  )
  await dialog.getByRole('button', { name: 'Keep it' }).click()
  expect((await stranger.request.delete(`/api/brews/${brewId}`)).ok()).toBe(
    true,
  )
  await stranger.close()

  // With nothing depending on it, it goes, and so does its coffee.
  await page.getByRole('button', { name: 'Delete recipe' }).click()
  await dialog.getByRole('button', { name: 'Delete recipe' }).click()
  await expect(page).toHaveURL(/\/me$/)
  expect((await page.request.get(`/api/branches/${branchId}`)).status()).toBe(
    404,
  )
  expect((await page.request.get(`/api/reblooms/${brewableId}`)).status()).toBe(
    404,
  )
  await expect(page.getByText(`Throwaway ${number}`)).toHaveCount(0)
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
  await expect(page).toHaveURL(/\/branches\//)
  await expect(page.getByTestId('roaster-page')).toHaveAttribute(
    'href',
    'https://roaster.test/la-esperanza',
  )
  await expect(page.getByTestId('roaster-page')).toHaveText(
    'Bright Side Roasters’s page for it',
  )
  await expect(page.getByTestId('recipe-photo')).toBeVisible()
  const branchId = page.url().split('/branches/')[1]!.split('?')[0]!
  const saved = await (
    await page.request.get(`/api/branches/${branchId}`)
  ).json()
  expect(saved.coffee.pageUrl).toBe('https://roaster.test/la-esperanza')

  // The page belongs to the coffee: it is on the coffee's own page, and
  // correcting it there changes what every recipe for it shows.
  const coffee = await (
    await page.request.get(`/api/reblooms/${saved.brewableId}`)
  ).json()
  expect(coffee.brewable.pageUrl).toBe('https://roaster.test/la-esperanza')
  await page.goto(`/reblooms/${saved.brewableId}`)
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
  await page.goto(`/branches/${branchId}`)
  await expect(page.getByTestId('roaster-page')).toHaveAttribute(
    'href',
    'https://roaster.test/moved',
  )
  // A new recipe for the coffee starts with its page filled in.
  await page.goto(`/new?brewable=${saved.brewableId}`)
  await expect(page.locator('#coffee-page-url')).toHaveValue(
    'https://roaster.test/moved',
  )

  // An address that is not a public https page is refused by the server.
  expect(
    (
      await page.request.patch(`/api/branches/${branchId}`, {
        data: {
          coffee: { ...saved.coffee, pageUrl: 'http://roaster.test/plain' },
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
