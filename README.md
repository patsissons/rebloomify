# rebloomify

A web app (and later Android/iOS apps) for [xBloom](https://xbloom.com/) coffee machine owners: a searchable recipe catalogue, git-like recipe branches rooted on a coffee with diffs between iterations, brewing from the browser over Bluetooth, and a social brew feed.

Domains: rebloomify.com and rebloomify.app. rebloomify is not affiliated with xBloom.

## Layout

| Path            | What it is                                                                                                     |
| --------------- | -------------------------------------------------------------------------------------------------------------- |
| `packages/core` | Pure TypeScript shared logic: recipe schema and diff, catalogue types and search helpers. No DOM or Node APIs. |
| `apps/web`      | React + Vite + Tailwind + shadcn/ui front end and a Hono API, deployed together as a Cloudflare Worker.        |

The Worker (`apps/web/worker`) serves `/api/*`; everything else is the single-page app. Every request runs the Worker first (for the canonical-host redirect); it serves `/api/*` itself and hands everything else to the static assets. Cloudflare bindings are declared in `apps/web/cloudflare.config.ts`: `DB` (D1), `ASSETS` and the `ADMIN_TOKEN` secret.

## The catalogue

The catalogue is link-out only. A daily scheduled job (`apps/web/worker/catalog/sync.ts`) reads the xBloom Recipe Hub's public list and stores each recipe's title, author, coffee taxonomy (origin, process, varietal, roast, flavours), machine, brewer and links. It does not store brew parameters: the hub mapper (`worker/catalog/hub.ts`) drops them, and tests assert that. Each card links to the recipe at its source. Cards show the source's like count as of the last sync, marked approximate (`~5,123 likes there`), separately from ReBloomify's own favourite count.

- `GET /api/catalog` — search and filter (`q`, `machine`, `cupType`, `type`, `author` = `official`|`community`, `tags` and `notTags` as comma-separated lists, `sort`, `page`). A recipe must carry every tag in `tags` and none in `notTags`, ignoring case. Plain tags match origins, varietals, processes and flavours as written. Namespaced tags match one attribute: `roast:light|medium-light|medium|medium-dark|dark`, and `origin:<region>` for a normalised growing region such as `origin:Ethiopia` or `origin:Ethiopia/Guji`.
- `GET /api/catalog/facets` — filter values with counts.
- `GET /api/catalog/tags?q=` — live tag search (partial, case-insensitive; up to 12 matches, prefix matches first). It reads the `catalog_tags` index, which is rebuilt at the end of every sync.

### Growing regions

Sources describe origin as free text in many spellings and languages. `growingRegions` in `packages/core/src/regions.ts` normalises it to a country (`Ethiopia`) and, where the text names a well-known area, a country and area (`Ethiopia/Guji`). An area always implies its country, a blend yields several countries, and recipes with no origin fall back to their title. Add spellings or areas to the table in that file; a resync applies them. Roaster location is not captured: the sources' recipe lists do not say who roasted the coffee.

## Branches and iterations

A branch is a line of recipe iterations for one coffee, and an iteration is an immutable saved recipe (like a commit).

- **Upstream branches** hold a recipe exactly as published at its source, as a single iteration with no owner. They are created on demand, when a signed-in user saves a remix of a catalogue recipe or favourites it: the Worker fetches that one recipe from xBloom (`apps/web/worker/branches`) and stores it. Opening a recipe in the remix editor only fetches it for viewing (`GET /api/catalog/:id/recipe`); nothing is stored unless the remix is saved.
- **User branches** are forked from an iteration on another branch, or written from scratch (**New recipe**, `/new`), in which case they are roots with no origin. Saving in the remix editor creates a branch (or, on your own branch, adds an iteration on top of the latest).
- **Details** on a user branch are the owner's to fill in: a description, and the coffee's name, roaster, roaster location ("City, Country"), growing region, process and variety. They are set when saving a remix and can be changed later (`PATCH /api/branches/:id`). Roaster details exist only on user branches, because the sources do not say who roasted a coffee.
- **Favourites come in two kinds.** A catalogue favourite bookmarks a catalogue recipe and stores it. An iteration favourite marks one exact iteration of any branch (the heart on the branch page); it is counted per iteration and listed on the user's page with a link straight to that iteration (`/branches/:id?iteration=:iterationId`).
- **Community recipes** that name the official xBloom recipe they relate to become a fork of that recipe's upstream branch. Ones that name nothing are roots of their own.
- The remix editor (`apps/web/src/recipes/RecipeEditor.tsx`) uses stepper-and-slider dials, a pour timeline (width = share of water, colour = temperature) with one pour selected for editing, and a water check that can scale the pours to the dose × ratio target or, when a half-step ratio fits exactly, set the ratio from the pours. Ranges come from `STUDIO_LIMITS` in `packages/core/src/recipe.ts`, derived from xBloom's official Studio recipes (list data for all of them, full records for a 600-recipe sample). Temperatures below 40 °C and above 95 °C are xBloom's room-temperature and boiling settings, not errors. Undo (rapid edits count as one step) and Reset sit above Save. Values outside them, or pours that do not add up to dose × ratio exactly, are listed in an "xBloom compatibility" note but can still be saved; what the machine does with them is untested.
- The branch page shows the history and a diff between any two iterations, including the one the branch was forked from.

API: `GET /api/catalog/:id/recipe`, `PUT`/`DELETE /api/catalog/:id/favourite`, `GET /api/me/favourites`, `GET /api/me/branches`, `GET /api/branches/:id`, `GET /api/iterations/:id`, `POST /api/branches`, `POST /api/branches/:id/iterations`, `POST`/`DELETE /api/iterations/:id/publish`, `PUT`/`DELETE /api/iterations/:id/favourite`, `POST /api/iterations/:id/hub-share`, and `/api/hub/*` (connection, connect, criteria). Writes need a session; only a branch's owner can add iterations.

### Publishing to xBloom

xBloom's Recipe Hub only accepts recipes that already exist in an xBloom account (its share form takes a link from the xBloom app and its brew parameters are not editable). So publishing is a guided hand-off, done by the user at every step:

1. The branch owner opens **Publish to xBloom** on an iteration and recreates the recipe in the xBloom app from the values shown.
2. They paste the app's share link back. The Worker fetches that recipe and compares it with the iteration (`publishIteration` in `apps/web/worker/branches/store.ts`); differences are listed so they can be fixed, or the user can link anyway.
3. They share the same link on the hub themselves. Once the daily sync sees the hub listing (matched by xBloom's recipe id), the iteration links to it.

ReBloomify never signs in to xBloom. Step 3 can also be done for the user (`apps/web/worker/hub`). They connect their xBloom hub account once by scanning a QR code in the xBloom app (the hub's own "log in with the app" flow, so no password is involved), fill in the hub's bean details on ReBloomify, and the Worker submits the hub's share form with the linked share link. The hub reads the brew parameters from that link itself.

- The hub session is stored encrypted (AES-GCM, key in the `HUB_SESSION_KEY` Worker secret: 32 random bytes, base64) and is deleted when the user disconnects or the hub says it has ended. Without the secret the feature is off and only the by-hand route is shown.
- These are the hub website's own undocumented calls and may change; the by-hand route remains.
- Not automated: creating the recipe in the user's xBloom account (step 1). The app's API needs an app session, which is only known to come from an email-and-password sign-in; a test of whether the hub's QR session works there was inconclusive.
- Bluetooth is unlikely to help with step 1: community tools treat sending a recipe to the machine and syncing recipes to the app account as separate things. To be confirmed on hardware.

Tea recipes cannot be ingested yet (they use steeps, not pours), and some xBloom share links come back without pours; both show a message instead of opening the editor.

## Recipe photos

A recipe (branch) can carry one photo, normally of the coffee bag. It is added in "About the coffee" by clicking to choose a file, dropping an image on the box, or pasting an image, and it is saved with the recipe whether or not AI is used.

- **Processed in the browser first** (`apps/web/src/lib/image.ts`): scaled so the longest edge is at most 1280 px and re-encoded as JPEG. The original is never uploaded, and re-encoding drops embedded metadata such as location.
- **Stored in R2** (`MEDIA` bucket, `apps/web/worker/media`): `PUT`/`DELETE /api/branches/:id/photo` (owner only), served from `/api/media/…` with a long cache lifetime. The server accepts only real JPEG, PNG or WebP data up to 2 MB, judged by the bytes rather than the claimed type.
- **Needs R2 enabled on the Cloudflare account.** Until it is, deploy with `REBLOOMIFY_MEDIA=off` (see Deploying): the binding is left out, `/api/media` reports uploads as unavailable, and the form says the photo will not be kept.

## Bag scanning (AI, bring your own key)

The coffee details on a recipe can be filled in from a photo of the bag (`apps/web/worker/ai`, `apps/web/src/branches/ScanBag.tsx`).

- AI runs on each user's own provider account; ReBloomify pays for no AI usage. Providers are connector modules: described in `AI_PROVIDERS` (`packages/core/src/ai.ts`) and implemented behind the `AiProvider` interface in `apps/web/worker/ai/providers.ts`. OpenRouter is the first. A user has one connected provider at a time.
- Connecting happens on the **Settings** page (`/settings`, "AI connections"): either approve access at the provider (OAuth PKCE: `GET /api/ai/connect/:provider`, then `/api/ai/callback`) or paste an existing API key (`PUT /api/ai/key`), which is checked with the provider before it is saved.
- The key is stored encrypted under the same Worker secret as hub sessions (`HUB_SESSION_KEY`) and is deleted on disconnect or when OpenRouter rejects it.
- `POST /api/ai/scan-label` takes a downscaled photo (data URL), sends it to a small vision model (`LABEL_SCAN_MODEL`) and returns coffee name, roaster, roaster location, growing region, process and variety. Fields the bag does not show come back null and are left as they were. Scanning reads the same photo that is saved with the recipe.
- Tests use a stand-in for OpenRouter (`worker/ai/devAiFetcher.ts`).

## Sign-in

Accounts use the lgtm.page identity broker (`https://auth.lgtm.page`, OpenID Connect with GitHub and Google). rebloomify has no OAuth apps or secrets of its own. The Worker runs the authorization-code + PKCE flow (`apps/web/worker/auth`), verifies the broker's signed identity token, and then keeps its own 30-day session in D1 behind an HttpOnly cookie.

- `GET /api/auth/login?provider=github|google&return_to=/path` starts sign-in; `GET /api/auth/callback` finishes it.
- `GET /api/auth/me` returns `{ user }` (null when signed out); `POST /api/auth/logout` ends the session and returns the broker logout URL to visit.
- Users are keyed on the broker's `sub` (`github:<id>` or `google:<sub>`), so the same person signing in through both providers is two accounts.

`rebloomify` is registered in the lgtm.page app registry (`shared/apps.ts` in the lgtm repo) with `https://rebloomify.com/`. The broker allows redirects to that one origin plus `http://localhost`, so production sign-in must happen on the canonical domain; local development can sign in through the real broker too. `POST /api/dev/login` (dev server only) signs in a fixture user without it.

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

The dev server runs at http://localhost:5173 with the Worker and a local D1 database (state lives in `apps/web/.cloudflare`). No Cloudflare account is needed for local development.

### Deploying

Production is https://rebloomify.com (canonical). `www.rebloomify.com`, `rebloomify.app` and `www.rebloomify.app` are attached to the same Worker, which redirects them to the canonical host; sign-in only works there. Custom domains and their DNS records are declared in `apps/web/cloudflare.config.ts` and created by the deploy.

```sh
cd apps/web
pnpm cf auth login          # once per machine
pnpm db:migrate:remote      # apply new D1 migrations to production
pnpm run deploy             # build and deploy the Worker
```

Deploys are manual for now; CI only validates.

The catalogue syncs daily at 04:17 UTC. To run it immediately:

```sh
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" https://rebloomify.com/api/admin/sync
```

`ADMIN_TOKEN` is a Worker secret (`pnpm cf workers secrets update ADMIN_TOKEN --worker rebloomify --type secret_text --text …`). `/api/admin/*` returns 404 when it is not set. For local development, put `ADMIN_TOKEN=…` in `apps/web/.dev.vars` (git-ignored).

Recipe photos need R2. Until R2 is enabled on the Cloudflare account, deploy with the photo bucket left out:

```sh
REBLOOMIFY_MEDIA=off pnpm run deploy
```

Once R2 is enabled, create the bucket (`pnpm cf r2 buckets create --name rebloomify-media`) and deploy without that variable.

## Scripts

Run from the repository root.

| Script                             | What it does                                                                                 |
| ---------------------------------- | -------------------------------------------------------------------------------------------- |
| `pnpm dev`                         | Start the web app and Worker for local development.                                          |
| `pnpm test`                        | Run unit tests (Vitest) in every package.                                                    |
| `pnpm test:e2e`                    | Run Playwright end-to-end tests against the dev server.                                      |
| `pnpm validate:quick`              | Format check, type check, lint and unit tests.                                               |
| `pnpm validate`                    | `validate:quick`, then the e2e tests. Used in CI.                                            |
| `pnpm format-and-validate`         | Format with Prettier, then `validate`. Run before every commit.                              |
| `pnpm format`                      | Format with Prettier.                                                                        |
| `pnpm typecheck`                   | Type-check every package (regenerates Worker binding types for `apps/web`).                  |
| `pnpm --filter @rebloomify/web og` | Regenerate the link-preview image and touch icon in `apps/web/public` from the favicon mark. |
| `pnpm lint`                        | Run oxlint.                                                                                  |

### Database changes

The schema is defined in `apps/web/worker/db/schema.ts` (Drizzle). After changing it, run `pnpm --filter @rebloomify/web db:generate` to write a new SQL file to `apps/web/migrations`, then `db:migrate:local`. The full-text search table (`catalog_fts`) is hand-written SQL because Drizzle does not model virtual tables; it is derived data and can be rebuilt from `catalog_entries`.

## Tooling notes

- Linting uses [oxlint](https://oxc.rs/docs/guide/usage/linter) (configured in `.oxlintrc.json`) rather than ESLint, because typescript-eslint does not support TypeScript 7.
- Cloudflare tooling is the `cf` CLI with `@cloudflare/vite-plugin` 2.x, configured in `apps/web/cloudflare.config.ts`. There is no `wrangler.jsonc`. Worker binding types are generated into `apps/web/.cloudflare/types` by `cf workers types` (run as part of `pnpm typecheck`) and are not committed.
- The dev server uses port 5173 with `strictPort`, so it fails rather than moving to another port if 5173 is taken.
- Unit tests run without Vitest globals; import `describe`/`it`/`expect` from `vitest`.
