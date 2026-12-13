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
