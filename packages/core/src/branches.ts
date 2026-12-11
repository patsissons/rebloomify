import { z } from 'zod'
import { recipeSchema } from './recipe'

/** Coffee details carried by a branch (from the recipe's source). */
export const coffeeSchema = z.object({
  name: z.string().nullable(),
  origin: z.string().nullable(),
  process: z.string().nullable(),
  varietal: z.string().nullable(),
  roast: z.number().nullable(),
  flavor: z.string().nullable(),
})
export type Coffee = z.infer<typeof coffeeSchema>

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

/** Body of `POST /api/branches`: start a branch by remixing an iteration. */
export const createBranchSchema = z.object({
  fromIterationId: z.string().min(1),
  title: z.string().trim().min(1).max(120),
  recipe: recipeSchema,
  message: messageSchema,
})
export type CreateBranch = z.infer<typeof createBranchSchema>

/** Body of `POST /api/branches/:id/iterations`. */
export const createIterationSchema = z.object({
  recipe: recipeSchema,
  message: messageSchema,
})
export type CreateIteration = z.infer<typeof createIterationSchema>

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
