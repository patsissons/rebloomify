# rebloomify

A web app (and later Android/iOS apps) for [xBloom](https://xbloom.com/) coffee machine owners: a searchable recipe catalogue, git-like recipe branches rooted on a coffee with diffs between iterations, brewing from the browser over Bluetooth, and a social brew feed.

Domains: rebloomify.com and rebloomify.app. rebloomify is not affiliated with xBloom.

## Layout

| Path            | What it is                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------- |
| `packages/core` | Pure TypeScript shared logic: canonical recipe schema (zod) and recipe diff. No DOM or Node APIs.       |
| `apps/web`      | React + Vite + Tailwind + shadcn/ui front end and a Hono API, deployed together as a Cloudflare Worker. |

The Worker (`apps/web/worker`) serves `/api/*`; everything else is the single-page app. Cloudflare bindings are declared in `apps/web/wrangler.jsonc`: `DB` (D1) and `MEDIA` (R2).

## Setup

Requires Node 22+ and pnpm (the version is pinned in `package.json`).

```sh
pnpm install
pnpm --filter @rebloomify/web exec playwright install chromium
pnpm dev
```

The dev server runs at http://localhost:4317 with the Worker, a local D1 database and a local R2 bucket (state lives in `apps/web/.wrangler`). No Cloudflare account is needed for local development.

### Deploying

Not set up yet. Before the first deploy, create the D1 database and R2 bucket and replace the placeholder `database_id` in `apps/web/wrangler.jsonc`:

```sh
cd apps/web
pnpm wrangler d1 create rebloomify
pnpm wrangler r2 bucket create rebloomify-media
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
| `pnpm lint`                | Run ESLint.                                                                 |

## Tooling notes

- TypeScript is held at 6.x because typescript-eslint does not support TypeScript 7 yet.
- `@cloudflare/vite-plugin` is held at 1.x, which reads `wrangler.jsonc`. Version 2 requires Cloudflare's newer `cf` CLI and a `cloudflare.config.ts`; migrating is a separate decision.
- Unit tests run without Vitest globals; import `describe`/`it`/`expect` from `vitest`.
