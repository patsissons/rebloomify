# rebloomify

A web app (and later Android/iOS apps) for [xBloom](https://xbloom.com/) coffee machine owners: a searchable recipe catalogue, recipes that iterate on one another, rooted on a coffee, with diffs between iterations, brewing from the browser over Bluetooth, and a social brew feed.

The name: **Re**peatable **Bloom**s, Simpl**ify** (simplified), shortened to ReBloomify, the way Shopify is Shopping, Simplify. The site says so in its footer.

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

### Coffees made on ReBloomify

The home page lists everything in one place. A coffee or tea made here is in the catalogue too, as an entry of a second source, `rebloomify` (`apps/web/worker/catalog/reblooms.ts`), so search, tags and filters cover it like any xBloom recipe.

- **Published by** has three values: xBloom official, Community (xBloom's hub) and **ReBloom** (`author=rebloom`). A card's publisher badge sets the filter.
- A brewable has a ReBloom entry unless its first recipe came from an xBloom recipe the catalogue already lists; then that listing stands for it. A recipe pasted by share link, which xBloom's hub does not list, is listed as a ReBloom.
- A ReBloom card stands for the coffee's root recipe: **View**, **Remix**, **Brew** and the heart act on it, and **All recipes** opens the coffee's page. It has no xBloom link.
- The entry follows the brewable: it is written when a coffee is created, changed, merged or deleted (`syncBrewableEntry`), and the daily sync brings every one up to date as a safety net (`syncAllBrewableEntries`, also run by `POST /api/admin/sync`).
- **The count on a card** (the branch icon) is how many recipes it stands for: the recipe itself plus everything based on it, or for a ReBloom every recipe for the coffee. It is never less than 1. An xBloom recipe nobody has stored yet shows 1 with the control disabled, since there is nothing here to open until it is stored.

### Growing regions

Sources describe origin as free text in many spellings and languages. `growingRegions` in `packages/core/src/regions.ts` normalises it to a country (`Ethiopia`) and, where the text names a well-known area, a country and area (`Ethiopia/Guji`). An area always implies its country, a blend yields several countries, and recipes with no origin fall back to their title. Add spellings or areas to the table in that file; a resync applies them. Roaster location is not captured, and the sources' recipe lists do not say who roasted the coffee (a recipe's full record sometimes does: see Tea, below).

## Looking at a catalogue recipe

**View** on a catalogue card shows a recipe's settings and pours without changing or keeping it (`/recipes/entry/:id`, `EntryViewPage.tsx`). Like opening the editor, it fetches the recipe from xBloom for that one viewing and stores nothing, and it needs an account. A recipe that is already stored opens its own page (`/recipes/:iterationId`) instead.

## The model: brewables, iterations, brews

Three things, each hanging from the one before:

```
brewable  ──<  iteration  ──<  brew
(a coffee or tea)   (a recipe)      (one person's cup)
```

- A **brewable** is one coffee or tea (`brewables` table; on screen it is a coffee or a tea; one made here is a **ReBloom**). It is owned by whoever created it.
- An **iteration** is a recipe (`iterations` table). Every recipe is an iteration. A brewable's first recipe is its **root**; every other one is based on exactly one other iteration of the same brewable (`parent_id`, `baseId` in the API). There is no separate "branch": a branch is just where two iterations share a base, so a brewable's recipes form a tree. A unique index allows one root per brewable.
- A **brew** is one person's report of brewing one exact iteration (`brews` table).

`apps/web/worker/recipes/store.ts` holds the rules; `apps/web/worker/brewables/store.ts` the brewables.

### Saving a recipe

`POST /api/iterations` (`createIterationSchema`) takes one of:

- `baseId`: a new iteration based on that one, in its brewable. This is what **Iterate on this recipe** does (`/remix/:iterationId`).
- `fromEntryId` or `fromShareUrl`: the same, based on an xBloom recipe, which is stored first (see below).
- `brewableId`: a new recipe for a coffee that is already here (**New recipe for this coffee**), saved as an iteration based on its root.
- neither: a recipe for the coffee described in `coffee`, which needs a name (**New recipe**, `/new`). A coffee that is not here yet becomes a brewable owned by the person saving, with this as its root. One that is here already (same name and roaster, compared without case, accents, punctuation or spacing: `brewableKey`) gets this as an iteration based on its root, and its details are left alone.

A recipe has an optional name and notes of its own. With no name it is called by its place: "Original recipe" for a root, "Iteration" otherwise (`iterationLabel`).

### Who can change what

Data can be changed until someone else depends on it.

- **A recipe** is owned by its author. They can change it in place (`PATCH /api/iterations/:id`, **Edit** on its page, `/edit/:iterationId`) or delete it (`DELETE /api/iterations/:id`) until another person has brewed it, or owns or has brewed a recipe that descends from it. After that it stays as it is (409 `others-depend`) and the way forward is a new iteration based on it. Their own later recipes and brews never lock it.
- **Deleting a recipe** takes everything based on it along (all of it the owner's own, by the rule above), with the brews of those. Deleting a brewable's root deletes the brewable.
- **A brewable's details** (name, roaster, location, growing region, process, variety, roast, the roaster's page, the photo) are only its owner's to change (`PATCH /api/reblooms/:id`, 403 for anyone else), and they can always correct them, whoever else has recipes for it. Changes are recorded (see below).
- **Deleting a brewable** (`DELETE /api/reblooms/:id`) is its owner's to do while every recipe and every brew in it is theirs.
- **Recipes from xBloom** are the exception: see the next section.
- **Operators** can do all of this for anyone (`/api/admin/*`, see Deploying): `DELETE /api/admin/iterations/:id`, `DELETE /api/admin/reblooms/:id`, `PATCH /api/admin/reblooms/:id`, `POST /api/admin/reblooms/:id/merge`.

A recipe's page and a brewable's page are sent `editBlock` and `deleteBlock` for the person looking (`null`, `forbidden`, `imported` or `others-depend`), which decide what the page offers and what it explains.

### Recipes from xBloom

The catalogue holds links, not recipes. A recipe's settings are fetched from xBloom and stored the first time a signed-in person favourites it, logs a brew of it, keeps it, or saves a recipe based on it (`ensureStoredEntry`, `ensureStoredShareLink`). Opening one in the editor, viewing it (`/recipes/entry/:id`) or comparing it only fetches it for that request.

- What is stored is an iteration **owned by the person whose action stored it**, credited to its author on xBloom, and marked as imported (`source_recipe_id` is set). Its coffee becomes a brewable, also theirs and also marked as imported, with the recipe as its root. A recipe that names no coffee is filed under its own title.
- **Nobody changes an imported recipe or an imported brewable's details** (409 `imported`): they are xBloom's. Their owner can delete them, under the same rule as anything else, and anyone can iterate on them.
- If the coffee is here already, the xBloom recipe is an iteration based on its root. A community recipe that names the official xBloom recipe it relates to is based on that one, in its brewable.
- **Share links.** A recipe that is not in the catalogue can be started from its xBloom share link: paste it on the **New recipe** page (`/remix/link?url=…`). Opening it stores nothing (`POST /api/share-link/preview`); it is stored when the person keeps it as it is (`POST /api/share-link/import`) or saves a recipe based on it. A link to a recipe that is already stored finds that copy.

### Pages

- **A recipe's page** (`/recipes/:iterationId`, `RecipePage.tsx`) shows the recipe, the coffee it is for, its lineage (from the root down to it, each linked), a comparison with any recipe it descends from, brews of it, and the recipes based on it.
- **A coffee's page** (`/reblooms/:id`) shows its details and photo, who owns it, every recipe for it (each saying what it is based on) and recent brews. Coffees are found on the home page, where each one made here is listed next to xBloom's recipes (see The catalogue). `GET /api/recipes?q=` searches the recipes themselves by name, author, coffee or roaster (`searchIterations`); the compare page uses it.
- **Favourites are of recipes.** The heart on a recipe's page favourites that recipe. The heart on a catalogue card favourites the recipe the card stands for: the stored xBloom recipe (fetched and stored first if nobody has kept it; if it cannot be loaded, nothing is favourited) or, for a coffee made here, its first recipe. A person's favourite recipes are listed on their own page and on their public profile.
- The editor (`apps/web/src/recipes/RecipeEditor.tsx`) uses stepper-and-slider dials, a pour timeline (width = share of water, colour = temperature) with one pour selected for editing, and a water check that can scale the pours to the dose × ratio target or, when a half-step ratio fits exactly, set the ratio from the pours. Ranges come from `STUDIO_LIMITS` in `packages/core/src/recipe.ts`, derived from xBloom's own recipes. Coffee details are only on the form for a new coffee; otherwise the recipe is for the coffee it is based on.
- The comparison has two views (`apps/web/src/recipes/Comparison.tsx`): **Changes only**, a short list of what changed, and **Side by side**, every setting of both in two columns with the differing rows highlighted (`compareRecipes` in `apps/web/src/recipes/describe.ts`).
- **Compare recipes** (`/compare?a=…&b=…`) compares any two recipes. A side is a recipe saved here (its iteration id), which can be stepped back through its lineage, or a recipe straight from the xBloom catalogue that nobody has saved (`entry:<catalogue id>`). A missing side is chosen by searching both. Comparing a catalogue recipe reads it from xBloom for the comparison and stores nothing. Comparing starts from a recipe's page, from a card on the home page, or from any list of recipes: each has a **Compare** button, and picking two offers **Compare these two** (`CompareBar.tsx`).

API: `POST /api/iterations`, `GET`/`PATCH`/`DELETE /api/iterations/:id`, `GET /api/me/iterations`, `GET /api/recipes?q=`, `POST /api/share-link/preview`, `POST /api/share-link/import`, `GET /api/catalog/:id/recipe`, `PUT /api/catalog/:id/favourite` (stores the recipe and favourites it), `GET /api/me/favourites`, `POST`/`DELETE /api/iterations/:id/publish`, `PUT`/`DELETE /api/iterations/:id/favourite`, `POST /api/iterations/:id/hub-share`, `GET /api/reblooms?q=`, `GET`/`PATCH`/`DELETE /api/reblooms/:id`, `POST /api/reblooms/:id/merge`.

### Correcting and merging coffees

- **Edit details**, for the coffee's owner, changes its name, roaster, roaster location, growing region, process, variety, roast, the roaster's page and the photo. Changing the name or roaster to those of another coffee is refused (409 with that coffee's id), and the page offers to merge instead.
- **Merge into another** is for one coffee listed twice (`POST /api/reblooms/:id/merge` with `intoId`). The owner of either one can (403 otherwise). Its recipes move to the other coffee, with its root now based on the other's root, so there is still exactly one root. The other coffee takes any details it was missing, and the merged record is removed. A tea cannot be merged with a coffee.
- **Old spellings and addresses keep working.** The name and roaster a coffee had before a correction, and those of a coffee merged away, are kept as aliases (`brewable_aliases`), so a recipe saved under them goes to the coffee that replaced it. A merged coffee's page redirects to the coffee it was merged into (`brewable_redirects`).
- **Every change is recorded** with who made it and what was there before (`brewable_changes`), and listed on the coffee's page under **Changes**. An operator can put one back, whether an edit or a merge: `POST /api/admin/brewable-changes/:id/revert` (409 if the old name is in use again). Undoing a merge moves back the merged coffee's root and everything based on it since.

## Brews and profiles

A brew records that someone brewed one exact iteration, with an optional rating (1 to 5), tasting notes and a photo of the cup (`brews` table). **Brew** on a catalogue card logs one for that recipe, which stores the recipe if it was not stored yet; **Log a brew** on a recipe's page logs one for that recipe. Brews are public, like recipes: they show on the recipe's page, the coffee's page, the brewer's own page (where they can be removed), the brewer's public profile and the feed. Iterations, recipes and coffees show their brew count and average rating.

A public profile (`/users/:id`) shows a person's name, picture, recipes, recent brews, followers and brewing numbers. It never includes their email address.

### Recipe codes and sharing

Every recipe has a code: 8 random characters from Crockford's base32 alphabet (no I, L, O or U), about 1.1 trillion possibilities (`iterations.code`, with a unique index; `recipeCode` in `worker/lib/id.ts`). It is given when the recipe is stored, and a clash with an existing code is retried with a new one.

- **Reading a code** (`normalizeRecipeCode` in `packages/core/src/codes.ts`): case, spaces and hyphens do not matter, O is read as 0, and I or L as 1. Codes are shown in two groups, as in `K7M2-9QXA`.
- **Addresses.** `/r/<code>`, `/r/<id>`, `/recipes/<code>` and `/recipes/<id>` all show the recipe (`iterationIdFor` in the recipes store; ids are 26 characters and codes 8, so one is never taken for the other). `GET /api/iterations/:id` accepts either. Links inside the app use ids, and search engines are given `/recipes/<id>` as the canonical address.
- **Search.** A whole code typed into a recipe search (`GET /api/recipes?q=`) finds exactly that recipe.
- **Sharing** (`src/share/ShareStack.tsx`). The recipe page shows the code with three buttons for the short address `/r/<code>`: share (the device's share sheet, or copying where there is none), a QR code in a dialog, and copy link. A person's profile and their own **My recipes** page have the same three buttons for the profile's address (`profilePath`).

### Usernames

A signed-in person can choose a username on **My recipes** (`/me`), which gives their profile a short address: `/u/<username>`. It is optional and unique (`users.username`, with a unique index).

- **Rules** (`usernameProblem` in `packages/core/src/usernames.ts`): 3 to 30 characters; letters, numbers, hyphens and underscores; starting and ending with a letter or number. Capitals are accepted and stored in lower case. A short list of reserved names (`admin`, `rebloomify`, `xbloom`…) is refused, and so is anything with the shape of a user id.
- **Addresses.** `/u/<username>`, `/users/<username>` and `/users/<id>` all show the profile; the app moves to `/u/<username>` and search engines are given it as the canonical address. Links inside the app still use ids. `profilePath` (core) builds the address for a person.
- **Changing it.** `PUT /api/auth/username` with `{ "username": "name" }`, or `null` to remove it; 400 with a `problem` when it breaks the rules, 409 when someone else has it. A changed or removed username is free for anyone to take at once, and addresses that used it stop working.

API: `POST /api/iterations/:id/brews`, `POST /api/catalog/:id/brews`, `DELETE /api/brews/:id`, `GET /api/me/brews`, `GET /api/iterations/:id/brews`, `GET /api/users/:id`.

## The feed

Every brew is a post (`BrewPost` in `apps/web/src/brews/BrewList.tsx`): who brewed which iteration of which recipe, the recipe's numbers in one line (`recipeHeadline` in core), the coffee, the rating, notes and photo.

- **Feed** (`/feed`, in the menu at the end of the top bar) lists brews newest first, 20 at a time (`GET /api/feed?scope=everyone|following&before=<brew id>`). **Following** (`/feed?show=following`) is the brews of the people you follow plus your own; it needs an account and is what someone signed in sees first. **Everyone** (`/feed?show=everyone`) is public and is what a visitor sees first. Your own brews alone are on your profile.
- **Likes**: `PUT`/`DELETE /api/brews/:id/like`. One like per person per brew.
- **Comments** live on the brew's own page (`/brews/:id`, `GET /api/brews/:id`): `POST /api/brews/:id/comments` (1 to 1,000 characters), `DELETE /api/comments/:id`. A comment can be removed by whoever wrote it or by the person whose brew it is on.
- **Follows**: `PUT`/`DELETE /api/users/:id/follow`, from the **Follow** button on a profile. Nobody can follow themselves.
- **Brew this** on a post logs your own brew of that exact iteration; **Remix this** opens the editor on a new iteration based on it.
- **Brew photos** are processed and stored like recipe photos (see Recipe photos): `PUT /api/brews/:id/photo`, brewer only. Removing a brew removes its photo, likes and comments.
- **Numbers.** A profile shows how many brews, recipes and coffees, the average rating given and the coffees brewed most (`getUserStats`). A coffee's page shows how many people brewed it and how the ratings are spread (`getBrewableStats`).
- **Taking things down.** An operator can remove any brew or comment: `DELETE /api/admin/brews/:id` and `DELETE /api/admin/comments/:id` (same token as the other admin routes).

### Publishing to xBloom

xBloom's Recipe Hub only accepts recipes that already exist in an xBloom account (its share form takes a link from the xBloom app and its brew parameters are not editable). So publishing is a guided hand-off, done by the user at every step:

1. A recipe's owner opens **Publish to xBloom** on it and recreates the recipe in the xBloom app from the values shown.
2. They paste the app's share link back. The Worker fetches that recipe and compares it with the iteration (`publishIteration` in `apps/web/worker/recipes/store.ts`); differences are listed so they can be fixed, or the user can link anyway.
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
- **Shared record.** A tea attaches to a shared record like a coffee does, marked `kind: 'tea'` and shown with a Tea badge.

xBloom's recipe records also name the roaster (or tea producer) of its own pods, so a stored xBloom recipe carries the roaster where the record gives one, and its shared coffee is matched on name and roaster. The catalogue list still has no roaster: only the full record does.

## Photos

A coffee or tea can carry one photo, normally of the bag. It belongs to the brewable, so every recipe for it shows it. It is added on the New recipe form ("About the coffee") or from the coffee's **Edit details**, by clicking to choose a file, dropping an image on the box, or pasting an image. Only the coffee's owner can set it.

- **Processed in the browser first** (`apps/web/src/lib/image.ts`): scaled so the longest edge is at most 1280 px and re-encoded as JPEG. The original is never uploaded, and re-encoding drops embedded metadata such as location.
- **Stored in R2** (`MEDIA` bucket, `apps/web/worker/media`): `PUT`/`DELETE /api/reblooms/:id/photo` (the brewable's owner only, and not for one imported from xBloom), served from `/api/media/…` with a long cache lifetime. The server accepts only real JPEG, PNG or WebP data up to 2 MB, judged by the bytes rather than the claimed type.
- **Cropping** (`apps/web/src/photos`): **Crop photo**, next to Remove photo, opens the photo to drag a crop area or trim plain margins in one go (`findContent` in `trim.ts` takes the margin colour from the corners). The stored photo is never changed: the crop is saved beside it as fractions of the photo (`photo_crop` on the brewable, `photoCropSchema` in core; `PUT /api/reblooms/:id/photo/crop`, owner only) and applied where the photo is shown (`CroppedPhoto`). A new photo starts uncropped. Link previews (`og:image`) cannot crop for themselves, so the cropped part is also kept as its own image (`photoPreviewUrl`; `PUT /api/reblooms/:id/photo/preview`, owner only). The Worker cannot decode images, so the owner's browser makes it: `useCropPreview` runs on the coffee's and recipe's pages and uploads a copy whenever someone who may edit the coffee sees a crop without one, which is right after cropping. Its key is recorded inside the stored crop (`preview`), so it travels with the crop through merges and is deleted when the crop or photo changes. Until a copy exists, previews use the whole photo.
- **Needs R2.** Without the bucket bound (`REBLOOMIFY_MEDIA=off`, see Deploying), `/api/media` reports uploads as unavailable and the form says the photo will not be kept.

## Bag scanning and recipe drafts (AI, bring your own key)

The coffee details on a recipe can be filled in from a photo of the bag, and a recipe can be drafted from the roaster's brewing advice (`apps/web/worker/ai`, `apps/web/src/recipes/ScanBag.tsx`).

- **Start from a photo of the bag** (`StartFromPhoto.tsx`), at the top of the New recipe page, does both in one go: one photo is kept with the recipe, read into the coffee details (which also names the recipe), and turned into a drafted recipe, all left in the editor to check and save. Someone with no AI account connected is taken through connecting one inside the same card (`ConnectProvider.tsx`, shared with Settings): approving at the provider comes back to the page they were on, and pasting a key never leaves it. The two steps are still available separately further down the form.
- **What a draft is made from** (`apps/web/worker/ai/context.ts`, `draftPrompt`): the coffee's details including its roast; the roaster's own page for it, when the person gives its address (read by the Worker, reduced to text and handed to the model as information, never instructions; only public `https` pages are fetched); a web search for the roaster's advice; and up to three recipes people here already brew for similar coffees (same process and roast first, then a shared growing region or variety), so the numbers suit the machine. The result says which pages and which similar coffees were used.
- **What the person adds, and adjusting a recipe.** The draft panel has a box for anything to take into account (`givenNotes`, up to 2,000 characters, `DRAFT_NOTES_MAX`): on a new recipe it starts empty, for the roaster's guidance pasted in or what the person wants from the coffee. When the editor started from a recipe (a new iteration, your own recipe being changed in place, or an xBloom recipe being remixed), that recipe goes with the request (`base`) and the model is told to adjust it rather than start from nothing: change as few numbers as the notes and the roaster's advice call for, with the person's notes first, then the roaster's advice, then the similar recipes and the house style. The recipe sent is the one the editor started from, not what has been changed in it since, because that is the recipe the notes describe.
  - For a stored recipe the box starts filled in (`draftNotesFrom` in `packages/core/src/ai.ts`) with the notes saved on that recipe and how the person's **own** brews of it went (rating and tasting notes, newest first, at most ten; `GET /api/iterations/:id/brews?mine=1`). Nobody else's brews are used. It can be changed or cleared before drafting.
  - What is written is handed to the model between markers as information, never instructions, like the roaster's page; `fenced` (`apps/web/worker/ai/openrouter.ts`) takes out anything in either that could close its block or open another.
  - An adjusted draft keeps what a draft does not decide from the recipe it was given: its bypass, its cup type, and the flow rate of any pour the model gave none for.
  - Neither the notes nor the recipe sent are stored, and they are not sent to `POST /api/ai/draft-evidence`.
- **When a draft fails.** If the request with the web search fails for any reason other than the account, it is tried once more without the search. If that fails too, the reply carries a `detail` with what the provider or the model said (for example the provider's error message, or how the model's reply began), which the form shows under "What went wrong". The same line goes to the Worker's log.
- **Drafting again.** The draft panel is in the editor however it is opened: a new recipe, a new iteration, or your own recipe being changed in place (**Edit** on its page), so a recipe saved without a draft can be drafted later. Wherever the editor started from a recipe, drafting adjusts that recipe (see above).
- **Roast.** The bag scan reads the roast (1 light to 5 dark) from the words or the roast scale on the bag, and the coffee details have a Roast field, saved with the recipe and its shared coffee.
- **xBloom's own recipes as evidence.** A coffee draft is built on how xBloom's own recipes for the machine are built:
  - _House style_ (`STUDIO_NORMS` in `apps/web/worker/ai/openrouter.ts`): what its roughly 1,900 Studio recipes have in common, measured once in December 2026 from the Recipe Hub's list and 80 recipes read in full. 15 g in over 95% of them; 1:16 most often; grind 57 at the median (half between 50 and 64); 120 RPM in about two thirds; 4 or 5 pours with a bloom of about three times the dose and a 20 s pause; about 92 °C falling a little over later pours. These barely differ by roast level, so they are given as the starting point and not as a table by roast.
  - _Similar recipes_ (`POST /api/ai/draft-evidence`, `collectDraftEvidence` in `apps/web/src/lib/api.ts`): the server names up to five official Studio recipes in the catalogue most like the coffee (same roast and process first, then growing region and variety; `rankCatalogEntries`). The **browser** then fetches each of those from xBloom (its recipe endpoint allows any origin) and sends them with the draft request. They are used for that one draft and never stored, which keeps the catalogue link-out only. If none can be fetched the draft goes ahead without them.
  - _Dose._ The draft is made for the dose in the editor (15 g unless changed). A roaster's guide is written for a manual brewer and a bigger brew, so the model takes ratio, temperature, timing and style from it, never dose or total water; whatever dose it answers is put back to the one given.
  - In a real test (eight DeepSeek drafts of one coffee) this took the spread from 15–18 g, 3–4 pours and 90–100 RPM to the same dose, ratio, speed and pour volumes every time, with grind 60–62 and temperatures within two degrees.
- **The roaster's page.** A coffee can carry the address of the roaster's own page for it (`brewables.page_url`, a public `https` address): it belongs to the beans, not to one recipe. It is given when the coffee is created (the New recipe form) or by the coffee's owner in **Edit details**, and is shown on the coffee's page and on every recipe for it. Drafts read the page for brewing advice. When the page puts forward a photo (its link-preview picture, which on a product page is the product photo), the form shows it and offers to use it as the coffee's photo in place of the one taken (`POST /api/ai/page-photo`, `PagePhotoOffer.tsx`); the Worker fetches the picture and the browser scales it like any other photo. Nothing changes unless the offer is taken.
- **Choosing models.** Once connected, Settings offers a model for reading bags and one for drafting recipes (`PUT /api/ai/models`, stored on `ai_keys`), from the list in `AI_MODELS` (`packages/core/src/ai.ts`): DeepSeek V4.1 Flash (the default for both jobs, asked to reason at high effort), Claude Haiku 5.5, Claude Sonnet 5.5, Claude Opus 5.5, Claude Fable 5.2, GPT-6.2 Sol, GPT-6.3 Astra, Gemini 4 Hydrogen, Gemini 4 Neon and Gemini 4 Carbon. Each entry carries a rough cost per scan and per draft, which the picker shows: measured on one real bag in December 2026, except for Opus, Fable, Astra and Carbon, whose figures are scaled by price from their maker's measured model. DeepSeek's were measured on its 1017 snapshot; the 1214 snapshot now offered is priced lower, so they are an upper bound. A stored model that is later removed from the list falls back to the default. Disconnecting forgets the choice.
- **Search cost.** Drafts use OpenRouter's web plugin with `engine: 'exa'` (`DRAFT_SEARCH_ENGINE`). Left to itself OpenRouter uses the model maker's own search where one exists, which hands over whole pages: the same Sonnet draft cost $0.29 that way and $0.04 with Exa, for an equally good recipe.
- AI runs on each user's own provider account; ReBloomify pays for no AI usage. Providers are connector modules: described in `AI_PROVIDERS` (`packages/core/src/ai.ts`) and implemented behind the `AiProvider` interface in `apps/web/worker/ai/providers.ts`. OpenRouter is the first. A user has one connected provider at a time.
- Connecting happens on the **Settings** page (`/settings`, "AI connections"): either approve access at the provider (OAuth PKCE: `GET /api/ai/connect/:provider`, then `/api/ai/callback`) or paste an existing API key (`PUT /api/ai/key`), which is checked with the provider before it is saved.
- The key is stored encrypted under the same Worker secret as hub sessions (`HUB_SESSION_KEY`) and is deleted on disconnect or when OpenRouter rejects it.
- `POST /api/ai/scan-label` takes a downscaled photo (data URL), sends it to the model chosen for reading bags and returns coffee name, roaster, roaster location, growing region, process and variety. Fields the bag does not show come back null and are left as they were. Scanning reads the same photo that is saved with the recipe.
- **Matching a scanned bag.** The scan reply also lists up to three coffees already on ReBloomify that the bag looks like (`matches`, from `matchBrewables`): the one with exactly that name and roaster first, under any spelling it has had, then similar names. The form offers to keep the recipe with one of them, or to open its recipes instead of writing a new one.
- **Drafting a recipe** (`POST /api/ai/draft-recipe`, `apps/web/src/recipes/DraftRecipe.tsx`). Given a coffee's name or roaster, and optionally `givenNotes` (what the person wrote) and `base` (the recipe to adjust), the model chosen for drafting searches the web for brewing advice, the roaster's own page first, and replies with a recipe, a few sentences on where the numbers came from and whether the roaster's own advice was found. `draftToRecipe` in `packages/core/src/ai.ts` then brings every number inside the ranges xBloom's own recipes use and scales the pours to add up to dose × ratio, so a draft never triggers the compatibility note. The draft replaces the recipe in the editor as one undoable step; nothing is stored until the user saves. It works for tea too.
  - The sources shown are the pages the search actually returned (OpenRouter's `url_citation` annotations), not the ones the model names, which are only a fallback. Only `http(s)` links are kept.
  - The search is OpenRouter's `web` plugin on the chat completions API, five results a draft. A draft costs the user roughly one to three US cents: the search (about $0.007 with the default engine) plus the model's tokens.
  - OpenRouter's newest documentation steers towards a beta `openrouter:web_search` tool on its Responses API and calls the plugin deprecated. The plugin is used because it is the stable, documented form for chat completions; the call is isolated in `draftRecipe` (`apps/web/worker/ai/openrouter.ts`) for when that changes.
  - Not yet checked against the real OpenRouter: the draft has only run against the stand-in. That includes the wording that tells the model to adjust a recipe and which source comes first.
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

Recipe photos are stored in the `rebloomify-media` R2 bucket, which exists on the production account. On an account without R2, the bucket binding can be left out so the rest still deploys (photos are then off):

```sh
REBLOOMIFY_MEDIA=off pnpm run deploy
```

## Pages for search engines and link previews

The site is a single-page app, so on its own every address would send the same HTML. For the public pages the Worker fills that HTML in before sending it (`apps/web/worker/seo`):

- **Recipes** (`/recipes/:id`, or `/r/:code`), **coffees and teas** (`/reblooms/:id`), **profiles** (`/users/:id` or `/u/:username`), **brews** (`/brews/:id`) and the **feed** (`/feed`) get their own title, description, canonical address and link-preview tags, and their content as plain HTML inside the app's root element. The app replaces that content when it starts, so people see the app and anything that does not run scripts sees the content. A recipe is also described as a schema.org `Recipe`, and its photo, if it has one, is the link-preview picture.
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
