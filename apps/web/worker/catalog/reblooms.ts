import {
  brewableLabel,
  growingRegions,
  REBLOOM_SOURCE_ID,
  type Recipe,
} from '@rebloomify/core'
import type { CatalogEntryInput } from './hub'
import { rebuildCatalogTags } from './search'
import { upsertCatalogEntries } from './sync'

/**
 * Coffees and teas made on ReBloomify are listed in the catalogue next to
 * xBloom's recipes, as entries of a source of their own ("ReBloom"), so
 * the home page's search, tags and filters cover them too.
 *
 * A brewable has such an entry unless its first recipe came from an xBloom
 * recipe that the catalogue already lists: then that listing stands for
 * it. The entry's `external_id` is the brewable's id.
 */

const SITE = 'https://rebloomify.com'

/** A detail typed as "a, b · c" as the separate tags it names. */
const tags = (text: string | null): string[] => [
  ...new Set(
    (text ?? '')
      .split(/[,，、·•/]/)
      .map((part) => part.trim())
      .filter(Boolean),
  ),
]

interface BrewableRow {
  id: string
  name: string
  roaster: string | null
  origin: string | null
  process: string | null
  varietal: string | null
  roast: number | null
  flavor: string | null
  kind: 'coffee' | 'tea'
  owner_name: string | null
  root_author: string | null
  root_recipe: string | null
  root_entry: number | null
}

const BREWABLE = `
  SELECT c.id, c.name, c.roaster, c.origin, c.process, c.varietal, c.roast,
    c.flavor, c.kind, u.name AS owner_name, i.author_name AS root_author,
    i.recipe AS root_recipe, i.catalog_entry_id AS root_entry
  FROM brewables c
  LEFT JOIN users u ON u.id = c.created_by
  LEFT JOIN iterations i ON i.brewable_id = c.id AND i.parent_id IS NULL`

/** The catalogue entry for a brewable, or null when it should have none. */
function entryFor(row: BrewableRow): CatalogEntryInput | null {
  // No recipe yet, or xBloom's own listing already stands for it.
  if (!row.root_recipe || row.root_entry !== null) return null
  const recipe = JSON.parse(row.root_recipe) as Recipe
  const page = `${SITE}/reblooms/${row.id}`
  return {
    sourceId: REBLOOM_SOURCE_ID,
    externalId: row.id,
    recipeId: null,
    title: brewableLabel(row),
    author: row.owner_name ?? row.root_author ?? 'Unknown',
    official: false,
    recipeType: row.kind,
    machine: recipe.machine,
    cupType: recipe.cupType,
    kind: null,
    roast: row.roast,
    regions: growingRegions([row.origin ?? '']),
    origins: tags(row.origin),
    varietals: tags(row.varietal),
    processes: tags(row.process),
    flavors: tags(row.flavor),
    likes: 0,
    // There is no xBloom link: both point at its page here.
    shareUrl: page,
    sourceUrl: page,
  }
}

const removeEntries = (db: D1Database, where: string, value: string) => {
  const ids = `SELECT id FROM catalog_entries
     WHERE source_id = '${REBLOOM_SOURCE_ID}' AND ${where}`
  return [
    db
      .prepare(`DELETE FROM favourites WHERE catalog_entry_id IN (${ids})`)
      .bind(value),
    db.prepare(`DELETE FROM catalog_fts WHERE rowid IN (${ids})`).bind(value),
    db
      .prepare(
        `DELETE FROM catalog_entries
         WHERE source_id = '${REBLOOM_SOURCE_ID}' AND ${where}`,
      )
      .bind(value),
  ]
}

/**
 * Bring the catalogue's entry for one brewable up to date: add it, change
 * it, or remove it when the brewable is gone (deleted, or merged away).
 * Called after anything that creates, changes or removes a brewable.
 */
export async function syncBrewableEntry(
  db: D1Database,
  brewableId: string,
): Promise<void> {
  const row = await db
    .prepare(`${BREWABLE} WHERE c.id = ?1`)
    .bind(brewableId)
    .first<BrewableRow>()
  const entry = row ? entryFor(row) : null
  if (entry) {
    await upsertCatalogEntries(db, REBLOOM_SOURCE_ID, [entry])
  } else {
    await db.batch(removeEntries(db, 'external_id = ?1', brewableId))
  }
  await rebuildCatalogTags(db)
}

/**
 * Bring every brewable's entry up to date, and drop entries whose
 * brewable is gone. Safe to repeat; run after deploying this for the
 * first time and by the daily sync as a safety net.
 */
export async function syncAllBrewableEntries(
  db: D1Database,
): Promise<{ listed: number }> {
  const { results } = await db.prepare(BREWABLE).all<BrewableRow>()
  const entries = results.flatMap((row) => entryFor(row) ?? [])
  for (let start = 0; start < entries.length; start += 200) {
    await upsertCatalogEntries(
      db,
      REBLOOM_SOURCE_ID,
      entries.slice(start, start + 200),
    )
  }
  // Anything listed that no longer should be.
  const keep = JSON.stringify(entries.map((entry) => entry.externalId))
  await db.batch(
    removeEntries(
      db,
      'external_id NOT IN (SELECT value FROM json_each(?1))',
      keep,
    ),
  )
  await rebuildCatalogTags(db)
  return { listed: entries.length }
}
