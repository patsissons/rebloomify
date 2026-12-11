import { sql } from 'drizzle-orm'
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'

/** Where catalogue entries come from (e.g. the xBloom Recipe Hub). */
export const sources = sqliteTable('sources', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  url: text('url').notNull(),
})

/**
 * Link-out catalogue metadata. Deliberately holds NO brew parameters (dose,
 * grind, pours…): those are only fetched and stored when a user favourites,
 * brews or remixes a recipe.
 */
export const catalogEntries = sqliteTable(
  'catalog_entries',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sourceId: text('source_id')
      .notNull()
      .references(() => sources.id),
    /** The source's own id for the recipe. */
    externalId: text('external_id').notNull(),
    title: text('title').notNull(),
    author: text('author').notNull(),
    official: integer('official', { mode: 'boolean' }).notNull(),
    recipeType: text('recipe_type', { enum: ['coffee', 'tea'] }).notNull(),
    machine: text('machine', { enum: ['studio', 'original'] }),
    cupType: text('cup_type', { enum: ['xpod', 'omni', 'other', 'tea'] }),
    /** Source's coffee kind label, e.g. "Single Origin". */
    kind: text('kind'),
    /** 1 (light) to 5 (dark). */
    roast: integer('roast'),
    origins: text('origins', { mode: 'json' }).$type<string[]>().notNull(),
    varietals: text('varietals', { mode: 'json' }).$type<string[]>().notNull(),
    processes: text('processes', { mode: 'json' }).$type<string[]>().notNull(),
    flavors: text('flavors', { mode: 'json' }).$type<string[]>().notNull(),
    likes: integer('likes').notNull().default(0),
    /** Opens the recipe on the source (xBloom share link). */
    shareUrl: text('share_url').notNull(),
    /** The recipe's page on the source site. */
    sourceUrl: text('source_url').notNull(),
    firstSeenAt: integer('first_seen_at', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
    lastSeenAt: integer('last_seen_at', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    uniqueIndex('catalog_entries_source_external').on(
      table.sourceId,
      table.externalId,
    ),
    index('catalog_entries_machine').on(table.machine),
    index('catalog_entries_cup_type').on(table.cupType),
    index('catalog_entries_roast').on(table.roast),
    index('catalog_entries_likes').on(table.likes),
  ],
)

/**
 * Every distinct tag (origin, varietal, process, flavour) with how many
 * catalogue entries carry it. Derived data, rebuilt after each sync so tag
 * search does not have to scan the whole catalogue.
 */
export const catalogTags = sqliteTable(
  'catalog_tags',
  {
    tag: text('tag').primaryKey(),
    count: integer('count').notNull(),
  },
  (table) => [index('catalog_tags_count').on(table.count)],
)

/** A signed-in person. `sub` is the identity broker's subject claim. */
export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  /** `github:<id>` or `google:<sub>`; the two are different users. */
  sub: text('sub').notNull().unique(),
  provider: text('provider').notNull(),
  email: text('email'),
  emailVerified: integer('email_verified', { mode: 'boolean' })
    .notNull()
    .default(false),
  name: text('name').notNull(),
  picture: text('picture'),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
  lastSignInAt: integer('last_sign_in_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
})

/** Browser sessions. `id` is the SHA-256 of the cookie token, never the token. */
export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    index('sessions_user').on(table.userId),
    index('sessions_expires').on(table.expiresAt),
  ],
)

export type CatalogEntryRow = typeof catalogEntries.$inferSelect
export type NewCatalogEntryRow = typeof catalogEntries.$inferInsert
