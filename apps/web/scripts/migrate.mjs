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

const target = process.argv.includes('--local') ? ['--local'] : []
const cwd = new URL('..', import.meta.url)
const cf = (...args) => [
  'exec',
  'cf',
  'd1',
  'migrations',
  ...args,
  id,
  ...target,
]

console.log(
  `Applying migrations to the ${target.length ? 'local' : 'PRODUCTION'} database ${id}`,
)
execFileSync('pnpm', cf('apply'), { stdio: 'inherit', cwd })

// Do not trust a quiet run: fail unless nothing is left to apply.
const pending = execFileSync('pnpm', cf('list'), { encoding: 'utf8', cwd })
if (/\.sql/.test(pending)) {
  console.error(`Migrations are still pending:\n${pending}`)
  process.exit(1)
}
console.log('All migrations are applied.')
