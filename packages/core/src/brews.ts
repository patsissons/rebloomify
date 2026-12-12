import { z } from 'zod'
import { branchSummarySchema } from './branches'
import { brewableChangeSchema, brewableSchema } from './brewables'

/** Body of the "log a brew" requests: how it went. Both parts optional. */
export const logBrewSchema = z.object({
  /** 1 (poor) to 5 (excellent); null when not rated. */
  rating: z.number().int().min(1).max(5).nullable().default(null),
  notes: z.string().trim().max(1000).default(''),
})
export type LogBrew = z.infer<typeof logBrewSchema>

/** One time someone brewed one exact iteration of a recipe. */
export const brewSchema = z.object({
  id: z.string(),
  iterationId: z.string(),
  branchId: z.string(),
  branchTitle: z.string(),
  /** 1-based position of the iteration on its branch. */
  number: z.number().int(),
  userId: z.string(),
  userName: z.string(),
  userPicture: z.string().nullable(),
  rating: z.number().nullable(),
  notes: z.string(),
  brewedAt: z.number(),
})
export type Brew = z.infer<typeof brewSchema>

/** A person's public page: who they are, their recipes and their brews. */
export const profileSchema = z.object({
  user: z.object({
    id: z.string(),
    name: z.string(),
    picture: z.string().nullable(),
    joinedAt: z.number(),
  }),
  branches: z.array(branchSummarySchema),
  brews: z.array(brewSchema),
})
export type Profile = z.infer<typeof profileSchema>

/** A coffee or tea with every recipe made for it and the latest brews of them. */
export const brewableDetailSchema = z.object({
  brewable: brewableSchema,
  branches: z.array(branchSummarySchema),
  brews: z.array(brewSchema),
  /** The latest corrections made to it, newest first. */
  changes: z.array(brewableChangeSchema).default([]),
})
export type BrewableDetail = z.infer<typeof brewableDetailSchema>

/** Average rating to one decimal place, e.g. "4.3"; null when unrated. */
export function formatRating(rating: number | null): string | null {
  return rating === null ? null : (Math.round(rating * 10) / 10).toFixed(1)
}
