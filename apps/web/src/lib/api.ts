import { z } from 'zod'
import {
  brewCommentSchema,
  brewDetailSchema,
  brewSchema,
  feedPageSchema,
  brewableDetailSchema,
  profileSchema,
  brewableSchema,
  shareLinkPreviewSchema,
  aiConnectionSchema,
  favouriteIterationSchema,
  hubConnectionSchema,
  hubConnectStatusSchema,
  hubCriteriaSchema,
  ingestFailureSchema,
  iterationSchema,
  labelScanResultSchema,
  recipeDraftSchema,
  recipePreviewSchema,
  recipeSchema,
  catalogFacetsSchema,
  catalogPageSchema,
  tagSearchSchema,
  type AiConnection,
  type EditBrewable,
  type Brew,
  type BrewComment,
  type BrewDetail,
  type FeedPage,
  type FeedScope,
  type UsernameProblem,
  type BrewableDetail,
  type LogBrew,
  type Profile,
  type Brewable,
  type PhotoCrop,
  type ShareLinkPreview,
  type AiProviderId,
  type CatalogFacets,
  type FavouriteIteration,
  type HubConnection,
  type HubConnectStatus,
  type HubCriteria,
  type HubShare,
  type IngestFailure,
  type LabelScan,
  draftRecipeRequestSchema,
  evidenceCandidatesSchema,
  mapShareRecord,
  parseShareLink,
  type DraftEvidence,
  type AiModelChoice,
  type RecipeDraft,
  type Iteration,
  type Recipe,
  type RecipePreview,
  type CatalogPage,
  type TagSearch,
  createIterationSchema,
  recipeDetailSchema,
  type MutationBlock,
  type RecipeDetail,
  type UpdateIteration,
} from '@rebloomify/core'

async function getJson(path: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(path, { signal })
  if (!response.ok) throw new Error(`${path} responded ${response.status}`)
  return response.json()
}

/** `search` is a query string without the leading `?`. */
export async function fetchCatalog(
  search: string,
  signal?: AbortSignal,
): Promise<CatalogPage> {
  const path = search ? `/api/catalog?${search}` : '/api/catalog'
  return catalogPageSchema.parse(await getJson(path, signal))
}

export async function fetchCatalogFacets(
  signal?: AbortSignal,
): Promise<CatalogFacets> {
  return catalogFacetsSchema.parse(await getJson('/api/catalog/facets', signal))
}

/** Tags matching the typed text, best first. */
export async function searchCatalogTags(
  text: string,
  signal?: AbortSignal,
): Promise<TagSearch['tags']> {
  const path = `/api/catalog/tags?q=${encodeURIComponent(text)}`
  return tagSearchSchema.parse(await getJson(path, signal)).tags
}

const sessionUserSchema = z.object({
  id: z.string(),
  username: z.string().nullable().default(null),
  name: z.string(),
  picture: z.string().nullable(),
  provider: z.string(),
})
export type SessionUser = z.infer<typeof sessionUserSchema>

/** The signed-in user, or null. */
export async function fetchSession(
  signal?: AbortSignal,
): Promise<SessionUser | null> {
  const body = await getJson('/api/auth/me', signal)
  return z.object({ user: sessionUserSchema.nullable() }).parse(body).user
}

export type SetUsernameResult =
  | { ok: true; username: string | null }
  | { ok: false; error: 'taken' | 'invalid'; problem?: UsernameProblem }

/** Choose the username in your address, or remove it with null. */
export async function setUsername(
  username: string | null,
): Promise<SetUsernameResult> {
  const response = await fetch('/api/auth/username', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username }),
  })
  const body: unknown = await response.json().catch(() => null)
  if (response.ok) {
    return {
      ok: true,
      username: z.object({ username: z.string().nullable() }).parse(body)
        .username,
    }
  }
  if (response.status !== 400 && response.status !== 409) {
    throw new Error(`Setting a username responded ${response.status}`)
  }
  const failure = z
    .object({
      error: z.enum(['taken', 'invalid']),
      problem: z.enum(['length', 'characters', 'reserved']).optional(),
    })
    .parse(body)
  return { ok: false, ...failure }
}

/** End the session; resolves to the URL the browser should visit next. */
export async function signOut(): Promise<string> {
  const response = await fetch('/api/auth/logout', { method: 'POST' })
  if (!response.ok) throw new Error(`Sign-out responded ${response.status}`)
  return z.object({ logoutUrl: z.string() }).parse(await response.json())
    .logoutUrl
}

/** A request the server refused, with its machine-readable reason if any. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string | null,
    /** What went wrong in words, when the server said. */
    readonly detail: string | null = null,
  ) {
    super(`Request failed (${status})`)
  }
}

async function send(
  method: string,
  path: string,
  body?: unknown,
): Promise<unknown> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const reason = z
      .object({ error: z.string(), detail: z.string().optional() })
      .safeParse(data)
    throw new ApiError(
      response.status,
      reason.success ? reason.data.error : null,
      reason.success ? (reason.data.detail ?? null) : null,
    )
  }
  return data
}

/** The signed-in person's favourite recipes, newest first. */
export async function fetchFavourites(
  signal?: AbortSignal,
): Promise<FavouriteIteration[]> {
  return z
    .object({ iterations: z.array(favouriteIterationSchema).default([]) })
    .parse(await getJson('/api/me/favourites', signal)).iterations
}

export async function setIterationFavourite(
  iterationId: string,
  favourite: boolean,
): Promise<void> {
  await send(
    favourite ? 'PUT' : 'DELETE',
    `/api/iterations/${encodeURIComponent(iterationId)}/favourite`,
  )
}

/**
 * Favourite the recipe a catalogue card stands for, storing it here first
 * if nobody has yet. Answers with that recipe's id; undo it with
 * `setIterationFavourite`.
 */
export async function favouriteEntry(entryId: number): Promise<string> {
  const body = await send('PUT', `/api/catalog/${entryId}/favourite`)
  return z.object({ iterationId: z.string() }).parse(body).iterationId
}

export type EntryRecipe =
  | { ok: true; preview: RecipePreview }
  | { ok: false; reason: IngestFailure | 'sign-in' | 'unknown' }

/**
 * A catalogue recipe's parameters, to open in the remix editor. Nothing is
 * stored on ReBloomify until a remix of it is saved.
 */
export async function fetchEntryRecipe(
  entryId: number,
  signal?: AbortSignal,
): Promise<EntryRecipe> {
  const response = await fetch(`/api/catalog/${entryId}/recipe`, { signal })
  const body: unknown = await response.json().catch(() => null)
  if (response.ok) {
    return { ok: true, preview: recipePreviewSchema.parse(body) }
  }
  if (response.status === 401) return { ok: false, reason: 'sign-in' }
  const reason = z.object({ error: ingestFailureSchema }).safeParse(body)
  return { ok: false, reason: reason.success ? reason.data.error : 'unknown' }
}

/** A recipe's page: it, its brewable, its lineage and what followed. */
export async function fetchRecipe(
  id: string,
  signal?: AbortSignal,
): Promise<RecipeDetail> {
  return recipeDetailSchema.parse(
    await getJson(`/api/iterations/${encodeURIComponent(id)}`, signal),
  )
}

/** The signed-in person's own recipes, most recently changed first. */
export async function fetchMyIterations(
  signal?: AbortSignal,
): Promise<Iteration[]> {
  const body = await getJson('/api/me/iterations', signal)
  return z.object({ iterations: z.array(iterationSchema) }).parse(body)
    .iterations
}

/** Why a change or deletion was refused, or `failed` for anything else. */
const mutationRefusal = (error: unknown): MutationRefusal => {
  const reason = z
    .enum(['forbidden', 'imported', 'others-depend'])
    .safeParse(error instanceof ApiError ? error.reason : null)
  return reason.success ? reason.data : 'failed'
}
export type MutationRefusal = Exclude<MutationBlock, null> | 'failed'

export type CreateIterationOutcome =
  | { ok: true; iterationId: string; brewableId: string }
  /** A recipe for a new coffee needs the coffee's name. */
  | { ok: false; reason: 'coffee-required' | 'failed' }

/** Save a recipe: a new coffee's first, or one based on another. */
export async function createIteration(
  input: z.input<typeof createIterationSchema>,
): Promise<CreateIterationOutcome> {
  try {
    const body = await send('POST', '/api/iterations', input)
    return {
      ok: true,
      ...z
        .object({ iterationId: z.string(), brewableId: z.string() })
        .parse(body),
    }
  } catch (error) {
    return {
      ok: false,
      reason:
        error instanceof ApiError && error.reason === 'coffee-required'
          ? 'coffee-required'
          : 'failed',
    }
  }
}

export type MutationOutcome =
  { ok: true } | { ok: false; reason: MutationRefusal }

/** Change your own recipe in place; refused once others depend on it. */
export async function updateIteration(
  id: string,
  input: UpdateIteration,
): Promise<MutationOutcome> {
  try {
    await send('PATCH', `/api/iterations/${encodeURIComponent(id)}`, input)
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: mutationRefusal(error) }
  }
}

export type DeleteIterationOutcome =
  /** `brewableId` is its coffee, if that is still there. */
  | { ok: true; brewableId: string | null }
  | { ok: false; reason: MutationRefusal }

/** Delete your own recipe and everything based on it. */
export async function deleteIteration(
  id: string,
): Promise<DeleteIterationOutcome> {
  try {
    const body = await send(
      'DELETE',
      `/api/iterations/${encodeURIComponent(id)}`,
    )
    return {
      ok: true,
      brewableId: z.object({ brewableId: z.string().nullable() }).parse(body)
        .brewableId,
    }
  } catch (error) {
    return { ok: false, reason: mutationRefusal(error) }
  }
}

/** Delete your own coffee or tea with every recipe for it. */
export async function deleteBrewable(id: string): Promise<MutationOutcome> {
  try {
    await send('DELETE', `/api/reblooms/${encodeURIComponent(id)}`)
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: mutationRefusal(error) }
  }
}

export type PublishOutcome =
  | { ok: true }
  /** The xBloom recipe differs; `xbloomRecipe` is what the link holds. */
  | { ok: false; reason: 'mismatch'; xbloomRecipe: Recipe }
  | { ok: false; reason: 'not-a-share-link' | 'source-unavailable' | 'failed' }

/** Link an iteration to the xBloom recipe recreated from it. */
export async function publishIteration(
  iterationId: string,
  shareUrl: string,
  force = false,
): Promise<PublishOutcome> {
  const response = await fetch(
    `/api/iterations/${encodeURIComponent(iterationId)}/publish`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shareUrl, force }),
    },
  )
  if (response.ok) return { ok: true }
  const body = z
    .object({ error: z.string(), xbloomRecipe: recipeSchema.optional() })
    .safeParse(await response.json().catch(() => null))
  if (body.success) {
    const { error, xbloomRecipe } = body.data
    if (error === 'mismatch' && xbloomRecipe) {
      return { ok: false, reason: 'mismatch', xbloomRecipe }
    }
    if (error === 'not-a-share-link' || error === 'source-unavailable') {
      return { ok: false, reason: error }
    }
  }
  return { ok: false, reason: 'failed' }
}

export async function unpublishIteration(iterationId: string): Promise<void> {
  await send(
    'DELETE',
    `/api/iterations/${encodeURIComponent(iterationId)}/publish`,
  )
}

/** Null when hub sharing is not available on this server. */
export async function fetchHubConnection(
  signal?: AbortSignal,
): Promise<HubConnection | null> {
  const response = await fetch('/api/hub/connection', { signal })
  if (!response.ok) return null
  return hubConnectionSchema.parse(await response.json())
}

export async function fetchHubCriteria(
  signal?: AbortSignal,
): Promise<HubCriteria> {
  return hubCriteriaSchema.parse(await getJson('/api/hub/criteria', signal))
}

/** Start connecting an xBloom hub account; resolves to the QR code text. */
export async function startHubConnect(): Promise<string> {
  const body = await send('POST', '/api/hub/connect')
  return z.object({ code: z.string() }).parse(body).code
}

export async function checkHubConnect(code: string): Promise<HubConnectStatus> {
  return hubConnectStatusSchema.parse(
    await send('POST', '/api/hub/connect/status', { code }),
  )
}

export async function disconnectHub(): Promise<void> {
  await send('DELETE', '/api/hub/connect')
}

export type HubShareOutcome =
  | { ok: true }
  | {
      ok: false
      reason: 'not-connected' | 'not-linked' | 'failed'
      message?: string
    }

export async function shareIterationOnHub(
  iterationId: string,
  details: HubShare,
): Promise<HubShareOutcome> {
  try {
    await send(
      'POST',
      `/api/iterations/${encodeURIComponent(iterationId)}/hub-share`,
      details,
    )
    return { ok: true }
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.reason === 'not-connected' || error.reason === 'not-linked') {
        return { ok: false, reason: error.reason }
      }
    }
    return { ok: false, reason: 'failed' }
  }
}

/** The user's AI connection; null when AI is not available on this server. */
export async function fetchAiConnection(
  signal?: AbortSignal,
): Promise<AiConnection | null> {
  const response = await fetch('/api/ai/connection', { signal })
  if (!response.ok) return null
  return aiConnectionSchema.parse(await response.json())
}

/** Choose the model for reading bags and the one for drafting recipes. */
export async function saveAiModels(models: AiModelChoice): Promise<void> {
  await send('PUT', '/api/ai/models', models)
}

export type SaveAiKeyOutcome =
  'saved' | 'invalid-key' | 'unavailable' | 'failed'

/** Connect an AI provider by pasting an existing API key. */
export async function saveAiKey(
  provider: AiProviderId,
  key: string,
): Promise<SaveAiKeyOutcome> {
  try {
    await send('PUT', '/api/ai/key', { provider, key })
    return 'saved'
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.reason === 'invalid-key' || error.reason === 'unavailable') {
        return error.reason
      }
    }
    return 'failed'
  }
}

export async function disconnectAi(): Promise<void> {
  await send('DELETE', '/api/ai/connect')
}

type AiProblem = 'not-connected' | 'no-credit' | 'failed'

const aiProblem = (error: unknown): AiProblem =>
  error instanceof ApiError &&
  (error.reason === 'not-connected' || error.reason === 'no-credit')
    ? error.reason
    : 'failed'

export type LabelScanOutcome =
  /** `matches` are coffees already on ReBloomify that the bag looks like. */
  | { ok: true; scan: LabelScan; matches: Brewable[] }
  | { ok: false; reason: AiProblem }

/** Read a coffee bag photo (a data URL) with the user's own AI account. */
export async function scanBagLabel(image: string): Promise<LabelScanOutcome> {
  try {
    const body = await send('POST', '/api/ai/scan-label', { image })
    const { matches, ...scan } = labelScanResultSchema.parse(body)
    return { ok: true, scan, matches }
  } catch (error) {
    return { ok: false, reason: aiProblem(error) }
  }
}

export type RecipeDraftOutcome =
  | { ok: true; draft: RecipeDraft }
  /** `detail` is what the AI provider or the model said went wrong. */
  | { ok: false; reason: AiProblem; detail: string | null }

/**
 * Where the browser fetches one xBloom recipe from. In development and
 * tests a stand-in on our own server answers, so xBloom is never called.
 */
const XBLOOM_RECIPE_API = import.meta.env.DEV
  ? '/api/dev/xbloom/RecipeDetail.html'
  : 'https://client-api.xbloom.com/RecipeDetail.html'

/** One xBloom recipe, fetched by this browser; null if it cannot be had. */
async function fetchXbloomRecipe(shareUrl: string) {
  const shareId = parseShareLink(shareUrl)
  if (!shareId) return null
  try {
    const response = await fetch(XBLOOM_RECIPE_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // The values xBloom's own public share page sends.
      body: JSON.stringify({
        tableIdOfRSA: shareId,
        interfaceVersion: 19700101,
        skey: 'testskey',
      }),
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) return null
    const mapped = mapShareRecord(await response.json())
    return mapped.ok ? mapped.shared : null
  } catch {
    return null
  }
}

type DraftInput = z.input<typeof draftRecipeRequestSchema>

/**
 * xBloom's own recipes for coffees like this one, as evidence for a
 * draft. The server names the most similar ones in the catalogue and this
 * browser fetches each from xBloom; nothing is stored. Any failure just
 * means less evidence.
 */
export async function collectDraftEvidence(
  coffee: DraftInput,
): Promise<DraftEvidence[]> {
  try {
    // Only the coffee is needed to find similar recipes: what the person
    // wrote and the recipe being adjusted go with the draft itself.
    const { givenNotes: _notes, base: _base, ...details } = coffee
    const { entries } = evidenceCandidatesSchema.parse(
      await send('POST', '/api/ai/draft-evidence', details),
    )
    const found = await Promise.all(
      entries.map(async (entry) => {
        const shared = await fetchXbloomRecipe(entry.shareUrl)
        return shared
          ? {
              entryId: entry.id,
              title: entry.title.slice(0, 120),
              recipe: shared.recipe,
              roast:
                shared.coffee.roast !== null &&
                Number.isInteger(shared.coffee.roast) &&
                shared.coffee.roast >= 1 &&
                shared.coffee.roast <= 5
                  ? shared.coffee.roast
                  : null,
              process: shared.coffee.process?.slice(0, 120) ?? null,
              origin: shared.coffee.origin?.slice(0, 120) ?? null,
            }
          : null
      }),
    )
    return found.filter((item) => item !== null)
  } catch {
    return []
  }
}

/**
 * Draft a recipe for a coffee with the user's own AI account: from the
 * roaster's advice, xBloom's own recipes for similar coffees (collected
 * here first) and recipes on ReBloomify for similar coffees. Nothing is
 * stored.
 */
export async function draftRecipe(
  coffee: DraftInput,
): Promise<RecipeDraftOutcome> {
  try {
    const evidence = await collectDraftEvidence(coffee)
    const body = await send('POST', '/api/ai/draft-recipe', {
      ...coffee,
      evidence,
    })
    return { ok: true, draft: recipeDraftSchema.parse(body) }
  } catch (error) {
    return {
      ok: false,
      reason: aiProblem(error),
      detail: error instanceof ApiError ? error.detail : null,
    }
  }
}

/**
 * The photo on a roaster's page for a coffee, or null when the page has
 * none that can be used (or cannot be read).
 */
export async function fetchPagePhoto(
  url: string,
  signal?: AbortSignal,
): Promise<Blob | null> {
  try {
    const response = await fetch('/api/ai/page-photo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      signal,
    })
    return response.ok ? await response.blob() : null
  } catch {
    return null
  }
}

/** Whether recipe photos can be saved on this server. */
export async function fetchPhotoUploads(
  signal?: AbortSignal,
): Promise<boolean> {
  const response = await fetch('/api/media', { signal })
  if (!response.ok) return false
  return z.object({ uploads: z.boolean() }).parse(await response.json()).uploads
}

/** Save a photo (a data URL) as a brewable's photo. */
export function uploadBrewablePhoto(
  brewableId: string,
  dataUrl: string,
): Promise<void> {
  return putPhoto(
    `/api/reblooms/${encodeURIComponent(brewableId)}/photo`,
    dataUrl,
  )
}

/** Choose the part of a brewable's photo to show; null shows all of it. */
export async function setBrewablePhotoCrop(
  brewableId: string,
  crop: PhotoCrop | null,
): Promise<void> {
  await send(
    'PUT',
    `/api/reblooms/${encodeURIComponent(brewableId)}/photo/crop`,
    { crop },
  )
}

/** Keep a copy of the cropped part of a brewable's photo (a data URL). */
export function uploadBrewablePhotoPreview(
  brewableId: string,
  dataUrl: string,
): Promise<void> {
  return putPhoto(
    `/api/reblooms/${encodeURIComponent(brewableId)}/photo/preview`,
    dataUrl,
  )
}

export async function removeBrewablePhoto(brewableId: string): Promise<void> {
  await send('DELETE', `/api/reblooms/${encodeURIComponent(brewableId)}/photo`)
}

export type ShareLinkRecipe =
  | { ok: true; preview: ShareLinkPreview }
  | { ok: false; reason: IngestFailure | 'sign-in' | 'unknown' }

const ingestFailure = (
  error: unknown,
): IngestFailure | 'sign-in' | 'unknown' => {
  if (!(error instanceof ApiError)) return 'unknown'
  if (error.status === 401) return 'sign-in'
  const reason = ingestFailureSchema.safeParse(error.reason)
  return reason.success ? reason.data : 'unknown'
}

/**
 * The recipe behind a pasted xBloom share link, to open in the remix
 * editor. Nothing is stored until it is kept, brewed or remixed.
 */
export async function fetchShareLinkRecipe(
  shareUrl: string,
): Promise<ShareLinkRecipe> {
  try {
    const body = await send('POST', '/api/share-link/preview', { shareUrl })
    return { ok: true, preview: shareLinkPreviewSchema.parse(body) }
  } catch (error) {
    return { ok: false, reason: ingestFailure(error) }
  }
}

/** Keep a share link's recipe as it is; resolves to its iteration id. */
export async function importShareLink(shareUrl: string): Promise<string> {
  const body = await send('POST', '/api/share-link/import', { shareUrl })
  return z.object({ iterationId: z.string() }).parse(body).iterationId
}

const loggedBrewSchema = z.object({ brewId: z.string() })

/** Send a photo (a data URL) as the body of a PUT. */
async function putPhoto(path: string, dataUrl: string): Promise<void> {
  // Turn the data URL back into the image's bytes.
  const blob = await (await fetch(dataUrl)).blob()
  const response = await fetch(path, {
    method: 'PUT',
    headers: { 'Content-Type': blob.type },
    body: blob,
  })
  if (!response.ok) throw new ApiError(response.status, null)
}

/**
 * Add the photo to a brew that has just been logged. The brew is already
 * saved, so a photo that fails to upload does not undo it.
 */
const addBrewPhoto = (brewId: string, photo: string | null | undefined) =>
  photo
    ? putPhoto(`/api/brews/${encodeURIComponent(brewId)}/photo`, photo).catch(
        () => {},
      )
    : Promise.resolve()

/** Log a brew of one exact iteration. */
export async function logIterationBrew(
  iterationId: string,
  brew: LogBrew,
  photo?: string | null,
): Promise<void> {
  const body = await send(
    'POST',
    `/api/iterations/${encodeURIComponent(iterationId)}/brews`,
    brew,
  )
  const logged = loggedBrewSchema.parse(body)
  await addBrewPhoto(logged.brewId, photo)
}

export type EntryBrewOutcome =
  /** `brewId` is the brew just logged, to link to. */
  | { ok: true; brewId: string }
  | { ok: false; reason: IngestFailure | 'sign-in' | 'unknown' }

/** Log a brew of a catalogue recipe (which stores the recipe if needed). */
export async function logEntryBrew(
  entryId: number,
  brew: LogBrew,
  photo?: string | null,
): Promise<EntryBrewOutcome> {
  try {
    const body = await send('POST', `/api/catalog/${entryId}/brews`, brew)
    const logged = loggedBrewSchema.parse(body)
    await addBrewPhoto(logged.brewId, photo)
    return { ok: true, brewId: logged.brewId }
  } catch (error) {
    return { ok: false, reason: ingestFailure(error) }
  }
}

export async function deleteBrew(brewId: string): Promise<void> {
  await send('DELETE', `/api/brews/${encodeURIComponent(brewId)}`)
}

const brewListSchema = z.object({ brews: z.array(brewSchema) })

export async function fetchMyBrews(signal?: AbortSignal): Promise<Brew[]> {
  return brewListSchema.parse(await getJson('/api/me/brews', signal)).brews
}

/** Brews of one exact recipe. */
export async function fetchIterationBrews(
  iterationId: string,
  signal?: AbortSignal,
): Promise<Brew[]> {
  const path = `/api/iterations/${encodeURIComponent(iterationId)}/brews`
  return brewListSchema.parse(await getJson(path, signal)).brews
}

/** The signed-in person's own brews of one recipe, newest first. */
export async function fetchMyIterationBrews(
  iterationId: string,
  signal?: AbortSignal,
): Promise<Brew[]> {
  const path = `/api/iterations/${encodeURIComponent(iterationId)}/brews?mine=1`
  return brewListSchema.parse(await getJson(path, signal)).brews
}

export async function fetchProfile(
  userId: string,
  signal?: AbortSignal,
): Promise<Profile> {
  return profileSchema.parse(
    await getJson(`/api/users/${encodeURIComponent(userId)}`, signal),
  )
}

/** Stored recipes matching the typed text; the most brewed when empty. */
export async function searchRecipes(
  text: string,
  signal?: AbortSignal,
): Promise<Iteration[]> {
  const body = await getJson(
    `/api/recipes?q=${encodeURIComponent(text)}`,
    signal,
  )
  return z.object({ recipes: z.array(iterationSchema) }).parse(body).recipes
}

/** Shared coffees matching the typed text; the most used when empty. */
export async function searchBrewables(
  text: string,
  signal?: AbortSignal,
): Promise<Brewable[]> {
  const body = await getJson(
    `/api/reblooms?q=${encodeURIComponent(text)}`,
    signal,
  )
  return z.object({ brewables: z.array(brewableSchema) }).parse(body).brewables
}

export async function fetchBrewable(
  id: string,
  signal?: AbortSignal,
): Promise<BrewableDetail> {
  return brewableDetailSchema.parse(
    await getJson(`/api/reblooms/${encodeURIComponent(id)}`, signal),
  )
}

export type EditBrewableOutcome =
  | { ok: true }
  /** Another coffee already has that name and roaster. */
  | { ok: false; reason: 'duplicate'; brewableId: string }
  | { ok: false; reason: MutationRefusal }

/** Change the details of your own coffee or tea. */
export async function editBrewable(
  id: string,
  details: EditBrewable,
): Promise<EditBrewableOutcome> {
  const response = await fetch(`/api/reblooms/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(details),
  })
  if (response.ok) return { ok: true }
  const data: unknown = await response.json().catch(() => null)
  const body = z
    .object({ error: z.literal('duplicate'), brewableId: z.string() })
    .safeParse(data)
  if (body.success) {
    return { ok: false, reason: 'duplicate', brewableId: body.data.brewableId }
  }
  const refused = z
    .object({ error: z.enum(['forbidden', 'imported', 'others-depend']) })
    .safeParse(data)
  return { ok: false, reason: refused.success ? refused.data.error : 'failed' }
}

/** Merge one shared coffee into another; every recipe moves to `intoId`. */
export async function mergeBrewable(id: string, intoId: string): Promise<void> {
  await send('POST', `/api/reblooms/${encodeURIComponent(id)}/merge`, {
    intoId,
  })
}

/** One page of the feed, newest first; `before` continues from a page. */
export async function fetchFeed(
  scope: FeedScope,
  before: string | null,
  signal?: AbortSignal,
): Promise<FeedPage> {
  const query = new URLSearchParams({ scope, ...(before ? { before } : {}) })
  return feedPageSchema.parse(await getJson(`/api/feed?${query}`, signal))
}

export async function fetchBrew(
  brewId: string,
  signal?: AbortSignal,
): Promise<BrewDetail> {
  return brewDetailSchema.parse(
    await getJson(`/api/brews/${encodeURIComponent(brewId)}`, signal),
  )
}

export async function setBrewLike(
  brewId: string,
  liked: boolean,
): Promise<void> {
  await send(
    liked ? 'PUT' : 'DELETE',
    `/api/brews/${encodeURIComponent(brewId)}/like`,
  )
}

export async function postComment(
  brewId: string,
  body: string,
): Promise<BrewComment> {
  return brewCommentSchema.parse(
    await send('POST', `/api/brews/${encodeURIComponent(brewId)}/comments`, {
      body,
    }),
  )
}

export async function deleteComment(commentId: string): Promise<void> {
  await send('DELETE', `/api/comments/${encodeURIComponent(commentId)}`)
}

export async function setFollow(
  userId: string,
  following: boolean,
): Promise<void> {
  await send(
    following ? 'PUT' : 'DELETE',
    `/api/users/${encodeURIComponent(userId)}/follow`,
  )
}
