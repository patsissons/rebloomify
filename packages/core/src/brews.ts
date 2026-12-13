import { z } from 'zod'
import {
  favouriteIterationSchema,
  iterationSchema,
  mutationBlockSchema,
} from './iterations'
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
  /** What the recipe is called: its own name, or its place in the brewable. */
  recipeLabel: z.string(),
  userId: z.string(),
  userName: z.string(),
  userPicture: z.string().nullable(),
  rating: z.number().nullable(),
  notes: z.string(),
  brewedAt: z.number(),
  /** Where the brew's photo (usually the cup) is served from, if any. */
  photoUrl: z.string().nullable().default(null),
  /** The recipe's numbers in one line: "15 g, 1:16, grind 55, …". */
  headline: z.string().default(''),
  /** The coffee or tea the recipe is for. */
  brewableId: z.string(),
  brewableLabel: z.string(),
  likes: z.number().int().default(0),
  comments: z.number().int().default(0),
  /** Whether the person looking has liked it (false when signed out). */
  liked: z.boolean().default(false),
})
export type Brew = z.infer<typeof brewSchema>

/** One page of the feed, newest first. */
export const feedPageSchema = z.object({
  brews: z.array(brewSchema),
  /** Pass as `before` to get the next page; null when there is no more. */
  nextBefore: z.string().nullable(),
})
export type FeedPage = z.infer<typeof feedPageSchema>

export const feedScopeSchema = z.enum(['everyone', 'following'])
export type FeedScope = z.infer<typeof feedScopeSchema>

/** Body of `POST /api/brews/:id/comments`. */
export const postCommentSchema = z.object({
  body: z.string().trim().min(1).max(1000),
})

export const brewCommentSchema = z.object({
  id: z.string(),
  brewId: z.string(),
  userId: z.string(),
  userName: z.string(),
  userPicture: z.string().nullable(),
  body: z.string(),
  createdAt: z.number(),
})
export type BrewComment = z.infer<typeof brewCommentSchema>

/** One brew with its conversation, oldest comment first. */
export const brewDetailSchema = z.object({
  brew: brewSchema,
  comments: z.array(brewCommentSchema),
})
export type BrewDetail = z.infer<typeof brewDetailSchema>

/** A person as shown in lists: never includes their email. */
export const personSchema = z.object({
  id: z.string(),
  name: z.string(),
  picture: z.string().nullable(),
})
export type Person = z.infer<typeof personSchema>

/** How ratings are spread: how many 1s, 2s, 3s, 4s and 5s. */
const ratingSpreadSchema = z.array(z.number().int()).length(5)

/** What a person has brewed, in numbers. */
export const userStatsSchema = z.object({
  brews: z.number().int(),
  /** Average of the ratings they gave; null when they rated nothing. */
  rating: z.number().nullable(),
  /** Different coffees and teas they have brewed. */
  brewables: z.number().int(),
  /** Different recipes they have brewed. */
  recipes: z.number().int(),
  /** The coffees and teas they brew most, most brewed first. */
  top: z.array(
    z.object({
      brewableId: z.string(),
      label: z.string(),
      brews: z.number().int(),
      rating: z.number().nullable(),
    }),
  ),
})
export type UserStats = z.infer<typeof userStatsSchema>

/** How a coffee or tea has been brewed, in numbers. */
export const brewableStatsSchema = z.object({
  /** Different people who have brewed it. */
  brewers: z.number().int(),
  ratings: ratingSpreadSchema,
})
export type BrewableStats = z.infer<typeof brewableStatsSchema>

/** A person's public page: who they are, their recipes and their brews. */
export const profileSchema = z.object({
  user: z.object({
    id: z.string(),
    /** The name they chose for their address, if any. */
    username: z.string().nullable().default(null),
    name: z.string(),
    picture: z.string().nullable(),
    joinedAt: z.number(),
  }),
  /** The person's own recipes, most recently changed first. */
  iterations: z.array(iterationSchema),
  brews: z.array(brewSchema),
  stats: userStatsSchema.default({
    brews: 0,
    rating: null,
    brewables: 0,
    recipes: 0,
    top: [],
  }),
  /** The recipes they have marked as favourites, newest first. */
  favourites: z.array(favouriteIterationSchema).default([]),
  /** People who follow this person, and people this person follows. */
  followers: z.array(personSchema).default([]),
  following: z.array(personSchema).default([]),
  followerCount: z.number().int().default(0),
  followingCount: z.number().int().default(0),
  /** Whether the person looking follows them (false when signed out). */
  followedByViewer: z.boolean().default(false),
})
export type Profile = z.infer<typeof profileSchema>

/** A coffee or tea with every recipe made for it and the latest brews of them. */
export const brewableDetailSchema = z.object({
  brewable: brewableSchema,
  /** Every recipe for it, oldest first: the root, then what was based on it. */
  iterations: z.array(iterationSchema),
  /** Why the person looking cannot change its details, or delete it. */
  editBlock: mutationBlockSchema.default('forbidden'),
  deleteBlock: mutationBlockSchema.default('forbidden'),
  brews: z.array(brewSchema),
  /** The latest corrections made to it, newest first. */
  changes: z.array(brewableChangeSchema).default([]),
  stats: brewableStatsSchema.default({ brewers: 0, ratings: [0, 0, 0, 0, 0] }),
})
export type BrewableDetail = z.infer<typeof brewableDetailSchema>

/** Average rating to one decimal place, e.g. "4.3"; null when unrated. */
export function formatRating(rating: number | null): string | null {
  return rating === null ? null : (Math.round(rating * 10) / 10).toFixed(1)
}

/**
 * A recipe's own page: the iteration, its brewable, how it came to be and
 * what was based on it.
 */
export const recipeDetailSchema = z.object({
  iteration: iterationSchema,
  brewable: brewableSchema,
  /** From the brewable's root down to this iteration, inclusive. */
  lineage: z.array(iterationSchema),
  /** Iterations based directly on this one, newest first. */
  children: z.array(iterationSchema),
  /** Why the person looking cannot change it, or delete it. */
  editBlock: mutationBlockSchema.default('forbidden'),
  deleteBlock: mutationBlockSchema.default('forbidden'),
  /** Why the person looking cannot change its coffee or tea's details. */
  brewableEditBlock: mutationBlockSchema.default('forbidden'),
})
export type RecipeDetail = z.infer<typeof recipeDetailSchema>
