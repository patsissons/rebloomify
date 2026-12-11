import {
  CATALOG_PAGE_SIZE,
  ORIGIN_TAG_PREFIX,
  regionFromTag,
  roastFromTag,
  ROAST_TAG_PREFIX,
  TAG_SEARCH_LIMIT,
  toFtsQuery,
  type CatalogEntry,
  type CatalogFacets,
  type CatalogPage,
  type CatalogQuery,
  type TagSearch,
} from '@rebloomify/core'

export interface EntryRow {
  id: number
  source_id: string
  source_name: string
  title: string
  author: string
  official: number
  recipe_type: CatalogEntry['recipeType']
  machine: CatalogEntry['machine']
  cup_type: CatalogEntry['cupType']
  kind: string | null
  roast: number | null
  regions: string
  origins: string
  varietals: string
  processes: string
  flavors: string
  likes: number
  last_seen_at: number
  favourite_count: number
  branch_id: string | null
  iteration_count: number
  share_url: string
  source_url: string
}

export function toEntry(row: EntryRow): CatalogEntry {
  return {
    id: row.id,
    sourceId: row.source_id,
    sourceName: row.source_name,
    title: row.title,
    author: row.author,
    official: row.official === 1,
    recipeType: row.recipe_type,
    machine: row.machine,
    cupType: row.cup_type,
    kind: row.kind,
    roast: row.roast,
    regions: JSON.parse(row.regions) as string[],
    origins: JSON.parse(row.origins) as string[],
    varietals: JSON.parse(row.varietals) as string[],
    processes: JSON.parse(row.processes) as string[],
    flavors: JSON.parse(row.flavors) as string[],
    likes: row.likes,
    syncedAt: row.last_seen_at * 1000,
    favourites: row.favourite_count,
    branchId: row.branch_id,
    iterations: row.iteration_count,
    shareUrl: row.share_url,
    sourceUrl: row.source_url,
  }
}

const TAG_COLUMNS = ['origins', 'varietals', 'processes', 'flavors'] as const

const inList = (column: string) =>
  `EXISTS (SELECT 1 FROM json_each(e.${column}) WHERE value = ? COLLATE NOCASE)`

/** True when the entry carries a plain tag in any of its tag lists. */
const HAS_PLAIN_TAG = `(${TAG_COLUMNS.map(inList).join(' OR ')})`

/**
 * SQL condition and parameters for "the entry has this tag".
 * - `roast:medium` matches the roast level.
 * - `origin:Ethiopia/Guji` matches a normalised growing region.
 * - anything else matches origins, varietals, processes or flavours as
 *   written.
 */
export function tagCondition(tag: string): {
  sql: string
  params: (string | number)[]
} {
  const lower = tag.toLowerCase()
  if (lower.startsWith(ROAST_TAG_PREFIX)) {
    // An unknown roast name matches nothing rather than everything.
    return { sql: 'e.roast = ?', params: [roastFromTag(tag) ?? -1] }
  }
  if (lower.startsWith(ORIGIN_TAG_PREFIX)) {
    return { sql: inList('regions'), params: [regionFromTag(tag) ?? ''] }
  }
  return { sql: HAS_PLAIN_TAG, params: TAG_COLUMNS.map(() => tag) }
}

/**
 * ReBloomify's own numbers for an entry, as select columns: favourites, the
 * upstream branch (if the recipe has been ingested), and how many
 * iterations exist on that branch and the branches remixed from it.
 */
const FAVOURITE_COUNT = `(SELECT count(*) FROM favourites fc
  WHERE fc.catalog_entry_id = e.id) AS favourite_count,
  (SELECT ub.id FROM branches ub
   WHERE ub.catalog_entry_id = e.id AND ub.owner_id IS NULL LIMIT 1) AS branch_id,
  (SELECT count(*) FROM iterations it JOIN branches ib ON ib.id = it.branch_id
   WHERE ib.catalog_entry_id = e.id
      OR ib.forked_from_iteration_id IN (
        SELECT oi.id FROM iterations oi
        JOIN branches ob ON ob.id = oi.branch_id
        WHERE ob.catalog_entry_id = e.id)) AS iteration_count`

export async function searchCatalog(
  db: D1Database,
  query: CatalogQuery,
): Promise<CatalogPage> {
  const where: string[] = []
  const params: (string | number)[] = []
  const fts = query.q ? toFtsQuery(query.q) : null

  let from = 'catalog_entries e JOIN sources s ON s.id = e.source_id'
  if (fts) {
    from += ' JOIN catalog_fts f ON f.rowid = e.id'
    where.push('catalog_fts MATCH ?')
    params.push(fts)
  }
  if (query.machine) {
    where.push('e.machine = ?')
    params.push(query.machine)
  }
  if (query.cupType) {
    where.push('e.cup_type = ?')
    params.push(query.cupType)
  }
  if (query.type) {
    where.push('e.recipe_type = ?')
    params.push(query.type)
  }
  if (query.author) {
    where.push('e.official = ?')
    params.push(query.author === 'official' ? 1 : 0)
  }
  for (const tag of query.tags) {
    const condition = tagCondition(tag)
    where.push(condition.sql)
    params.push(...condition.params)
  }
  for (const tag of query.notTags) {
    const condition = tagCondition(tag)
    // IS NOT TRUE so that entries with no roast are kept when excluding one.
    where.push(`(${condition.sql}) IS NOT TRUE`)
    params.push(...condition.params)
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''

  const sort = query.sort ?? (fts ? 'relevance' : 'popular')
  const orderSql =
    sort === 'relevance' && fts
      ? 'ORDER BY f.rank, e.likes DESC'
      : sort === 'title'
        ? 'ORDER BY e.title COLLATE NOCASE, e.id'
        : 'ORDER BY e.likes DESC, e.id'

  const offset = (query.page - 1) * CATALOG_PAGE_SIZE
  const [rows, count] = await db.batch<EntryRow | { total: number }>([
    db
      .prepare(
        `SELECT e.*, s.name AS source_name, ${FAVOURITE_COUNT}
         FROM ${from} ${whereSql}
         ${orderSql} LIMIT ? OFFSET ?`,
      )
      .bind(...params, CATALOG_PAGE_SIZE, offset),
    db
      .prepare(`SELECT count(*) AS total FROM ${from} ${whereSql}`)
      .bind(...params),
  ])

  return {
    items: ((rows?.results ?? []) as EntryRow[]).map(toEntry),
    total: (count?.results[0] as { total: number } | undefined)?.total ?? 0,
    page: query.page,
    pageSize: CATALOG_PAGE_SIZE,
  }
}

type FacetRow = { value: string | number; count: number }

export async function catalogFacets(db: D1Database): Promise<CatalogFacets> {
  const group = (column: string) =>
    db.prepare(
      `SELECT ${column} AS value, count(*) AS count FROM catalog_entries
       WHERE ${column} IS NOT NULL GROUP BY ${column} ORDER BY count DESC`,
    )
  const [total, authors, machines, cupTypes] = await db.batch<
    FacetRow | { total: number }
  >([
    db.prepare('SELECT count(*) AS total FROM catalog_entries'),
    db.prepare(
      `SELECT CASE official WHEN 1 THEN 'official' ELSE 'community' END AS value,
         count(*) AS count
       FROM catalog_entries GROUP BY official ORDER BY official DESC`,
    ),
    group('machine'),
    group('cup_type'),
  ])
  const facet = (result: D1Result<FacetRow | { total: number }> | undefined) =>
    ((result?.results ?? []) as FacetRow[]).map((row) => ({
      value: String(row.value),
      count: row.count,
    }))

  return {
    total: (total?.results[0] as { total: number } | undefined)?.total ?? 0,
    authors: facet(authors),
    machines: facet(machines),
    cupTypes: facet(cupTypes),
  }
}

/**
 * Rebuild the tag index from the catalogue: plain tags, plus `roast:` and
 * `origin:` tags. Run after anything changes catalogue entries (the sync,
 * or seeding).
 */
export async function rebuildCatalogTags(db: D1Database): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM catalog_tags'),
    db.prepare(
      `INSERT INTO catalog_tags (tag, count)
       SELECT value, count(*) FROM (
         ${TAG_COLUMNS.map(
           (column) =>
             `SELECT j.value AS value FROM catalog_entries e, json_each(e.${column}) j`,
         ).join(' UNION ALL ')}
       )
       GROUP BY value COLLATE NOCASE`,
    ),
    db.prepare(
      `INSERT OR REPLACE INTO catalog_tags (tag, count)
       SELECT '${ORIGIN_TAG_PREFIX}' || j.value, count(*)
       FROM catalog_entries e, json_each(e.regions) j
       GROUP BY j.value`,
    ),
    db.prepare(
      `INSERT OR REPLACE INTO catalog_tags (tag, count)
       SELECT '${ROAST_TAG_PREFIX}' || CASE roast
           WHEN 1 THEN 'light' WHEN 2 THEN 'medium-light' WHEN 3 THEN 'medium'
           WHEN 4 THEN 'medium-dark' ELSE 'dark' END,
         count(*)
       FROM catalog_entries WHERE roast BETWEEN 1 AND 5 GROUP BY roast`,
    ),
  ])
}

/** Escape LIKE wildcards so user text only ever matches literally. */
export function likeLiteral(text: string): string {
  return text.replace(/[!%_]/g, (char) => `!${char}`)
}

/** Tags containing the text: prefix matches first, then most used. */
export async function searchTags(
  db: D1Database,
  text: string,
): Promise<TagSearch> {
  const term = text.trim().toLowerCase()
  if (!term) return { tags: [] }
  const literal = likeLiteral(term)
  const { results } = await db
    .prepare(
      `SELECT tag AS value, count FROM catalog_tags
       WHERE lower(tag) LIKE ?1 ESCAPE '!'
       ORDER BY lower(tag) LIKE ?2 ESCAPE '!' DESC, count DESC, tag
       LIMIT ?3`,
    )
    .bind(`%${literal}%`, `${literal}%`, TAG_SEARCH_LIMIT)
    .all<{ value: string; count: number }>()
  return { tags: results }
}

/** A user's favourite catalogue entries, most recently added first. */
export async function listFavouriteEntries(
  db: D1Database,
  userId: string,
): Promise<CatalogEntry[]> {
  const { results } = await db
    .prepare(
      `SELECT e.*, s.name AS source_name, ${FAVOURITE_COUNT}
       FROM favourites f
       JOIN catalog_entries e ON e.id = f.catalog_entry_id
       JOIN sources s ON s.id = e.source_id
       WHERE f.user_id = ?1 ORDER BY f.created_at DESC LIMIT 200`,
    )
    .bind(userId)
    .all<EntryRow>()
  return results.map(toEntry)
}
