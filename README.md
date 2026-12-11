# rebloomify

A web app (and later Android/iOS apps) for [xBloom](https://xbloom.com/) coffee machine owners: a searchable recipe catalogue, git-like recipe branches rooted on a coffee with diffs between iterations, brewing from the browser over Bluetooth, and a social brew feed.

Domains: rebloomify.com and rebloomify.app. rebloomify is not affiliated with xBloom.

## Layout

| Path            | What it is                                                                                                     |
| --------------- | -------------------------------------------------------------------------------------------------------------- |
| `packages/core` | Pure TypeScript shared logic: recipe schema and diff, catalogue types and search helpers. No DOM or Node APIs. |
| `apps/web`      | React + Vite + Tailwind + shadcn/ui front end and a Hono API, deployed together as a Cloudflare Worker.        |

The Worker (`apps/web/worker`) serves `/api/*`; everything else is the single-page app. Cloudflare bindings are declared in `apps/web/cloudflare.config.ts`: `DB` (D1) and `MEDIA` (R2).

## The catalogue

The catalogue is link-out only. A daily scheduled job (`apps/web/worker/catalog/sync.ts`) reads the xBloom Recipe Hub's public list and stores each recipe's title, author, coffee taxonomy (origin, process, varietal, roast, flavours), machine, brewer and links. It does not store brew parameters: the hub mapper (`worker/catalog/hub.ts`) drops them, and tests assert that. Each card links to the recipe at its source.

- `GET /api/catalog` — search and filter (`q`, `machine`, `cupType`, `roast`, `process`, `type`, `sort`, `page`).
- `GET /api/catalog/facets` — filter values with counts.

## Sign-in

Accounts use the lgtm.page identity broker (`https://auth.lgtm.page`, OpenID Connect with GitHub and Google). rebloomify has no OAuth apps or secrets of its own. The Worker runs the authorization-code + PKCE flow (`apps/web/worker/auth`), verifies the broker's signed identity token, and then keeps its own 30-day session in D1 behind an HttpOnly cookie.

- `GET /api/auth/login?provider=github|google&return_to=/path` starts sign-in; `GET /api/auth/callback` finishes it.
- `GET /api/auth/me` returns `{ user }` (null when signed out); `POST /api/auth/logout` ends the session and returns the broker logout URL to visit.
- Users are keyed on the broker's `sub` (`github:<id>` or `google:<sub>`), so the same person signing in through both providers is two accounts.

Sign-in only completes once `rebloomify` is registered in the lgtm.page app registry (`shared/apps.ts` in the lgtm repo) with the site's canonical URL. The broker allows redirects to that one origin plus `http://localhost`, so production sign-in must happen on the canonical domain. Until then, `POST /api/dev/login` (dev server only) signs in a fixture user.

## Setup

Requires pnpm (the version is pinned in `package.json`) and a Node version supported by Cloudflare's `cf` CLI: 22.23+, 24.22+ or 26.12+.

```sh
pnpm install
pnpm --filter @rebloomify/web exec playwright install chromium
pnpm dev
```

With the dev server running, in a second terminal, create the local database tables and (optionally) load the real catalogue:

```sh
pnpm --filter @rebloomify/web db:migrate:local
curl -X POST http://localhost:5173/api/dev/sync   # ~8 requests to the xBloom hub
```

`/api/dev/*` routes exist only in the dev server, never in a production build.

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

### Database changes

The schema is defined in `apps/web/worker/db/schema.ts` (Drizzle). After changing it, run `pnpm --filter @rebloomify/web db:generate` to write a new SQL file to `apps/web/migrations`, then `db:migrate:local`. The full-text search table (`catalog_fts`) is hand-written SQL because Drizzle does not model virtual tables; it is derived data and can be rebuilt from `catalog_entries`.

## Tooling notes

- Linting uses [oxlint](https://oxc.rs/docs/guide/usage/linter) (configured in `.oxlintrc.json`) rather than ESLint, because typescript-eslint does not support TypeScript 7.
- Cloudflare tooling is the `cf` CLI with `@cloudflare/vite-plugin` 2.x, configured in `apps/web/cloudflare.config.ts`. There is no `wrangler.jsonc`. Worker binding types are generated into `apps/web/.cloudflare/types` by `cf workers types` (run as part of `pnpm typecheck`) and are not committed.
- The dev server uses port 5173 with `strictPort`, so it fails rather than moving to another port if 5173 is taken.
- Unit tests run without Vitest globals; import `describe`/`it`/`expect` from `vitest`.
