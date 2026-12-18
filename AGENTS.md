# Agent working rules

After making changes from a prompt and BEFORE committing:

1. Author new tests covering the changes being made.
2. Update any documentation affected by the changes (`README.md`, this file, code comments).
3. Run `pnpm format-and-validate` from the repository root and repair any regressions in-line. This includes the Playwright e2e suite — never skip it.

## Project conventions

- pnpm workspace: shared logic goes in `packages/core` (pure TypeScript, no DOM or Node APIs, so it can be reused by the Worker, the browser and future mobile apps); the web app and its Worker API live in `apps/web`.
- Vitest runs with globals off: import `describe`, `it`, `expect` from `vitest`. `apps/web/vitest.setup.ts` registers Testing Library cleanup explicitly; keep it.
- Cloudflare config is `apps/web/cloudflare.config.ts` (the `cf` CLI, not Wrangler). After changing it, run `pnpm typecheck`, which regenerates the uncommitted binding types in `apps/web/.cloudflare/types`.
- Linting is oxlint (`.oxlintrc.json`), not ESLint.
- The dev server uses port 5173 (`apps/web/vite.config.ts`); `apps/web/playwright.config.ts` must match.
- Recipes from xBloom-run sources are link-out only: store title, coffee, roaster, tags and the link. Full recipe parameters may be fetched and stored only when a user favourites, brews, keeps or iterates on that recipe; what is stored belongs to that user. Reading a recipe without storing it is allowed for one viewing (the view page, the remix editor) and as evidence for one AI draft, where the browser fetches it from xBloom itself (`collectDraftEvidence`); in development that fetch goes to a stand-in at `/api/dev/xbloom/`.
- Database schema changes go through `apps/web/worker/db/schema.ts` and `pnpm --filter @rebloomify/web db:generate`; never edit an applied migration file.
- E2e tests seed fixture catalogue entries from `apps/web/e2e/fixtures/hub-items.json` and must not call xBloom or depend on a locally synced catalogue.
- Sign-in goes through the lgtm.page identity broker (`apps/web/worker/auth/oidc.ts`). Tests never contact it: unit tests inject keys and a token endpoint, e2e uses the dev-only `POST /api/dev/login`.
- New rows get ULID primary keys from `ulid()` in `apps/web/worker/lib/id.ts` (time-sortable text ids), not UUIDs or autoincrement. Ids are not secrets; anything unguessable needs its own random token.
- E2e recipe records come from `apps/web/e2e/fixtures/share-records.json` via the dev-only fixture fetcher (share ids starting with `TEST`). The local e2e database is not reset between runs, so tests must tolerate data left by earlier runs.
- A share id of the form `TESTDYN<digits>` (or `TESTDYNX<digits>` for a recipe that names no coffee) makes the fixture fetcher invent a recipe with that number as its xBloom recipe id. Use one with a number of its own when a test needs a recipe that no earlier run has stored.
- The model is three things: a brewable (a coffee or tea, owned by its creator) has iterations (recipes; one root, every other based on exactly one other iteration of the same brewable), and an iteration has brews. There is no "branch" entity. Anything that saves, changes or deletes a recipe or a brewable goes through `apps/web/worker/recipes/store.ts` and `apps/web/worker/brewables/store.ts`, which hold the rules: owners can change or delete their own until another user has brewed it or owns or has brewed something that descends from it; recipes and brewables stored from xBloom are never changed, only deleted or iterated on; operators (`/api/admin/*`) can do anything.
- Store functions (the SQL in `apps/web/worker/**/store.ts`) are unit-tested against a real SQLite database with the migrations applied: `testDatabase()` in `apps/web/worker/testing/d1.ts`. Prefer that to e2e for rules and edge cases.
- Anything people write that others see (comments, notes, names) is plain text: render it as text in React, and escape it in `worker/seo/pages.ts`. Anything people can post must be removable by its author and by an operator (`/api/admin/*`).
- A person's page can be asked for by id or by username (`getPublicUser`). Build its address with `profilePath` (core) where the username is to hand; everything else in the API takes the id.
- Every brewable made here has a catalogue entry (source `rebloomify`) unless an xBloom listing stands for it. Anything that creates, changes, merges or deletes a brewable must call `syncBrewableEntry` (`apps/web/worker/catalog/reblooms.ts`); the store functions already do.
- Coffees made by e2e tests are in the catalogue next to the fixtures, and test accounts are all named "Test …", so a test that means the xBloom fixtures searches for something only they contain (their author is "Testbed Roasters") or adds `author=official` or `author=community`.
- Tests never contact xBloom's hub: the dev server uses a stand-in (`apps/web/worker/hub/devHubFetcher.ts`) that approves QR logins and records submitted shares at `/api/dev/hub-shares`.
- Tests never call OpenRouter or fetch a roaster's page: the dev server uses a stand-in for both (`apps/web/worker/ai/devAiFetcher.ts`; pages come from `https://roaster.test/…`). Coffee names containing `Overloaded`, `Searchless` or `Unsearchable` make the stand-in fail in the ways their names say; those words are ignored in what a person writes in a draft's notes box. The stand-in adds "Notes were read." and "The recipe given was adjusted." to a draft's notes when the prompt held them.
- Anything fetched on a person's say-so (a roaster's page) goes through `readPage` (`apps/web/worker/ai/context.ts`), which only fetches public `https` addresses and hands the model text marked as information, not instructions. Anything a person writes for a model (a draft's notes) goes into the prompt the same way: between markers, marked as information, and passed through `fenced` (`apps/web/worker/ai/openrouter.ts`) so it cannot close its block.
- Public pages (recipes, coffees, profiles, brews, the feed, ReBlooms) are also rendered by the Worker for search engines (`apps/web/worker/seo/pages.ts`). When one of those pages gains something worth finding, add it there too, and pass every piece of text through `escapeHtml`.
