import {
  CATALOG_PAGE_SIZE,
  ORIGIN_TAG_PREFIX,
  REBLOOM_SOURCE_ID,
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
  external_id: string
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
  author_id?: string | null
  iteration_id: string | null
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
    authorId: row.author_id ?? null,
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
    iterationId: row.iteration_id,
    brewableId: row.source_id === REBLOOM_SOURCE_ID ? row.external_id : null,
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
 * ReBloomify's own numbers for an entry, as select columns: favourites (of
 * the recipe it is stored as, since favourites are of recipes), the
 * iteration it is stored as (if it has been), and how many recipes come
 * from it: that iteration and everything based on it, directly or not.
 */
const FAVOURITE_COUNT = `(SELECT count(*) FROM iteration_favourites fc
  WHERE fc.iteration_id = CASE WHEN e.source_id = '${REBLOOM_SOURCE_ID}'
    THEN (SELECT ri.id FROM iterations ri
          WHERE ri.brewable_id = e.external_id AND ri.parent_id IS NULL)
    ELSE (SELECT si.id FROM iterations si
          WHERE si.catalog_entry_id = e.id ORDER BY si.id LIMIT 1)
  END) AS favourite_count,
  -- Who to link the author's name to: the owner of a coffee made here.
  CASE WHEN e.source_id = '${REBLOOM_SOURCE_ID}'
    THEN (SELECT ob.created_by FROM brewables ob WHERE ob.id = e.external_id)
  END AS author_id,
  CASE WHEN e.source_id = '${REBLOOM_SOURCE_ID}'
    THEN (SELECT ri.id FROM iterations ri
          WHERE ri.brewable_id = e.external_id AND ri.parent_id IS NULL)
    ELSE (SELECT si.id FROM iterations si
          WHERE si.catalog_entry_id = e.id ORDER BY si.id LIMIT 1)
  END AS iteration_id,
  CASE WHEN e.source_id = '${REBLOOM_SOURCE_ID}'
    THEN (SELECT count(*) FROM iterations ri
          WHERE ri.brewable_id = e.external_id)
    -- An xBloom recipe nobody has stored yet is still one recipe.
    ELSE max(1, (WITH RECURSIVE tree(id) AS (
       SELECT id FROM iterations WHERE catalog_entry_id = e.id
       UNION
       SELECT i.id FROM iterations i JOIN tree t ON i.parent_id = t.id
     ) SELECT count(*) FROM tree))
  END AS iteration_count`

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
  if (query.author === 'rebloom') {
    where.push(`e.source_id = '${REBLOOM_SOURCE_ID}'`)
  } else if (query.author) {
    where.push(`e.official = ? AND e.source_id <> '${REBLOOM_SOURCE_ID}'`)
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
      `SELECT CASE WHEN source_id = '${REBLOOM_SOURCE_ID}' THEN 'rebloom'
           WHEN official = 1 THEN 'official' ELSE 'community' END AS value,
         count(*) AS count
       FROM catalog_entries GROUP BY value
       ORDER BY CASE value WHEN 'official' THEN 0 WHEN 'community' THEN 1
         ELSE 2 END`,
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
