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

Sources describe origin as free text in many spellings and languages. `growingRegions` in `packages/core/src/regions.ts` normalises it to a country (`Ethiopia`) and, where the text names a well-known area, a country and area (`Ethiopia/Guji`). An area always implies its country, a blend yields several countries, and recipes with no origin fall back to their title. Add spellings or areas to the table in that file; a resync applies them. Roaster location is not captured, and the sources' recipe lists do not say who roasted the coffee (a recipe's full record sometimes does: see Tea, below).

## Looking at a catalogue recipe

**View** on a catalogue card shows a recipe's settings and pours without changing or keeping it (`/recipes/entry/:id`, `EntryViewPage.tsx`). Like opening the remix editor, it fetches the recipe from xBloom for that one viewing and stores nothing, and it needs an account. A recipe that is already stored opens its own page (`/branches/:id`) instead.

## Branches and iterations

A branch is a line of recipe iterations for one coffee, and an iteration is an immutable saved recipe (like a commit).

- **Upstream branches** hold a recipe exactly as published at its source, as a single iteration with no owner. They are created on demand, when a signed-in user favourites a catalogue recipe, logs a brew of it, or saves a remix of it: the Worker fetches that one recipe from xBloom (`apps/web/worker/branches`) and stores it. Opening a recipe in the remix editor only fetches it for viewing (`GET /api/catalog/:id/recipe`); nothing is stored unless the remix is saved.
- **Share links.** A recipe that is not in the catalogue can be started from its xBloom share link: paste it on the **New recipe** page (`/remix/link?url=…`). It follows the same rule as a catalogue recipe. Opening it stores nothing (`POST /api/share-link/preview`); it is stored when the user keeps it as it is (`POST /api/share-link/import`) or saves a remix of it (`fromShareUrl` on `POST /api/branches`). A link to a recipe that is already stored finds that copy.
- **User branches** are forked from an iteration on another branch, or written from scratch (**New recipe**, `/new`), in which case they are roots with no origin. Saving in the remix editor creates a branch (or, on your own branch, adds an iteration on top of the latest).
- **Details** on a user branch are the owner's to fill in: a description, and the coffee's name, roaster, roaster location ("City, Country"), growing region, process and variety. They are set when saving a remix and can be changed later (`PATCH /api/branches/:id`). Roaster location exists only on user branches; the roaster's name also comes from xBloom's record for its own pods, when a recipe is stored.
- **Favourites come in two kinds.** A catalogue favourite bookmarks a catalogue recipe and stores it. An iteration favourite marks one exact iteration of any branch (the heart on the branch page); it is counted per iteration and listed on the user's page with a link straight to that iteration (`/branches/:id?iteration=:iterationId`).
- **Community recipes** that name the official xBloom recipe they relate to become a fork of that recipe's upstream branch. Ones that name nothing are roots of their own.
- The remix editor (`apps/web/src/recipes/RecipeEditor.tsx`) uses stepper-and-slider dials, a pour timeline (width = share of water, colour = temperature) with one pour selected for editing, and a water check that can scale the pours to the dose × ratio target or, when a half-step ratio fits exactly, set the ratio from the pours. Ranges come from `STUDIO_LIMITS` in `packages/core/src/recipe.ts`, derived from xBloom's official Studio recipes (list data for all of them, full records for a 600-recipe sample). Temperatures below 40 °C and above 95 °C are xBloom's room-temperature and boiling settings, not errors. Undo (rapid edits count as one step) and Reset sit above Save. Values outside them, or pours that do not add up to dose × ratio exactly, are listed in an "xBloom compatibility" note but can still be saved; what the machine does with them is untested.
- The branch page shows the history and a diff between any two iterations, including the one the branch was forked from. The comparison has two views (`apps/web/src/recipes/Comparison.tsx`): **Changes only**, a short list of what changed, and **Side by side**, every setting of both in two columns with the differing rows highlighted (`compareRecipes` in `apps/web/src/recipes/describe.ts`).
- **Compare recipes** (`/compare?a=…&b=…`) compares any two recipes. A side is a saved recipe at any of its iterations, or a recipe straight from the xBloom catalogue that nobody has saved; in the address a side is an iteration id, `recipe:<branch id>` (the latest iteration) or `entry:<catalogue id>`. A missing side is chosen by searching both the saved recipes and the catalogue. Comparing a catalogue recipe reads it from xBloom for that request, which needs a signed-in user and stores nothing. The choice lives in the address, so a comparison can be shared as a link.
- Comparing starts from a recipe's page (**Compare with another recipe**), from a card on the home page, or from any list of recipes such as a coffee's page: each has a **Compare** button, and picking two offers **Compare these two** (`apps/web/src/branches/CompareBar.tsx`). On the home page the picks are kept while searching, so the two recipes can come from different searches.

API: `POST /api/share-link/preview`, `POST /api/share-link/import`, `GET /api/catalog/:id/recipe`, `PUT`/`DELETE /api/catalog/:id/favourite`, `GET /api/me/favourites`, `GET /api/me/branches`, `GET /api/branches/:id`, `GET /api/iterations/:id`, `POST /api/branches`, `POST /api/branches/:id/iterations`, `POST`/`DELETE /api/iterations/:id/publish`, `PUT`/`DELETE /api/iterations/:id/favourite`, `POST /api/iterations/:id/hub-share`, and `/api/hub/*` (connection, connect, criteria). Writes need a session; only a branch's owner can add iterations.

### Deleting a recipe

A recipe's owner can delete it (**Delete recipe** on its page, `DELETE /api/branches/:id`) while deleting it touches nothing else: it still has only the iteration it was saved with, nobody has logged a brew of it, nobody has remixed it, and nobody else keeps it as a favourite. Otherwise the request is refused with the reason (409 `has-iterations`, `has-brews`, `has-remixes` or `has-favourites`). Its photo is removed from storage, and a shared coffee whose only recipe it was is removed with it. This is what makes it safe to generate a recipe, look at it and throw it away. An operator can delete any recipe (`DELETE /api/admin/branches/:id`): its brews go with it, and remixes of it stay.

## Coffees

In the code and database the shared record is called a **brewable**, because it holds teas as well as coffees. On screen it is still a coffee or a tea, and the coffee details saved inside each recipe keep the name `coffee`.

Every recipe belongs to a coffee, and a coffee is shared: one record (`brewables` table) that recipes from xBloom, the community and users all attach to (`branches.brewable_id`). A coffee's page (`/reblooms/:id`) lists every recipe made for it with brew counts and ratings, and **ReBlooms** (`/reblooms`) searches them by name, roaster or growing region. ReBlooms lists only coffees that someone has saved, brewed, remixed or written a recipe for, not every coffee in the catalogue.

Which coffee a recipe belongs to is decided by `resolveBrewableId` in `apps/web/worker/brewables/store.ts`:

1. A coffee chosen by hand wins. The coffee fields offer matching coffees as the name is typed, and **New recipe for this coffee** on a coffee's page starts attached.
2. A remix stays on the coffee of the recipe it came from, unless its coffee is given a different name. A community recipe that names an official xBloom recipe takes that recipe's coffee.
3. Otherwise a named coffee is matched on its name and roaster, and created if it is new. Matching ignores case, accents, punctuation and spacing (`brewableKey` in `packages/core/src/brewables.ts`). The same name from a different roaster is a different coffee.
4. A recipe with no coffee name is left unattached. If it has an owner, they attach it by editing its details. If it came from xBloom it has no owner, so any signed-in user can attach it (`PUT /api/branches/:id/brewable`), but only while it has no coffee.

A shared coffee learns from the recipes attached to it: blanks (roaster, location, origin, process, variety, roast) are filled in from them, and nothing already recorded is overwritten.

### Correcting and merging coffees

A shared coffee belongs to everyone, so anyone signed in can correct it from its page:

- **Edit details** changes its name, roaster, roaster location, growing region, process, variety and roast (`PATCH /api/reblooms/:id`). Changing the name or roaster to those of another coffee is refused (409 with that coffee's id), and the page offers to merge instead.
- **Merge into another** is for one coffee listed twice (`POST /api/reblooms/:id/merge` with `intoId`). Every recipe moves to the other coffee, which takes any details it was missing, and the merged record is removed. A tea cannot be merged with a coffee. Only someone who added one of the two can merge them (403 otherwise): a coffee is added by the first person to save a recipe for it (`brewables.created_by`, shown on its page as **Added by**). A coffee first stored from an xBloom recipe (by favouriting, brewing or keeping it) was added by nobody, so two of those can only be merged by an operator. An operator can merge any two on someone's behalf: `POST /api/admin/reblooms/:id/merge` with `intoId`. Editing details stays open to anyone signed in.
- **Old spellings and addresses keep working.** The name and roaster a coffee had before a correction, and those of a coffee merged away, are kept as aliases (`brewable_aliases`), so a recipe arriving under them attaches to the corrected coffee instead of recreating the old one. A merged coffee's page (`/reblooms/:id`) redirects to the coffee it was merged into (`brewable_redirects`).
- **Every change is recorded** with who made it and what was there before (`brewable_changes`), and listed on the coffee's page under **Changes**. An operator can put one back, whether an edit or a merge: `POST /api/admin/brewable-changes/:id/revert` (same token as the other admin routes; 409 if the old name is in use again).

Recipes keep their own copy of the coffee details (what their author typed), which these corrections do not change.

Recipes stored before shared coffees existed are attached by `POST /api/admin/backfill-brewables` (safe to repeat).

ReBlooms lists one thing at a time: the coffees and teas, or (with the **Recipes** switch, `/reblooms?show=recipes`) the stored recipes themselves. The search box searches whichever is showing. Recipe search (`searchBranches` in `apps/web/worker/branches/store.ts`) needs every word typed to appear in a recipe's title, its author's name, or its coffee's name or roaster. Coffee and roaster names match without accents or punctuation; titles and people's names match as written.

API: `GET /api/reblooms?q=`, `GET /api/reblooms/:id`, `PATCH /api/reblooms/:id`, `POST /api/reblooms/:id/merge`, `GET /api/recipes?q=`, `PUT /api/branches/:id/brewable`.

## Brews and profiles

A brew records that someone brewed one exact iteration, with an optional rating (1 to 5), tasting notes and a photo of the cup (`brews` table). **Brew** on a catalogue card logs one for that recipe, which stores the recipe if it was not stored yet; **Log a brew** on a recipe's page logs one for the selected iteration. Brews are public, like recipes: they show on the recipe's page, the coffee's page, the brewer's own page (where they can be removed), the brewer's public profile and the feed. Iterations, recipes and coffees show their brew count and average rating.

A public profile (`/users/:id`) shows a person's name, picture, recipes, recent brews, followers and brewing numbers. It never includes their email address.

### Usernames

A signed-in person can choose a username on **My recipes** (`/me`), which gives their profile a short address: `/u/<username>`. It is optional and unique (`users.username`, with a unique index).

- **Rules** (`usernameProblem` in `packages/core/src/usernames.ts`): 3 to 30 characters; letters, numbers, hyphens and underscores; starting and ending with a letter or number. Capitals are accepted and stored in lower case. A short list of reserved names (`admin`, `rebloomify`, `xbloom`…) is refused, and so is anything with the shape of a user id.
- **Addresses.** `/u/<username>`, `/users/<username>` and `/users/<id>` all show the profile; the app moves to `/u/<username>` and search engines are given it as the canonical address. Links inside the app still use ids. `profilePath` (core) builds the address for a person.
- **Changing it.** `PUT /api/auth/username` with `{ "username": "name" }`, or `null` to remove it; 400 with a `problem` when it breaks the rules, 409 when someone else has it. A changed or removed username is free for anyone to take at once, and addresses that used it stop working.

API: `POST /api/iterations/:id/brews`, `POST /api/catalog/:id/brews`, `DELETE /api/brews/:id`, `GET /api/me/brews`, `GET /api/branches/:id/brews`, `GET /api/users/:id`.

## The feed

Every brew is a post (`BrewPost` in `apps/web/src/brews/BrewList.tsx`): who brewed which iteration of which recipe, the recipe's numbers in one line (`recipeHeadline` in core), the coffee, the rating, notes and photo.

- **Feed** (`/feed`) lists brews newest first, 20 at a time (`GET /api/feed?scope=everyone|following|me&before=<brew id>`). **Everyone** is public. **Following** (`/feed?show=following`) is the brews of the people you follow plus your own, and **Me** (`/feed?show=me`) is only your own; both need an account.
- **Likes**: `PUT`/`DELETE /api/brews/:id/like`. One like per person per brew.
- **Comments** live on the brew's own page (`/brews/:id`, `GET /api/brews/:id`): `POST /api/brews/:id/comments` (1 to 1,000 characters), `DELETE /api/comments/:id`. A comment can be removed by whoever wrote it or by the person whose brew it is on.
- **Follows**: `PUT`/`DELETE /api/users/:id/follow`, from the **Follow** button on a profile. Nobody can follow themselves.
- **Brew this** on a post logs your own brew of that exact iteration; **Remix this** opens that iteration in the remix editor.
- **Brew photos** are processed and stored like recipe photos (see Recipe photos): `PUT /api/brews/:id/photo`, brewer only. Removing a brew removes its photo, likes and comments.
- **Numbers.** A profile shows how many brews, recipes and coffees, the average rating given and the coffees brewed most (`getUserStats`). A coffee's page shows how many people brewed it and how the ratings are spread (`getBrewableStats`).
- **Taking things down.** An operator can remove any brew or comment: `DELETE /api/admin/brews/:id` and `DELETE /api/admin/comments/:id` (same token as the other admin routes).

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

Some xBloom share links come back without pours; those show a message instead of opening the editor.

### Tea

xBloom stores a tea recipe exactly like a coffee one: the brewer is the tea brewer, the grinder is off, each steep is a pour, and the pause after it is the steeping time. So tea uses the same recipe model, branches, brews and remix editor. What differs:

- **Ranges.** `TEA_LIMITS` in `packages/core/src/recipe.ts` comes from the full records of the 48 tea recipes on xBloom's hub (3–15 g of tea, ratio up to 1:90, 2–5 steeps of up to 90 ml, steeping up to 345 s). `limitsFor(recipe)` picks tea or Studio ranges, and the compatibility note uses them.
- **Words.** For a tea recipe the editor, recipe view and diffs say "Steep 1", "Steep time" and "Tea"; the coffee details read "Tea" and "Producer".
- **Starting one.** `/new?type=tea` starts from a two-steep default (`STARTER_TEA_RECIPE`).
- **Shared record.** A tea attaches to a shared record like a coffee does, marked `kind: 'tea'` and shown with a Tea badge under ReBlooms.

xBloom's recipe records also name the roaster (or tea producer) of its own pods, so a stored xBloom recipe carries the roaster where the record gives one, and its shared coffee is matched on name and roaster. The catalogue list still has no roaster: only the full record does.

## Recipe photos

A recipe (branch) can carry one photo, normally of the coffee bag. It is added in "About the coffee" by clicking to choose a file, dropping an image on the box, or pasting an image, and it is saved with the recipe whether or not AI is used.

- **Processed in the browser first** (`apps/web/src/lib/image.ts`): scaled so the longest edge is at most 1280 px and re-encoded as JPEG. The original is never uploaded, and re-encoding drops embedded metadata such as location.
- **Stored in R2** (`MEDIA` bucket, `apps/web/worker/media`): `PUT`/`DELETE /api/branches/:id/photo` (owner only), served from `/api/media/…` with a long cache lifetime. The server accepts only real JPEG, PNG or WebP data up to 2 MB, judged by the bytes rather than the claimed type.
- **Needs R2.** Without the bucket bound (`REBLOOMIFY_MEDIA=off`, see Deploying), `/api/media` reports uploads as unavailable and the form says the photo will not be kept.

## Bag scanning and recipe drafts (AI, bring your own key)

The coffee details on a recipe can be filled in from a photo of the bag, and a recipe can be drafted from the roaster's brewing advice (`apps/web/worker/ai`, `apps/web/src/branches/ScanBag.tsx`).

- **Start from a photo of the bag** (`StartFromPhoto.tsx`), at the top of the New recipe page, does both in one go: one photo is kept with the recipe, read into the coffee details (which also names the recipe), and turned into a drafted recipe, all left in the editor to check and save. Someone with no AI account connected is taken through connecting one inside the same card (`ConnectProvider.tsx`, shared with Settings): approving at the provider comes back to the page they were on, and pasting a key never leaves it. The two steps are still available separately further down the form.
- **What a draft is made from** (`apps/web/worker/ai/context.ts`, `draftPrompt`): the coffee's details including its roast; the roaster's own page for it, when the person gives its address (read by the Worker, reduced to text and handed to the model as information, never instructions; only public `https` pages are fetched); a web search for the roaster's advice; and up to three recipes people here already brew for similar coffees (same process and roast first, then a shared growing region or variety), so the numbers suit the machine. The result says which pages and which similar coffees were used.
- **When a draft fails.** If the request with the web search fails for any reason other than the account, it is tried once more without the search. If that fails too, the reply carries a `detail` with what the provider or the model said (for example the provider's error message, or how the model's reply began), which the form shows under "What went wrong". The same line goes to the Worker's log.
- **Drafting again.** The draft panel is in the editor for every recipe, including a new iteration of your own (**Edit this recipe** on its page), so a recipe saved without a draft can be drafted later.
- **Roast.** The bag scan reads the roast (1 light to 5 dark) from the words or the roast scale on the bag, and the coffee details have a Roast field, saved with the recipe and its shared coffee.
- **xBloom's own recipes as evidence.** A coffee draft is built on how xBloom's own recipes for the machine are built:
  - _House style_ (`STUDIO_NORMS` in `apps/web/worker/ai/openrouter.ts`): what its roughly 1,900 Studio recipes have in common, measured once in December 2026 from the Recipe Hub's list and 80 recipes read in full. 15 g in over 95% of them; 1:16 most often; grind 57 at the median (half between 50 and 64); 120 RPM in about two thirds; 4 or 5 pours with a bloom of about three times the dose and a 20 s pause; about 92 °C falling a little over later pours. These barely differ by roast level, so they are given as the starting point and not as a table by roast.
  - _Similar recipes_ (`POST /api/ai/draft-evidence`, `collectDraftEvidence` in `apps/web/src/lib/api.ts`): the server names up to five official Studio recipes in the catalogue most like the coffee (same roast and process first, then growing region and variety; `rankCatalogEntries`). The **browser** then fetches each of those from xBloom (its recipe endpoint allows any origin) and sends them with the draft request. They are used for that one draft and never stored, which keeps the catalogue link-out only. If none can be fetched the draft goes ahead without them.
  - _Dose._ The draft is made for the dose in the editor (15 g unless changed). A roaster's guide is written for a manual brewer and a bigger brew, so the model takes ratio, temperature, timing and style from it, never dose or total water; whatever dose it answers is put back to the one given.
  - In a real test (eight DeepSeek drafts of one coffee) this took the spread from 15–18 g, 3–4 pours and 90–100 RPM to the same dose, ratio, speed and pour volumes every time, with grind 60–62 and temperatures within two degrees.
- **The roaster's page.** A shared coffee can carry the address of the roaster's own page for it (`brewables.page_url`, a public `https` address): it belongs to the beans, not to one recipe. It is set from a recipe form (new recipe, **Edit details** on a recipe, or the draft panel) or from **Edit details** on the coffee, and is shown on the coffee's page and on every recipe for it. A recipe form that gives a page fills it in if the coffee had none, or replaces it with a change-log entry if it had another; a form that leaves it empty never removes it (that is done on the coffee). A recipe with no shared coffee keeps the page with itself (`coffee.pageUrl`). Drafts read the page for brewing advice. When the page puts forward a photo (its link-preview picture, which on a product page is the product photo), the form shows it and offers to use it as the recipe's photo in place of the one taken (`POST /api/ai/page-photo`, `PagePhotoOffer.tsx`); the Worker fetches the picture and the browser scales it like any other photo. Nothing changes unless the offer is taken.
- **Choosing models.** Once connected, Settings offers a model for reading bags and one for drafting recipes (`PUT /api/ai/models`, stored on `ai_keys`), from the list in `AI_MODELS` (`packages/core/src/ai.ts`): DeepSeek V4.1 Flash (the default for both jobs, asked to reason at high effort), Claude Haiku 5.5, Claude Sonnet 5.5, GPT-6.2 Sol, Gemini 4 Hydrogen and Gemini 4 Neon. Each entry carries a rough cost per scan and per draft, measured on one real bag in December 2026, which the picker shows. A stored model that is later removed from the list falls back to the default. Disconnecting forgets the choice.
- **Search cost.** Drafts use OpenRouter's web plugin with `engine: 'exa'` (`DRAFT_SEARCH_ENGINE`). Left to itself OpenRouter uses the model maker's own search where one exists, which hands over whole pages: the same Sonnet draft cost $0.29 that way and $0.04 with Exa, for an equally good recipe.
- AI runs on each user's own provider account; ReBloomify pays for no AI usage. Providers are connector modules: described in `AI_PROVIDERS` (`packages/core/src/ai.ts`) and implemented behind the `AiProvider` interface in `apps/web/worker/ai/providers.ts`. OpenRouter is the first. A user has one connected provider at a time.
- Connecting happens on the **Settings** page (`/settings`, "AI connections"): either approve access at the provider (OAuth PKCE: `GET /api/ai/connect/:provider`, then `/api/ai/callback`) or paste an existing API key (`PUT /api/ai/key`), which is checked with the provider before it is saved.
- The key is stored encrypted under the same Worker secret as hub sessions (`HUB_SESSION_KEY`) and is deleted on disconnect or when OpenRouter rejects it.
- `POST /api/ai/scan-label` takes a downscaled photo (data URL), sends it to the model chosen for reading bags and returns coffee name, roaster, roaster location, growing region, process and variety. Fields the bag does not show come back null and are left as they were. Scanning reads the same photo that is saved with the recipe.
- **Matching a scanned bag.** The scan reply also lists up to three coffees already on ReBloomify that the bag looks like (`matches`, from `matchBrewables`): the one with exactly that name and roaster first, under any spelling it has had, then similar names. The form offers to keep the recipe with one of them, or to open its recipes instead of writing a new one.
- **Drafting a recipe** (`POST /api/ai/draft-recipe`, `apps/web/src/branches/DraftRecipe.tsx`). Given a coffee's name or roaster, the model chosen for drafting searches the web for brewing advice, the roaster's own page first, and replies with a recipe, a few sentences on where the numbers came from and whether the roaster's own advice was found. `draftToRecipe` in `packages/core/src/ai.ts` then brings every number inside the ranges xBloom's own recipes use and scales the pours to add up to dose × ratio, so a draft never triggers the compatibility note. The draft replaces the recipe in the editor as one undoable step; nothing is stored until the user saves. It works for tea too.
  - The sources shown are the pages the search actually returned (OpenRouter's `url_citation` annotations), not the ones the model names, which are only a fallback. Only `http(s)` links are kept.
  - The search is OpenRouter's `web` plugin on the chat completions API, five results a draft. A draft costs the user roughly one to three US cents: the search (about $0.007 with the default engine) plus the model's tokens.
  - OpenRouter's newest documentation steers towards a beta `openrouter:web_search` tool on its Responses API and calls the plugin deprecated. The plugin is used because it is the stable, documented form for chat completions; the call is isolated in `draftRecipe` (`apps/web/worker/ai/openrouter.ts`) for when that changes.
  - Not yet checked against the real OpenRouter: the draft has only run against the stand-in.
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

`POST /api/admin/backfill-brewables` (same token) attaches recipes stored before shared coffees existed to their coffees.

`ADMIN_TOKEN` is a Worker secret (`pnpm cf workers secrets update ADMIN_TOKEN --worker rebloomify --type secret_text --text …`). `/api/admin/*` returns 404 when it is not set. For local development, put `ADMIN_TOKEN=…` in `apps/web/.dev.vars` (git-ignored).

Recipe photos are stored in the `rebloomify-media` R2 bucket, which exists on the production account. On an account without R2, the bucket binding can be left out so the rest still deploys (photos are then off):

```sh
REBLOOMIFY_MEDIA=off pnpm run deploy
```

## Pages for search engines and link previews

The site is a single-page app, so on its own every address would send the same HTML. For the public pages the Worker fills that HTML in before sending it (`apps/web/worker/seo`):

- **Recipes** (`/branches/:id`), **coffees and teas** (`/reblooms/:id`), **profiles** (`/users/:id` or `/u/:username`), **brews** (`/brews/:id`), the **feed** (`/feed`) and **ReBlooms** (`/reblooms`) get their own title, description, canonical address and link-preview tags, and their content as plain HTML inside the app's root element. The app replaces that content when it starts, so people see the app and anything that does not run scripts sees the content. A recipe is also described as a schema.org `Recipe`, and its photo, if it has one, is the link-preview picture.
- A recipe, coffee, brew or person that does not exist answers 404 and is marked `noindex`.
- Personal pages and tools (`/me`, `/settings`, `/new`, `/remix/*`, `/compare`) are marked `noindex`.
- `/sitemap.xml` lists every recipe, coffee and profile; `/robots.txt` points at it and keeps crawlers out of `/api/` (photos excepted).

The wording comes from the same functions the app uses (`packages/core/src/describe.ts`). `pages.ts` builds each page from data and is unit-tested; everything it puts into the HTML goes through `escapeHtml`.

## Roadmap notes

- **Other recipe sources are deferred** until the initial build is finished. Only the xBloom Recipe Hub is synced for now. Candidates to look at afterwards: the roaster pages that publish xBloom share links (Quarter Horse, 12cups, xBloom Thailand) as attributed link sets, and lodywgumce.tv's original recipes. Each needs its own check of terms and permission before it is added, and entries must be de-duplicated on xBloom's recipe id. `sources` and `catalog_entries.source_id` already allow more than one source.
- **Hardware checks are deferred** until after the initial build: pour pattern numbering, the `adaptedModel` code, and what the machine does with off-step or out-of-range values.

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
