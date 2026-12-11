# rebloomify

A web app (and later Android/iOS apps) for [xBloom](https://xbloom.com/) coffee machine owners: a searchable recipe catalogue, git-like recipe branches rooted on a coffee with diffs between iterations, brewing from the browser over Bluetooth, and a social brew feed.

Domains: rebloomify.com and rebloomify.app. rebloomify is not affiliated with xBloom.

## Layout

| Path            | What it is                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------- |
| `packages/core` | Pure TypeScript shared logic: canonical recipe schema (zod) and recipe diff. No DOM or Node APIs.       |
| `apps/web`      | React + Vite + Tailwind + shadcn/ui front end and a Hono API, deployed together as a Cloudflare Worker. |

The Worker (`apps/web/worker`) serves `/api/*`; everything else is the single-page app. Cloudflare bindings are declared in `apps/web/cloudflare.config.ts`: `DB` (D1) and `MEDIA` (R2).

## Setup

Requires pnpm (the version is pinned in `package.json`) and a Node version supported by Cloudflare's `cf` CLI: 22.23+, 24.22+ or 26.12+.

```sh
pnpm install
pnpm --filter @rebloomify/web exec playwright install chromium
pnpm dev
```

The dev server runs at http://localhost:5173 with the Worker, a local D1 database and a local R2 bucket (state lives in `apps/web/.cloudflare`). No Cloudflare account is needed for local development.

### Deploying

Not set up yet. Before the first deploy, create the D1 database and R2 bucket and replace the placeholder D1 `id` in `apps/web/cloudflare.config.ts`:

```sh
cd apps/web
pnpm cf d1 create --help   # then create the `rebloomify` database
pnpm cf r2 --help          # then create the `rebloomify-media` bucket
pnpm run deploy
```

## Scripts

Run from the repository root.

| Script                     | What it does                                                                |
| -------------------------- | --------------------------------------------------------------------------- |
| `pnpm dev`                 | Start the web app and Worker for local development.                         |
| `pnpm test`                | Run unit tests (Vitest) in every package.                                   |
| `pnpm test:e2e`            | Run Playwright end-to-end tests against the dev server.                     |
| `pnpm validate:quick`      | Format check, type check, lint and unit tests.                              |
| `pnpm validate`            | `validate:quick`, then the e2e tests. Used in CI.                           |
| `pnpm format-and-validate` | Format with Prettier, then `validate`. Run before every commit.             |
| `pnpm format`              | Format with Prettier.                                                       |
| `pnpm typecheck`           | Type-check every package (regenerates Worker binding types for `apps/web`). |
| `pnpm lint`                | Run oxlint.                                                                 |

## Tooling notes

- Linting uses [oxlint](https://oxc.rs/docs/guide/usage/linter) (configured in `.oxlintrc.json`) rather than ESLint, because typescript-eslint does not support TypeScript 7.
- Cloudflare tooling is the `cf` CLI with `@cloudflare/vite-plugin` 2.x, configured in `apps/web/cloudflare.config.ts`. There is no `wrangler.jsonc`. Worker binding types are generated into `apps/web/.cloudflare/types` by `cf workers types` (run as part of `pnpm typecheck`) and are not committed.
- The dev server uses port 5173 with `strictPort`, so it fails rather than moving to another port if 5173 is taken.
- Unit tests run without Vitest globals; import `describe`/`it`/`expect` from `vitest`.
