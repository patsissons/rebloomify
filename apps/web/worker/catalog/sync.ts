import type { RecipeType } from '@rebloomify/core'
import { rebuildCatalogTags } from './search'
import {
  fetchHubPage,
  HUB_SOURCE_ID,
  mapHubItem,
  type CatalogEntryInput,
} from './hub'

/**
 * Upsert a page of catalogue entries and refresh their search rows.
 *
 * Three statements per page regardless of size (rows travel as one JSON
 * parameter), which keeps a full sync well inside D1's per-invocation query
 * limits.
 */
export async function upsertCatalogEntries(
  db: D1Database,
  sourceId: string,
  entries: CatalogEntryInput[],
): Promise<void> {
  if (entries.length === 0) return
  const payload = JSON.stringify(
    entries.map((entry) => ({
      ...entry,
      official: entry.official ? 1 : 0,
      regions: JSON.stringify(entry.regions ?? []),
      origins: JSON.stringify(entry.origins),
      varietals: JSON.stringify(entry.varietals),
      processes: JSON.stringify(entry.processes),
      flavors: JSON.stringify(entry.flavors),
    })),
  )
  const touched = `SELECT id FROM catalog_entries
     WHERE source_id = ?2
       AND external_id IN (SELECT value ->> 'externalId' FROM json_each(?1))`

  await db.batch([
    db
      .prepare(
        `INSERT INTO catalog_entries (
           source_id, external_id, recipe_id, title, author, official, recipe_type,
           machine, cup_type, kind, roast, regions, origins, varietals, processes,
           flavors, likes, share_url, source_url
         )
         SELECT ?2, value ->> 'externalId', value ->> 'recipeId',
           value ->> 'title',
           value ->> 'author', value ->> 'official', value ->> 'recipeType',
           value ->> 'machine', value ->> 'cupType', value ->> 'kind',
           value ->> 'roast', value ->> 'regions', value ->> 'origins', value ->> 'varietals',
           value ->> 'processes', value ->> 'flavors', value ->> 'likes',
           value ->> 'shareUrl', value ->> 'sourceUrl'
         FROM json_each(?1)
         WHERE true
         ON CONFLICT (source_id, external_id) DO UPDATE SET
           recipe_id = excluded.recipe_id,
           title = excluded.title, author = excluded.author,
           official = excluded.official, recipe_type = excluded.recipe_type,
           machine = excluded.machine, cup_type = excluded.cup_type,
           kind = excluded.kind, roast = excluded.roast,
           regions = excluded.regions, origins = excluded.origins, varietals = excluded.varietals,
           processes = excluded.processes, flavors = excluded.flavors,
           likes = excluded.likes, share_url = excluded.share_url,
           source_url = excluded.source_url, last_seen_at = unixepoch()`,
      )
      .bind(payload, sourceId),
    db
      .prepare(`DELETE FROM catalog_fts WHERE rowid IN (${touched})`)
      .bind(payload, sourceId),
    db
      .prepare(
        `INSERT INTO catalog_fts
           (rowid, title, author, origins, varietals, processes, flavors)
         SELECT id, title, author, origins, varietals, processes, flavors
         FROM catalog_entries WHERE id IN (${touched})`,
      )
      .bind(payload, sourceId),
  ])
}

export interface SyncResult {
  stored: number
  skipped: number
  pages: number
}

export interface SyncOptions {
  fetcher?: typeof fetch
  pageSize?: number
  /** Safety cap on pages per recipe type. */
  maxPages?: number
}

/** Sync catalogue metadata for every recipe on the xBloom Recipe Hub. */
export async function syncHubCatalog(
  db: D1Database,
  { fetcher = fetch, pageSize = 500, maxPages = 40 }: SyncOptions = {},
): Promise<SyncResult> {
  const result: SyncResult = { stored: 0, skipped: 0, pages: 0 }
  const recipeTypes: RecipeType[] = ['coffee', 'tea']

  for (const recipeType of recipeTypes) {
    for (let pageIndex = 1; pageIndex <= maxPages; pageIndex++) {
      const page = await fetchHubPage(fetcher, recipeType, pageIndex, pageSize)
      const entries: CatalogEntryInput[] = []
      for (const raw of page.items) {
        const entry = mapHubItem(raw, recipeType)
        if (entry) entries.push(entry)
        else result.skipped++
      }
      await upsertCatalogEntries(db, HUB_SOURCE_ID, entries)
      result.stored += entries.length
      result.pages++
      if (pageIndex >= page.totalPages || page.items.length === 0) break
    }
  }
  await rebuildCatalogTags(db)
  return result
}
