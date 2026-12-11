// Apply D1 migrations: `--local` targets the local development database,
// no flag targets production.
// The local form talks to the running dev server, so `pnpm dev` must be
// running first. The production form needs `cf auth login`.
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
