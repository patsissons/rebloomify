import { expect, test, type APIRequestContext } from '@playwright/test'

// The social feed: brews as posts, likes, comments, follows, photos and
// stats. Nothing here calls xBloom. The local database is not reset between
// runs, so each test makes people and recipes with a number of their own.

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

// The smallest valid PNG: one transparent pixel.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

async function createRecipe(
  request: APIRequestContext,
  title: string,
  coffee: string | null,
) {
  // Every recipe is for a coffee; one that names none gets its own.
  const response = await request.post('/api/iterations', {
    data: {
      name: title,
      recipe: RECIPE,
      coffee: {
        name: coffee ?? `Coffee for ${title}`,
        roaster: null,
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

async function logBrew(
  request: APIRequestContext,
  iterationId: string,
  brew: { rating: number | null; notes: string },
) {
  const response = await request.post(`/api/iterations/${iterationId}/brews`, {
    data: brew,
  })
  expect(response.status()).toBe(201)
  return (await response.json()).brewId as string
}

const me = async (request: APIRequestContext) =>
  (await (await request.get('/api/auth/me')).json()).user.id as string

test('liking, commenting and following need an account; reading does not', async ({
  request,
}) => {
  expect((await request.get('/api/feed')).status()).toBe(200)
  expect((await request.get('/api/feed?scope=following')).status()).toBe(401)
  expect((await request.get('/api/feed?scope=me')).status()).toBe(401)
  expect((await request.get('/api/feed?scope=nonsense')).status()).toBe(400)
  expect((await request.get('/api/brews/nope')).status()).toBe(404)
  expect((await request.put('/api/brews/x/like')).status()).toBe(401)
  expect((await request.delete('/api/brews/x/like')).status()).toBe(401)
  expect(
    (
      await request.post('/api/brews/x/comments', { data: { body: 'hi' } })
    ).status(),
  ).toBe(401)
  expect((await request.delete('/api/comments/x')).status()).toBe(401)
  expect((await request.put('/api/users/x/follow')).status()).toBe(401)
  expect(
    (await request.put('/api/brews/x/photo', { data: PNG })).status(),
  ).toBe(401)
})

test('a brew is a post: like it, comment on it, brew it too or remix it', async ({
  page,
  browser,
}) => {
  const number = unique()
  await page.request.post(`/api/dev/login?as=poster${number}`)
  const recipe = await createRecipe(
    page.request,
    `Feed recipe ${number}`,
    `Feed coffee ${number}`,
  )
  const brewId = await logBrew(page.request, recipe.iterationId, {
    rating: 5,
    notes: `Peach and jasmine ${number}`,
  })

  // Someone signed out sees it at the top of the feed, with the recipe's
  // numbers and its coffee, but cannot like or comment.
  const visitor = await browser.newPage()
  await visitor.goto('/')
  await visitor.getByRole('link', { name: 'Feed', exact: true }).click()
  const seen = visitor.getByTestId('brew').filter({ hasText: `${number}` })
  await expect(seen).toContainText(`Test poster${number}`)
  await expect(seen).toContainText(
    `Feed recipe ${number} for Feed coffee ${number}`,
  )
  await expect(seen.getByTestId('brew-stats')).toContainText(
    `Feed coffee ${number} · 15 g, 1:16, grind 55, 240 ml of water, 1 pour`,
  )
  await expect(seen.getByRole('img', { name: '5 out of 5' })).toBeVisible()
  await visitor.goto(`/brews/${brewId}`)
  await expect(visitor.getByText('Sign in to comment.')).toBeVisible()
  await visitor.close()

  // Someone else likes it and comments.
  const fan = await browser.newContext()
  await fan.request.post(`/api/dev/login?as=fan${number}`)
  const fanPage = await fan.newPage()
  await fanPage.goto('/feed')
  const post = fanPage.getByTestId('brew').filter({ hasText: `${number}` })
  await post.getByRole('button', { name: /^Like this brew/ }).click()
  await expect(post.getByTestId('like-count')).toHaveText('1')
  await expect(
    post.getByRole('button', { name: /^Unlike this brew, 1 like/ }),
  ).toHaveAttribute('aria-pressed', 'true')
  await post.getByRole('link', { name: '0 comments' }).click()
  await expect(fanPage).toHaveURL(new RegExp(`/brews/${brewId}$`))
  await fanPage.getByLabel('Add a comment').fill(`How fine was that? ${number}`)
  await fanPage.getByRole('button', { name: 'Comment', exact: true }).click()
  const comment = fanPage.getByTestId('comment')
  await expect(comment).toContainText(`Test fan${number}`)
  await expect(comment).toContainText(`How fine was that? ${number}`)
  await expect(
    fanPage.getByRole('heading', { name: '1 comment' }),
  ).toBeVisible()
  // The like is remembered, and the counts show on the post.
  await fanPage.reload()
  await expect(
    fanPage.getByRole('button', { name: /^Unlike this brew, 1 like/ }),
  ).toBeVisible()
  await expect(fanPage.getByRole('link', { name: '1 comment' })).toBeVisible()

  // "Brew this" logs the fan's own brew of the same iteration.
  await fanPage.getByRole('button', { name: 'Brew this' }).click()
  const dialog = fanPage.getByRole('dialog', { name: 'Log a brew' })
  await dialog.getByRole('radio', { name: '3 out of 5' }).click()
  await dialog.getByRole('button', { name: 'Log brew' }).click()
  await expect(dialog).toHaveCount(0)
  await fanPage.goto(`/recipes/${recipe.iterationId}`)
  await expect(fanPage.getByTestId('brew')).toHaveCount(2)

  // "Remix this" opens the editor on that exact iteration.
  await fanPage.goto(`/brews/${brewId}`)
  await fanPage.getByRole('link', { name: 'Remix this' }).click()
  await expect(fanPage).toHaveURL(new RegExp(`/remix/${recipe.iterationId}$`))

  // The brewer can remove a comment on their own brew; a stranger cannot.
  const { comments } = await (
    await page.request.get(`/api/brews/${brewId}`)
  ).json()
  const stranger = await browser.newContext()
  await stranger.request.post(`/api/dev/login?as=stranger${number}`)
  expect(
    (await stranger.request.delete(`/api/comments/${comments[0].id}`)).status(),
  ).toBe(404)
  await stranger.close()
  await page.goto(`/brews/${brewId}`)
  await page.getByRole('button', { name: 'Remove this comment' }).click()
  await expect(page.getByTestId('comment')).toHaveCount(0)

  // An empty comment is refused; unliking takes the like away.
  expect(
    (
      await fan.request.post(`/api/brews/${brewId}/comments`, {
        data: { body: '   ' },
      })
    ).status(),
  ).toBe(400)
  await fan.request.delete(`/api/brews/${brewId}/like`)
  const after = await (await fan.request.get(`/api/brews/${brewId}`)).json()
  expect(after.brew.likes).toBe(0)
  expect(after.brew.liked).toBe(false)
  await fan.close()
})

test('follow someone to see their brews under Following', async ({
  page,
  browser,
}) => {
  const number = unique()
  const brewer = await browser.newContext()
  await brewer.request.post(`/api/dev/login?as=followed${number}`)
  const recipe = await createRecipe(
    brewer.request,
    `Followed recipe ${number}`,
    null,
  )
  await logBrew(brewer.request, recipe.iterationId, {
    rating: 4,
    notes: `From someone you follow ${number}`,
  })
  const brewerId = await me(brewer.request)
  await brewer.close()

  // Signed out, Following asks for an account.
  await page.goto('/feed?show=following')
  await expect(
    page.getByText('Sign in to see brews from the people you follow.'),
  ).toBeVisible()

  await page.request.post(`/api/dev/login?as=follower${number}`)
  await page.goto('/feed')
  await page.getByRole('button', { name: 'Following' }).click()
  await expect(page).toHaveURL(/show=following/)
  await expect(page.getByText('Nothing yet. Follow people')).toBeVisible()

  await page.goto(`/users/${brewerId}`)
  await expect(page.getByTestId('follow-counts')).toHaveText(
    '0 followers · following 0',
  )
  await page.getByRole('button', { name: 'Follow', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Following' })).toBeVisible()
  await expect(page.getByTestId('follow-counts')).toHaveText(
    '1 follower · following 0',
  )
  await expect(page.getByRole('region', { name: 'People' })).toContainText(
    `Followed by: Test follower${number}`,
  )

  await page.goto('/feed?show=following')
  await expect(page.getByTestId('brew')).toHaveCount(1)
  await expect(page.getByTestId('brew')).toContainText(
    `From someone you follow ${number}`,
  )

  // You cannot follow yourself, and unfollowing empties the list again.
  const mine = await me(page.request)
  expect((await page.request.put(`/api/users/${mine}/follow`)).status()).toBe(
    400,
  )
  expect((await page.request.put('/api/users/nobody/follow')).status()).toBe(
    404,
  )
  await page.goto(`/users/${brewerId}`)
  await page.getByRole('button', { name: 'Following' }).click()
  await expect(
    page.getByRole('button', { name: 'Follow', exact: true }),
  ).toBeVisible()
  await page.goto('/feed?show=following')
  await expect(page.getByText('Nothing yet. Follow people')).toBeVisible()
})

test('Me shows only your own brews', async ({ page, browser }) => {
  const number = unique()
  const other = await browser.newContext()
  await other.request.post(`/api/dev/login?as=notme${number}`)
  const theirs = await createRecipe(
    other.request,
    `Their recipe ${number}`,
    null,
  )
  await logBrew(other.request, theirs.iterationId, {
    rating: 3,
    notes: `Somebody else's brew ${number}`,
  })
  await other.close()

  // Signed out, Me asks for an account.
  await page.goto('/feed?show=me')
  await expect(page.getByText('Sign in to see your own brews.')).toBeVisible()

  await page.request.post(`/api/dev/login?as=onlyme${number}`)
  await page.goto('/feed')
  await page.getByRole('button', { name: 'Me', exact: true }).click()
  await expect(page).toHaveURL(/show=me/)
  await expect(page.getByText('You have not logged a brew yet')).toBeVisible()

  const mine = await createRecipe(page.request, `My recipe ${number}`, null)
  await logBrew(page.request, mine.iterationId, {
    rating: 5,
    notes: `My own brew ${number}`,
  })
  await page.reload()
  await expect(page.getByTestId('brew')).toHaveCount(1)
  await expect(page.getByTestId('brew')).toContainText(`My own brew ${number}`)
})

test('a brew can carry a photo, which goes when the brew does', async ({
  page,
  browser,
}) => {
  const number = unique()
  await page.request.post(`/api/dev/login?as=snapper${number}`)
  const recipe = await createRecipe(
    page.request,
    `Photo recipe ${number}`,
    null,
  )

  await page.goto(`/recipes/${recipe.iterationId}`)
  await page.getByRole('button', { name: 'Log a brew' }).click()
  const dialog = page.getByRole('dialog', { name: 'Log a brew' })
  await dialog
    .getByLabel('Add a photo (optional)')
    .setInputFiles({ name: 'cup.png', mimeType: 'image/png', buffer: PNG })
  await expect(
    dialog.getByRole('img', { name: 'Your photo of this brew' }),
  ).toBeVisible()
  await dialog.getByRole('button', { name: 'Log brew' }).click()
  await expect(dialog).toHaveCount(0)

  const photo = page
    .getByTestId('brew')
    .getByRole('img', { name: /photo of this brew/ })
  await expect(photo).toBeVisible()
  const source = await photo.getAttribute('src')
  expect(source).toMatch(/^\/api\/media\/brews\//)
  expect((await page.request.get(source!)).status()).toBe(200)

  // Only the brewer can set the photo, and only an image is accepted.
  const [brew] = (
    await (
      await page.request.get(`/api/iterations/${recipe.iterationId}/brews`)
    ).json()
  ).brews
  const other = await browser.newContext()
  await other.request.post(`/api/dev/login?as=other${number}`)
  expect(
    (
      await other.request.put(`/api/brews/${brew.id}/photo`, { data: PNG })
    ).status(),
  ).toBe(403)
  await other.close()
  expect(
    (
      await page.request.put(`/api/brews/${brew.id}/photo`, {
        data: Buffer.from('not an image'),
      })
    ).status(),
  ).toBe(415)

  // Removing the brew removes the photo from storage.
  expect((await page.request.delete(`/api/brews/${brew.id}`)).status()).toBe(
    200,
  )
  expect((await page.request.get(source!)).status()).toBe(404)
})

test('profiles and coffees show brewing in numbers', async ({
  page,
  browser,
}) => {
  const number = unique()
  await page.request.post(`/api/dev/login?as=counter${number}`)
  const guji = await createRecipe(
    page.request,
    `Stats one ${number}`,
    `Stats coffee ${number}`,
  )
  const other = await createRecipe(page.request, `Stats two ${number}`, null)
  await logBrew(page.request, guji.iterationId, { rating: 5, notes: '' })
  await logBrew(page.request, guji.iterationId, { rating: 4, notes: '' })
  await logBrew(page.request, other.iterationId, { rating: null, notes: '' })

  const second = await browser.newContext()
  await second.request.post(`/api/dev/login?as=counter2${number}`)
  await logBrew(second.request, guji.iterationId, { rating: 5, notes: '' })
  await second.close()

  await page.goto(`/users/${await me(page.request)}`)
  await expect(page.getByTestId('user-stats')).toHaveText(
    // Every recipe is for a coffee, so two recipes here are two coffees.
    '3 brews of 2 recipes · 2 coffees and teas · average rating given 4.5 of 5',
  )
  const numbers = page.getByRole('region', { name: 'Brewing in numbers' })
  await expect(numbers).toContainText(
    `Stats coffee ${number} · 2 brews · rated 4.5 of 5`,
  )

  await page.goto(`/reblooms/${guji.brewableId}`)
  await expect(page.getByTestId('brewable-brewers')).toHaveText(
    'Brewed 3 times by 2 people · 3 rated',
  )
  const ratings = page.getByRole('list', { name: 'Ratings' })
  await expect(ratings.getByLabel('5 out of 5: 2')).toBeVisible()
  await expect(ratings.getByLabel('4 out of 5: 1')).toBeVisible()
  await expect(ratings.getByLabel('1 out of 5: 0')).toBeVisible()
})

test('the feed and a brew are sent as readable pages', async ({ request }) => {
  const number = unique()
  await request.post(`/api/dev/login?as=crawled${number}`)
  const recipe = await createRecipe(request, `Crawl brew <${number}>`, null)
  const brewId = await logBrew(request, recipe.iterationId, {
    rating: 4,
    notes: `Bright & <clean> ${number}`,
  })
  await request.post(`/api/brews/${brewId}/comments`, {
    data: { body: `Agreed <b>${number}</b>` },
  })

  const brew = await (await request.get(`/brews/${brewId}`)).text()
  expect(brew).toContain(
    `<title>Test crawled${number} brewed Coffee for Crawl brew &lt;${number}&gt; | ReBloomify</title>`,
  )
  expect(brew).toContain(`Bright &amp; &lt;clean&gt; ${number}`)
  expect(brew).toContain(`Agreed &lt;b&gt;${number}&lt;/b&gt;`)
  expect(brew).not.toContain(`<b>${number}</b>`)

  const feed = await (await request.get('/feed')).text()
  expect(feed).toContain('<h1>Feed</h1>')
  expect(feed).toContain(
    `Crawl brew &lt;${number}&gt; for Coffee for Crawl brew &lt;${number}&gt;`,
  )

  const missing = await request.get('/brews/nope')
  expect(missing.status()).toBe(404)
  expect(await (await request.get('/sitemap.xml')).text()).toContain(
    'https://rebloomify.com/feed',
  )
})
