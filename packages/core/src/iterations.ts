import { isPageUrl } from './urls'
import { z } from 'zod'
import { recipeSchema, type Recipe } from './recipe'

/** A coffee's details as a recipe from a source describes them. */
export const coffeeSchema = z.object({
  name: z.string().nullable(),
  origin: z.string().nullable(),
  process: z.string().nullable(),
  varietal: z.string().nullable(),
  roast: z.number().nullable(),
  flavor: z.string().nullable(),
  /** Who roasted the coffee. Only people know this: sources do not say. */
  roaster: z.string().nullable().default(null),
  /** Where the roaster is, as "City, Country". */
  roasterRegion: z.string().nullable().default(null),
  /** The roaster's own page for this coffee, when the owner gave it. */
  pageUrl: z.string().nullable().default(null),
})
export type Coffee = z.infer<typeof coffeeSchema>

const detail = z
  .string()
  .trim()
  .max(120)
  .nullable()
  .transform((value) => value || null)

/**
 * The details a person gives of the coffee a new recipe is for: what the
 * coffee is, who roasted it and where, and where it was grown.
 */
export const coffeeDetailsSchema = z.object({
  name: detail,
  roaster: detail,
  roasterRegion: detail,
  /** Growing region, free text (e.g. "Guji, Ethiopia"). */
  origin: detail,
  process: detail.default(null),
  varietal: detail.default(null),
  /** 1 (light) to 5 (dark). Left out, the roast already stored is kept. */
  roast: z.number().int().min(1).max(5).nullable().optional(),
  /**
   * The roaster's own page for this coffee (a public https address).
   * Left out, the one already stored is kept; empty removes it.
   */
  pageUrl: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .transform((value) => (value === '' ? null : value))
    .refine((value) => value === null || isPageUrl(value), {
      message: 'Give a full https address',
    })
    .optional(),
})
export type CoffeeDetails = z.infer<typeof coffeeDetailsSchema>

/** The brewable a recipe belongs to, as much as a list of recipes needs. */
export const iterationCoffeeSchema = z.object({
  id: z.string(),
  name: z.string(),
  roaster: z.string().nullable(),
  kind: z.enum(['coffee', 'tea']).default('coffee'),
  /** Where the brewable's photo (usually the bag) is served from. */
  photoUrl: z.string().nullable().default(null),
})

/**
 * A recipe. Every recipe is an iteration: a brewable's first recipe is its
 * root (`baseId` null) and every other is based on exactly one other
 * iteration of the same brewable.
 */
export const iterationSchema = z.object({
  id: z.string(),
  /** Its short code, for reading out and typing in (see `codes.ts`). */
  code: z.string().default(''),
  brewableId: z.string(),
  /** The iteration this one is based on; null for the brewable's root. */
  baseId: z.string().nullable(),
  /** Its owner's account; null only for old recipes stored without one. */
  ownerId: z.string().nullable().default(null),
  /** Who wrote it: for a recipe from xBloom, its author there. */
  authorName: z.string(),
  /** What its author calls this version; may be empty. */
  name: z.string().default(''),
  message: z.string(),
  recipe: recipeSchema,
  createdAt: z.number(),
  updatedAt: z.number(),
  /** Stored from an xBloom recipe: it is xBloom's, so it never changes. */
  imported: z.boolean().default(false),
  /** Where it was published, when it came from a source. */
  sourceUrl: z.string().nullable().default(null),
  /** The catalogue entry it was stored from, if any. */
  catalogEntryId: z.number().nullable().default(null),
  /** How many ReBloomify users have favourited this exact iteration. */
  favourites: z.number().int().default(0),
  /** Brews logged of this exact iteration, and their average rating. */
  brews: z.number().int().default(0),
  rating: z.number().nullable().default(null),
  /**
   * Where this iteration lives on xBloom, once its author has recreated it
   * there and linked it back. `hubUrl` appears after the recipe has also
   * been shared on xBloom's Recipe Hub and the catalogue has synced.
   */
  published: z
    .object({ shareUrl: z.string(), hubUrl: z.string().nullable() })
    .nullable(),
  /** The brewable it belongs to, in brief. */
  coffee: iterationCoffeeSchema,
})
export type Iteration = z.infer<typeof iterationSchema>

/** What to call a recipe: its own name, or its place in the brewable. */
export function iterationLabel(
  iteration: Pick<Iteration, 'name' | 'baseId'>,
): string {
  return (
    iteration.name.trim() ||
    (iteration.baseId === null ? 'Original recipe' : 'Iteration')
  )
}

/**
 * Why a recipe or brewable cannot be changed or deleted by the person
 * asking, or null when they can.
 *
 * - `forbidden`: it is not theirs.
 * - `imported`: it came from xBloom, whose recipes are kept as published
 *   (it can still be deleted).
 * - `others-depend`: someone else has brewed it or based a recipe on it.
 */
export const mutationBlockSchema = z
  .enum(['forbidden', 'imported', 'others-depend'])
  .nullable()
export type MutationBlock = z.infer<typeof mutationBlockSchema>

export const MUTATION_BLOCK_MESSAGES: Record<
  Exclude<MutationBlock, null>,
  string
> = {
  forbidden: 'Only its owner can do that.',
  imported:
    'It came from xBloom and is kept as published there. You can base a recipe of your own on it.',
  'others-depend':
    'Someone else has brewed it or based a recipe on it, so it stays as it is. You can base a new recipe on it.',
}

const messageSchema = z.string().trim().max(1000).default('')
const nameSchema = z.string().trim().max(120).default('')

/**
 * Body of `POST /api/iterations`: save a recipe.
 *
 * - With `baseId`, `fromEntryId` or `fromShareUrl`: a new iteration based
 *   on that recipe, in its brewable. Basing one on a catalogue recipe or a
 *   share link is what stores that recipe on ReBloomify first; merely
 *   opening it in the editor stores nothing.
 * - With `brewableId`: a new iteration for that brewable, based on its root.
 * - With neither: a recipe for the coffee described in `coffee` (which
 *   needs a name). A coffee that is not here yet becomes a new brewable
 *   with this as its root; one that is, gets this as an iteration based on
 *   its root.
 */
export const createIterationSchema = z
  .object({
    baseId: z.string().min(1).optional(),
    fromEntryId: z.number().int().positive().optional(),
    fromShareUrl: z.string().trim().min(1).max(500).optional(),
    brewableId: z.string().min(1).optional(),
    name: nameSchema,
    recipe: recipeSchema,
    message: messageSchema,
    coffee: coffeeDetailsSchema.optional(),
  })
  .refine(
    (body) =>
      [
        body.baseId,
        body.fromEntryId,
        body.fromShareUrl,
        body.brewableId,
      ].filter((origin) => origin !== undefined).length <= 1,
    {
      message:
        'Give at most one of baseId, fromEntryId, fromShareUrl and brewableId',
    },
  )
export type CreateIteration = z.infer<typeof createIterationSchema>

/** Body of `PATCH /api/iterations/:id`: change your own recipe in place. */
export const updateIterationSchema = z.object({
  name: z.string().trim().max(120).optional(),
  message: z.string().trim().max(1000).optional(),
  recipe: recipeSchema.optional(),
})
export type UpdateIteration = z.infer<typeof updateIterationSchema>

/** A favourited recipe, as listed on a person's pages. */
export const favouriteIterationSchema = z.object({
  iterationId: z.string(),
  /** The recipe's own name, when it has one. */
  name: z.string().default(''),
  /** Whether it is its brewable's first recipe. */
  root: z.boolean().default(false),
  authorName: z.string(),
  /** The coffee or tea it is for, e.g. "Roaster · Coffee". */
  brewableLabel: z.string(),
})
export type FavouriteIteration = z.infer<typeof favouriteIterationSchema>

/** A sensible starting point for a recipe written from scratch. */
export const STARTER_RECIPE: Recipe = {
  machine: 'studio',
  cupType: 'omni',
  doseG: 15,
  ratio: 16,
  grindSize: 55,
  rpm: 100,
  bypass: null,
  pours: [
    [45, 30],
    [95, 10],
    [100, 5],
  ].map(([volumeMl, pauseS]) => ({
    volumeMl: volumeMl!,
    temperatureC: 92,
    flowRateMlPerS: 3,
    pattern: 'circular' as const,
    pauseS: pauseS!,
    agitateBefore: false,
    agitateAfter: false,
  })),
}

/** A sensible starting point for a tea recipe: two steeps in the tea brewer. */
export const STARTER_TEA_RECIPE: Recipe = {
  machine: 'studio',
  cupType: 'tea',
  doseG: 5,
  ratio: 36,
  grindSize: null,
  rpm: null,
  bypass: null,
  pours: [120, 60].map((pauseS) => ({
    volumeMl: 90,
    temperatureC: 95,
    flowRateMlPerS: 3.5,
    pattern: 'spiral' as const,
    pauseS,
    agitateBefore: false,
    agitateAfter: false,
  })),
}

/**
 * A catalogue recipe's parameters, for opening in the remix editor. Fetched
 * from the source for this request unless the recipe is already stored.
 */
export const recipePreviewSchema = z.object({
  entryId: z.number(),
  title: z.string(),
  authorName: z.string(),
  recipe: recipeSchema,
  coffee: coffeeSchema,
  /** Set when the recipe is already stored on ReBloomify. */
  existing: z.object({ iterationId: z.string() }).nullable(),
})
export type RecipePreview = z.infer<typeof recipePreviewSchema>

/** Body of the share-link routes: the link the xBloom app gives. */
export const shareLinkSchema = z.object({
  shareUrl: z.string().trim().min(1).max(500),
})

/**
 * The recipe behind a pasted xBloom share link, for opening in the remix
 * editor. Like a catalogue preview, nothing is stored by looking at it.
 */
export const shareLinkPreviewSchema = recipePreviewSchema
  .omit({ entryId: true })
  .extend({ shareUrl: z.string() })
export type ShareLinkPreview = z.infer<typeof shareLinkPreviewSchema>

/** Body of `POST /api/iterations/:id/publish`. */
export const publishIterationSchema = z.object({
  /** The share link the xBloom app gives for the recreated recipe. */
  shareUrl: z.string().trim().min(1).max(500),
  /** Link even though the xBloom recipe differs from the iteration. */
  force: z.boolean().default(false),
})
export type PublishIteration = z.infer<typeof publishIterationSchema>

export const XBLOOM_HUB_SHARE_URL = 'https://collective.xbloom.com/share'

/**
 * A recipe with the parts that cannot be meaningfully compared across
 * systems removed (xBloom names pours itself).
 */
export function comparableRecipe(recipe: Recipe): Recipe {
  return {
    ...recipe,
    pours: recipe.pours.map(({ name: _name, ...pour }) => pour),
  }
}

/** Why a catalogue recipe could not be loaded from its source. */
export const ingestFailureSchema = z.enum([
  'not-found',
  'not-a-share-link',
  'source-unavailable',
  'malformed',
  'no-pours',
  'invalid-recipe',
])
export type IngestFailure = z.infer<typeof ingestFailureSchema>

export const INGEST_FAILURE_MESSAGES: Record<IngestFailure, string> = {
  'not-found': 'That recipe is no longer in the catalogue.',
  'not-a-share-link':
    'That is not an xBloom share link. It should start with https://share-h5.xbloom.com/',
  'source-unavailable': 'xBloom did not respond. Please try again in a moment.',
  malformed: 'xBloom returned something unexpected for this recipe.',
  'no-pours':
    'xBloom shares this recipe without its pours, so it cannot be loaded.',
  'invalid-recipe': 'This recipe has values ReBloomify cannot represent yet.',
}

/** One choice in the hub's share form (an origin, a variety, a flavour…). */
const hubOptionSchema = z.object({ value: z.string(), name: z.string() })
export type HubOption = z.infer<typeof hubOptionSchema>

/** The choices xBloom's Recipe Hub offers when sharing a recipe. */
export const hubCriteriaSchema = z.object({
  coffeeTypes: z.array(hubOptionSchema),
  origins: z.array(hubOptionSchema),
  varietals: z.array(hubOptionSchema),
  processes: z.array(hubOptionSchema),
  roasts: z.array(hubOptionSchema),
  flavors: z.array(hubOptionSchema),
})
export type HubCriteria = z.infer<typeof hubCriteriaSchema>

/** Whether the signed-in user has connected their xBloom hub account. */
export const hubConnectionSchema = z.object({
  connected: z.boolean(),
  userName: z.string().nullable(),
})
export type HubConnection = z.infer<typeof hubConnectionSchema>

/** Progress of a "scan this in the xBloom app" connection. */
export const hubConnectStatusSchema = z.object({
  status: z.enum(['waiting', 'scanned', 'approved', 'expired']),
  userName: z.string().nullable().default(null),
})
export type HubConnectStatus = z.infer<typeof hubConnectStatusSchema>

const idList = z.array(z.string().min(1).max(20)).min(1).max(10)

/** Body of `POST /api/iterations/:id/hub-share`: the hub's bean details. */
export const hubShareSchema = z.object({
  recipeName: z.string().trim().min(1).max(100),
  coffeeTypeId: z.string().min(1).max(20),
  originIds: idList,
  varietalIds: idList,
  processIds: idList,
  flavorIds: z.array(z.string().min(1).max(20)).min(1).max(20),
  roast: z.number().int().min(1).max(5),
  description: z.string().trim().max(1000).default(''),
})
export type HubShare = z.infer<typeof hubShareSchema>
