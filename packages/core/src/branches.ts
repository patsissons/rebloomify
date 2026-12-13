import { isPageUrl } from './urls'
import { z } from 'zod'
import { recipeSchema, type Recipe } from './recipe'

/** Coffee details carried by a branch (from the recipe's source). */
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
 * The coffee details a branch owner can set on their own recipe: what the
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

const descriptionSchema = z.string().trim().max(1000)

/** Body of `PATCH /api/branches/:id`. */
export const updateBranchSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  description: descriptionSchema.optional(),
  coffee: coffeeDetailsSchema.optional(),
  /**
   * The shared coffee this recipe belongs to: an id to attach it, null to
   * detach it. Left out, the coffee is worked out from the coffee's name.
   */
  brewableId: z.string().min(1).nullable().optional(),
})
export type UpdateBranch = z.infer<typeof updateBranchSchema>

/** One saved version of a recipe: the equivalent of a commit. */
export const iterationSchema = z.object({
  id: z.string(),
  branchId: z.string(),
  /** The iteration this one was made from; null for the first on a root. */
  parentId: z.string().nullable(),
  /** The author's ReBloomify account; null for recipes from a source. */
  authorId: z.string().nullable().default(null),
  authorName: z.string(),
  message: z.string(),
  recipe: recipeSchema,
  createdAt: z.number(),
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
})
export type Iteration = z.infer<typeof iterationSchema>

export const branchSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  /** What the recipe is and how it tastes, in the owner's words. */
  description: z.string().default(''),
  /** Where the recipe's photo (usually the bag) is served from, if any. */
  photoUrl: z.string().nullable().default(null),
  /** Null for an upstream branch: a recipe as published at its source. */
  ownerId: z.string().nullable(),
  ownerName: z.string().nullable(),
  /** The catalogue entry this upstream branch mirrors, if any. */
  catalogEntryId: z.number().nullable(),
  sourceUrl: z.string().nullable(),
  coffee: coffeeSchema,
  /** The shared coffee this recipe is attached to, if any. */
  brewableId: z.string().nullable().default(null),
  /** Brews logged across its iterations, and their average rating. */
  brews: z.number().int().default(0),
  rating: z.number().nullable().default(null),
  iterationCount: z.number(),
  updatedAt: z.number(),
})
export type BranchSummary = z.infer<typeof branchSummarySchema>

export const branchDetailSchema = branchSummarySchema.extend({
  /** Oldest first. */
  iterations: z.array(iterationSchema),
  /** The iteration (on another branch) this branch was forked from. */
  forkedFrom: z
    .object({
      iteration: iterationSchema,
      branchId: z.string(),
      branchTitle: z.string(),
    })
    .nullable(),
  /** Branches forked from any iteration of this one. */
  forks: z.array(branchSummarySchema),
})
export type BranchDetail = z.infer<typeof branchDetailSchema>

const messageSchema = z.string().trim().max(500).default('')

/**
 * Body of `POST /api/branches`: start a branch from scratch (no origin),
 * or by remixing an existing iteration, a catalogue recipe or a recipe
 * behind an xBloom share link. Remixing a catalogue recipe or a share link
 * is what stores that recipe on ReBloomify (as the branch's origin); merely
 * opening it in the editor stores nothing.
 */
export const createBranchSchema = z
  .object({
    fromIterationId: z.string().min(1).optional(),
    fromEntryId: z.number().int().positive().optional(),
    fromShareUrl: z.string().trim().min(1).max(500).optional(),
    title: z.string().trim().min(1).max(120),
    recipe: recipeSchema,
    message: messageSchema,
    /** Coffee details to set on the new branch, over those it inherits. */
    coffee: coffeeDetailsSchema.optional(),
    /** Attach the new branch to this shared coffee (see updateBranchSchema). */
    brewableId: z.string().min(1).optional(),
    description: descriptionSchema.default(''),
  })
  .refine(
    (body) =>
      [body.fromIterationId, body.fromEntryId, body.fromShareUrl].filter(
        (origin) => origin !== undefined,
      ).length <= 1,
    {
      message:
        'Give at most one of fromIterationId, fromEntryId and fromShareUrl',
    },
  )
export type CreateBranch = z.infer<typeof createBranchSchema>

/** A favourited iteration, as listed on the user's own page. */
export const favouriteIterationSchema = z.object({
  iterationId: z.string(),
  branchId: z.string(),
  branchTitle: z.string(),
  /** 1-based position of the iteration on its branch. */
  number: z.number().int(),
  authorName: z.string(),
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

/** Body of `POST /api/branches/:id/iterations`. */
export const createIterationSchema = z.object({
  recipe: recipeSchema,
  message: messageSchema,
})
export type CreateIteration = z.infer<typeof createIterationSchema>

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
  existing: z
    .object({ branchId: z.string(), iterationId: z.string() })
    .nullable(),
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
