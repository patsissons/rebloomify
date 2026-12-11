// Apply D1 migrations to the local development database.
// `cf d1 migrations apply --local` talks to the running dev server, so
// `pnpm dev` must be running first.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const config = readFileSync(
  new URL('../cloudflare.config.ts', import.meta.url),
  'utf8',
)
const id = /D1_DATABASE_ID\s*=\s*'([^']+)'/.exec(config)?.[1]
if (!id) throw new Error('D1_DATABASE_ID not found in cloudflare.config.ts')

execFileSync(
  'pnpm',
  ['exec', 'cf', 'd1', 'migrations', 'apply', id, '--local'],
  {
    stdio: 'inherit',
    cwd: new URL('..', import.meta.url),
  },
)
