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
})
export type CoffeeDetails = z.infer<typeof coffeeDetailsSchema>

/** Body of `PATCH /api/branches/:id`. */
export const updateBranchSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  coffee: coffeeDetailsSchema.optional(),
})
export type UpdateBranch = z.infer<typeof updateBranchSchema>

/** One saved version of a recipe: the equivalent of a commit. */
export const iterationSchema = z.object({
  id: z.string(),
  branchId: z.string(),
  /** The iteration this one was made from; null for the first on a root. */
  parentId: z.string().nullable(),
  authorName: z.string(),
  message: z.string(),
  recipe: recipeSchema,
  createdAt: z.number(),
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
  /** Null for an upstream branch: a recipe as published at its source. */
  ownerId: z.string().nullable(),
  ownerName: z.string().nullable(),
  /** The catalogue entry this upstream branch mirrors, if any. */
  catalogEntryId: z.number().nullable(),
  sourceUrl: z.string().nullable(),
  coffee: coffeeSchema,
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
 * Body of `POST /api/branches`: start a branch by remixing either an
 * existing iteration or a catalogue recipe. Remixing a catalogue recipe is
 * what stores that recipe on ReBloomify (as the branch's origin); merely
 * opening it in the editor stores nothing.
 */
export const createBranchSchema = z
  .object({
    fromIterationId: z.string().min(1).optional(),
    fromEntryId: z.number().int().positive().optional(),
    title: z.string().trim().min(1).max(120),
    recipe: recipeSchema,
    message: messageSchema,
    /** Coffee details to set on the new branch, over those it inherits. */
    coffee: coffeeDetailsSchema.optional(),
  })
  .refine(
    (body) =>
      (body.fromIterationId === undefined) !== (body.fromEntryId === undefined),
    { message: 'Give exactly one of fromIterationId and fromEntryId' },
  )
export type CreateBranch = z.infer<typeof createBranchSchema>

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
  'source-unavailable',
  'malformed',
  'tea-unsupported',
  'no-pours',
  'invalid-recipe',
])
export type IngestFailure = z.infer<typeof ingestFailureSchema>

export const INGEST_FAILURE_MESSAGES: Record<IngestFailure, string> = {
  'not-found': 'That recipe is no longer in the catalogue.',
  'source-unavailable': 'xBloom did not respond. Please try again in a moment.',
  malformed: 'xBloom returned something unexpected for this recipe.',
  'tea-unsupported': 'Tea recipes cannot be remixed yet.',
  'no-pours':
    'xBloom shares this recipe without its pours, so it cannot be loaded.',
  'invalid-recipe': 'This recipe has values ReBloomify cannot represent yet.',
}
