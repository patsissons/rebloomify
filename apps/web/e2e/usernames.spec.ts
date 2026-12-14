import { expect, test } from '@playwright/test'

// Usernames: a short address for a profile. The local database is not reset
// between runs, so each test uses names with a number of their own.

const unique = () =>
  `${Date.now() % 1e10}${Math.floor(Math.random() * 900) + 100}`

test('a person chooses a username and shares the short address', async ({
  page,
  browser,
  request,
}) => {
  const number = unique()
  const username = `brewer-${number}`
  await page.request.post(`/api/dev/login?as=named${number}`)
  const { user } = await (await page.request.get('/api/auth/me')).json()
  expect(user.username).toBeNull()

  // Without a username, both address forms take the id.
  await page.goto(`/u/${user.id}`)
  await expect(
    page.getByRole('heading', { name: `Test named${number}` }),
  ).toBeVisible()

  await page.goto('/me')
  const form = page.getByRole('form', { name: 'Username' })
  const field = form.getByLabel('Username')

  // Names that break the rules are refused with the reason.
  await field.fill('no spaces')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form.getByRole('alert')).toContainText('Use only letters')
  await field.fill('admin')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form.getByRole('alert')).toContainText('not available')

  // Capitals are accepted and stored in lower case.
  await field.fill(`Brewer-${number}`)
  await expect(form).toContainText(`/u/${username}`)
  // The address stays on one line, even on a narrow phone.
  const address = form.getByTestId('username-address')
  await expect(address).toHaveCSS('white-space', 'nowrap')
  await field.fill('a'.repeat(30))
  await page.setViewportSize({ width: 360, height: 700 })
  const lineHeight = await address.evaluate((element) =>
    parseFloat(getComputedStyle(element).lineHeight),
  )
  expect((await address.boundingBox())!.height).toBeLessThan(lineHeight * 1.9)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true)
  await page.setViewportSize({ width: 1280, height: 720 })
  await field.fill(`Brewer-${number}`)
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form.getByRole('status')).toContainText('Saved')
  await expect(field).toHaveValue(username)

  // The profile link now uses it, and so does the profile's address.
  await page.getByRole('link', { name: 'See your public profile' }).click()
  await expect(page).toHaveURL(new RegExp(`/u/${username}$`))
  await expect(
    page.getByRole('heading', { name: `Test named${number}` }),
  ).toBeVisible()
  await expect(page.getByTestId('profile-username')).toHaveText(`@${username}`)
  // The profile can be shared by its short address.
  const stack = page.getByTestId('share-stack')
  await stack.getByRole('button', { name: 'QR code for your profile' }).click()
  await expect(page.getByRole('dialog').getByTestId('share-url')).toHaveText(
    new RegExp(`/u/${username}$`),
  )
  await page.keyboard.press('Escape')
  await expect(
    stack.getByRole('button', { name: 'Copy link to your profile' }),
  ).toBeVisible()
  await expect(
    stack.getByRole('button', { name: 'Share your profile' }),
  ).toBeVisible()

  // The address by id still works and moves to the short one.
  await page.goto(`/users/${user.id}`)
  await expect(page).toHaveURL(new RegExp(`/u/${username}$`))

  // So does the long form with the username.
  await page.goto(`/users/${username}`)
  await expect(page).toHaveURL(new RegExp(`/u/${username}$`))
  await expect(page.getByTestId('profile-username')).toBeVisible()

  // Search engines are told the short address is the one to index.
  const html = await (await request.get(`/users/${user.id}`)).text()
  expect(html).toContain(
    `<link rel="canonical" href="https://rebloomify.com/u/${username}"`,
  )
  expect((await request.get(`/u/${username}`)).status()).toBe(200)

  // Nobody else can take it.
  const other = await browser.newContext()
  await other.request.post(`/api/dev/login?as=second${number}`)
  const otherPage = await other.newPage()
  await otherPage.goto('/me')
  const otherForm = otherPage.getByRole('form', { name: 'Username' })
  await otherForm.getByLabel('Username').fill(username)
  await otherForm.getByRole('button', { name: 'Save' }).click()
  await expect(otherForm.getByRole('alert')).toContainText(
    'Someone else already has that username',
  )

  // Removing it frees the name and the short address stops working.
  await page.goto('/me')
  await form.getByRole('button', { name: 'Remove' }).click()
  await expect(form.getByRole('status')).toContainText('Username removed')
  expect((await request.get(`/api/users/${username}`)).status()).toBe(404)
  await otherForm.getByRole('button', { name: 'Save' }).click()
  await expect(otherForm.getByRole('status')).toContainText('Saved')
  await other.close()
})

test('setting a username needs a signed-in person', async ({ request }) => {
  const response = await request.put('/api/auth/username', {
    data: { username: 'someone' },
  })
  expect(response.status()).toBe(401)
})
