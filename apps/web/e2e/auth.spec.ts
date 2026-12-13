import { expect, test } from '@playwright/test'

test('signed-out visitors are offered sign-in via the identity broker', async ({
  page,
  request,
}) => {
  await page.goto('/?q=test+roasters')
  await page.getByRole('button', { name: 'Sign in' }).click()
  const dialog = page.getByRole('dialog', { name: 'Sign in to ReBloomify' })
  await expect(
    dialog.getByRole('link', { name: 'Continue with Google' }),
  ).toHaveAttribute(
    'href',
    '/api/auth/login?provider=google&return_to=%2F%3Fq%3Dtest%2Broasters',
  )
  await expect(
    dialog.getByRole('link', { name: 'Continue with GitHub' }),
  ).toBeVisible()

  // Follow the login redirect without leaving the test server.
  const response = await request.get(
    '/api/auth/login?provider=github&return_to=/x',
    {
      maxRedirects: 0,
    },
  )
  expect(response.status()).toBe(302)
  const target = new URL(response.headers()['location']!)
  expect(target.origin + target.pathname).toBe(
    'https://auth.lgtm.page/authorize',
  )
  expect(target.searchParams.get('client_id')).toBe('rebloomify')
  expect(target.searchParams.get('provider')).toBe('github')
  expect(target.searchParams.get('redirect_uri')).toBe(
    'http://localhost:5173/api/auth/callback',
  )
  expect(target.searchParams.get('code_challenge_method')).toBe('S256')
})

test('a callback without a matching sign-in attempt is refused', async ({
  page,
}) => {
  await page.goto('/api/auth/callback?code=stolen&state=guess')

  await expect(page).toHaveURL(/\/\?signin=failed$/)
  await expect(page.getByRole('alert')).toContainText(
    'Sign-in did not complete',
  )
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
})

test('a signed-in user sees their name and can sign out', async ({ page }) => {
  // Dev-only shortcut that creates a real session for a fixture user.
  expect((await page.request.post('/api/dev/login')).ok()).toBe(true)
  // Stand in for the broker's logout page, which redirects back to the site.
  await page.route('https://auth.lgtm.page/logout**', (route) =>
    route.fulfill({
      status: 302,
      headers: { location: 'http://localhost:5173/' },
    }),
  )

  await page.goto('/')
  // The menu shows the first name only.
  const menu = page.getByTestId('account-menu')
  await expect(menu.getByText('Test', { exact: true })).toBeVisible()
  await expect(menu).not.toContainText('Brewer')

  // On the narrowest phones the top bar stays on one row, inside the page.
  await page.setViewportSize({ width: 320, height: 640 })
  const boxes = await Promise.all(
    [
      page.getByRole('link', { name: 'ReBloomify', exact: true }),
      page.getByRole('link', { name: 'New recipe' }),
      menu,
    ].map((part) => part.boundingBox()),
  )
  const middles = boxes.map((box) => box!.y + box!.height / 2)
  expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(4)
  expect(boxes[2]!.x + boxes[2]!.width).toBeLessThanOrEqual(320)
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320)
  await page.setViewportSize({ width: 1280, height: 720 })
  expect(await (await page.request.get('/api/auth/me')).json()).toMatchObject({
    user: { name: 'Test Brewer', provider: 'dev' },
  })

  await page.getByTestId('account-menu').click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()

  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  expect(await (await page.request.get('/api/auth/me')).json()).toEqual({
    user: null,
  })
})
