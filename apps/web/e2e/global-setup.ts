import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { FullConfig } from '@playwright/test'

/**
 * Runs after the dev server is up: apply D1 migrations to the local database
 * and load fixture catalogue entries (no calls to xBloom).
 */
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL
  if (!baseURL) throw new Error('baseURL is not configured')

  execFileSync(
    'node',
    [
      fileURLToPath(new URL('../scripts/migrate.mjs', import.meta.url)),
      '--local',
    ],
    { stdio: 'inherit' },
  )

  const items = readFileSync(
    new URL('./fixtures/hub-items.json', import.meta.url),
    'utf8',
  )
  const response = await fetch(`${baseURL}/api/dev/seed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: items,
  })
  if (!response.ok) {
    throw new Error(
      `Seeding failed: ${response.status} ${await response.text()}`,
    )
  }
}
