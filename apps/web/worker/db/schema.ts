import { sql } from 'drizzle-orm'
import {
  index,
  integer,
  primaryKey,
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
    /**
     * xBloom's recipe id (the share record's `tableId`), which community
     * recipes use to point at the official recipe they relate to.
     */
    recipeId: text('recipe_id'),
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
    /** Normalised growing regions (see growingRegions in core). */
    regions: text('regions', { mode: 'json' })
      .$type<string[]>()
      .notNull()
      .default([]),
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
    index('catalog_entries_recipe_id').on(table.recipeId),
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
  /**
   * A name the person chose for their address (`/u/<username>`), lower
   * case. Rules are in `usernameProblem` (core).
   */
  username: text('username').unique(),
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

/**
 * A brewable: one coffee or tea, with every recipe (iteration) made for it.
 * It is owned by whoever created it (`createdBy`), who alone can change its
 * details. It has exactly one root iteration: the first recipe saved for
 * it; every other iteration is based on another one of its iterations.
 *
 * `nameKey` and `roasterKey` are the normalised spellings (see `brewableKey`
 * in core) that decide whether two recipes mean the same coffee.
 */
export const brewables = sqliteTable(
  'brewables',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    nameKey: text('name_key').notNull(),
    roaster: text('roaster'),
    /** Empty when the roaster is not known. */
    roasterKey: text('roaster_key').notNull().default(''),
    roasterRegion: text('roaster_region'),
    origin: text('origin'),
    process: text('process'),
    varietal: text('varietal'),
    roast: integer('roast'),
    /** The roaster's own page for this coffee (a public https address). */
    pageUrl: text('page_url'),
    /** Tasting notes, as the source gave them. */
    flavor: text('flavor'),
    /** Object key of its photo (normally the bag) in the MEDIA bucket. */
    photoKey: text('photo_key'),
    /**
     * Created from an xBloom recipe: its details are xBloom's, so nobody
     * changes them. Its owner can still delete it.
     */
    imported: integer('imported', { mode: 'boolean' }).notNull().default(false),
    /** Teas are kept alongside coffees. */
    kind: text('kind', { enum: ['coffee', 'tea'] })
      .notNull()
      .default('coffee'),
    createdBy: text('created_by').references(() => users.id),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    uniqueIndex('brewables_key').on(table.nameKey, table.roasterKey),
    index('brewables_roaster_key').on(table.roasterKey),
  ],
)

/**
 * Other spellings of a brewable: its name and roaster before a correction,
 * and those of any brewable merged into it. A recipe that arrives under an
 * old spelling attaches to the corrected record instead of recreating the
 * one that was fixed.
 */
export const brewableAliases = sqliteTable(
  'brewable_aliases',
  {
    nameKey: text('name_key').notNull(),
    roasterKey: text('roaster_key').notNull().default(''),
    brewableId: text('brewable_id')
      .notNull()
      .references(() => brewables.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.nameKey, table.roasterKey] }),
    index('brewable_aliases_brewable').on(table.brewableId),
  ],
)

/** Where the page of a brewable that was merged away now lives. */
export const brewableRedirects = sqliteTable(
  'brewable_redirects',
  {
    fromId: text('from_id').primaryKey(),
    toId: text('to_id')
      .notNull()
      .references(() => brewables.id, { onDelete: 'cascade' }),
  },
  (table) => [index('brewable_redirects_to').on(table.toId)],
)

/**
 * Every correction to a brewable: who did it and what it was before, so a
 * mistaken or malicious change can be seen and put back.
 *
 * `before` is the details before an edit (JSON). For a merge it is
 * `{ row, branchIds }`: the whole record that was merged away and the
 * recipes that moved with it.
 */
export const brewableChanges = sqliteTable(
  'brewable_changes',
  {
    id: text('id').primaryKey(),
    brewableId: text('brewable_id')
      .notNull()
      .references(() => brewables.id, { onDelete: 'cascade' }),
    userId: text('user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    kind: text('kind', { enum: ['edit', 'merge'] }).notNull(),
    before: text('before', { mode: 'json' }).notNull(),
    /** Names of the details an edit changed (JSON array). */
    fields: text('fields', { mode: 'json' })
      .$type<string[]>()
      .notNull()
      .default([]),
    /** Set once an operator has put the change back. */
    revertedAt: integer('reverted_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('brewable_changes_brewable').on(table.brewableId, table.id),
  ],
)

/**
 * A recipe. Every recipe is an iteration: the first one saved for a
 * brewable is its root (`parentId` null), and every other is based on
 * exactly one other iteration of the same brewable (`parentId`). There is
 * no separate "branch": a branch is just where two iterations share a base.
 *
 * It is owned by its author (`authorId`), who can change or delete it until
 * someone else has brewed it or based an iteration on it. One stored from
 * an xBloom recipe (`sourceRecipeId` set) is never changed.
 */
export const iterations = sqliteTable(
  'iterations',
  {
    id: text('id').primaryKey(),
    brewableId: text('brewable_id')
      .notNull()
      .references(() => brewables.id),
    /** The iteration this one is based on; null for a brewable's root. */
    parentId: text('parent_id'),
    /** The owner. Null only for recipes stored before owners were kept. */
    authorId: text('author_id').references(() => users.id),
    /** Who wrote the recipe: for an xBloom recipe, its author there. */
    authorName: text('author_name').notNull(),
    /** What its author calls this version; may be empty. */
    name: text('name').notNull().default(''),
    /** Notes on this version. */
    message: text('message').notNull().default(''),
    recipe: text('recipe', { mode: 'json' }).notNull(),
    /** The catalogue entry it was stored from, if any. */
    catalogEntryId: integer('catalog_entry_id').references(
      () => catalogEntries.id,
    ),
    /** xBloom's recipe id when stored from xBloom; one iteration each. */
    sourceRecipeId: text('source_recipe_id').unique(),
    sourceUrl: text('source_url'),
    /**
     * Set when the author has recreated this iteration in their xBloom
     * account and linked its share link back (see publish in the store).
     */
    publishedShareUrl: text('published_share_url'),
    /** xBloom's recipe id behind that share link. */
    publishedRecipeId: text('published_recipe_id'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('iterations_brewable').on(table.brewableId, table.id),
    index('iterations_parent').on(table.parentId),
    index('iterations_author').on(table.authorId, table.updatedAt),
    index('iterations_catalog_entry').on(table.catalogEntryId),
    // Exactly one root per brewable.
    uniqueIndex('iterations_root')
      .on(table.brewableId)
      .where(sql`${table.parentId} IS NULL`),
  ],
)

/**
 * Where the pages of recipes from before iterations stood on their own
 * (`/branches/:id`) now lead.
 */
export const branchRedirects = sqliteTable('branch_redirects', {
  branchId: text('branch_id').primaryKey(),
  iterationId: text('iteration_id').notNull(),
})

export const favourites = sqliteTable(
  'favourites',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    catalogEntryId: integer('catalog_entry_id')
      .notNull()
      .references(() => catalogEntries.id),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.catalogEntryId] })],
)

/**
 * A user's session with xBloom's Recipe Hub, obtained by approving a QR
 * login in the xBloom app (no password is ever involved). The token is
 * stored encrypted and used only when the user shares a recipe on the hub.
 */
export const hubSessions = sqliteTable('hub_sessions', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  /** AES-GCM ciphertext and its nonce, both base64. */
  tokenCipher: text('token_cipher').notNull(),
  tokenNonce: text('token_nonce').notNull(),
  hubUserName: text('hub_user_name'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
})

/**
 * A user's favourite of one exact iteration (as opposed to `favourites`,
 * which bookmarks a catalogue recipe).
 */
export const iterationFavourites = sqliteTable(
  'iteration_favourites',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    iterationId: text('iteration_id')
      .notNull()
      .references(() => iterations.id),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.iterationId] }),
    index('iteration_favourites_iteration').on(table.iterationId),
  ],
)

/**
 * A user's own AI provider key (OpenRouter), obtained when they connect
 * their account. Stored encrypted and used only for requests that user
 * makes; ReBloomify does not pay for or share AI usage.
 */
export const aiKeys = sqliteTable('ai_keys', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  /** Which connector module the key belongs to (see AI_PROVIDERS). */
  provider: text('provider').notNull().default('openrouter'),
  /** AES-GCM ciphertext and its nonce, both base64. */
  keyCipher: text('key_cipher').notNull(),
  keyNonce: text('key_nonce').notNull(),
  /**
   * The models chosen for reading a bag and drafting a recipe (ids from
   * AI_MODELS); null means the default.
   */
  scanModel: text('scan_model'),
  draftModel: text('draft_model'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
})

/**
 * One time a user brewed one exact iteration, with how it went. Public,
 * like recipes are. `brewableId` repeats the iteration's brewable so a
 * coffee's brews can be counted without joining through iterations.
 */
export const brews = sqliteTable(
  'brews',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    iterationId: text('iteration_id')
      .notNull()
      .references(() => iterations.id),
    brewableId: text('brewable_id')
      .notNull()
      .references(() => brewables.id),
    /** 1 (poor) to 5 (excellent); null when not rated. */
    rating: integer('rating'),
    notes: text('notes').notNull().default(''),
    /** Object key of the brew's photo (the cup) in the MEDIA bucket. */
    photoKey: text('photo_key'),
    brewedAt: integer('brewed_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('brews_user').on(table.userId, table.id),
    index('brews_iteration').on(table.iterationId),
    index('brews_brewable').on(table.brewableId, table.id),
  ],
)

/** One person following another, to see their brews in the feed. */
export const follows = sqliteTable(
  'follows',
  {
    followerId: text('follower_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    followedId: text('followed_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.followerId, table.followedId] }),
    index('follows_followed').on(table.followedId),
  ],
)

export const brewLikes = sqliteTable(
  'brew_likes',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    brewId: text('brew_id')
      .notNull()
      .references(() => brews.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.brewId] }),
    index('brew_likes_brew').on(table.brewId),
  ],
)

export const brewComments = sqliteTable(
  'brew_comments',
  {
    id: text('id').primaryKey(),
    brewId: text('brew_id')
      .notNull()
      .references(() => brews.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('brew_comments_brew').on(table.brewId, table.id)],
)

export type CatalogEntryRow = typeof catalogEntries.$inferSelect
export type NewCatalogEntryRow = typeof catalogEntries.$inferInsert
