import { expect, test } from '@playwright/test'

test('home page loads and reaches the Worker API', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByRole('heading', { name: 'rebloomify' })).toBeVisible()
  await expect(page.getByRole('status')).toHaveText('API status: unknown')

  await page.getByRole('button', { name: 'Check API' }).click()

  await expect(page.getByRole('status')).toHaveText('API status: ok')
})

test('API health endpoint responds', async ({ request }) => {
  const response = await request.get('/api/health')

  expect(response.ok()).toBe(true)
  expect(await response.json()).toEqual({ ok: true, service: 'rebloomify' })
})
