import {
  catalogFacetsSchema,
  catalogPageSchema,
  type CatalogFacets,
  type CatalogPage,
} from '@rebloomify/core'

async function getJson(path: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(path, { signal })
  if (!response.ok) throw new Error(`${path} responded ${response.status}`)
  return response.json()
}

/** `search` is a query string without the leading `?`. */
export async function fetchCatalog(
  search: string,
  signal?: AbortSignal,
): Promise<CatalogPage> {
  const path = search ? `/api/catalog?${search}` : '/api/catalog'
  return catalogPageSchema.parse(await getJson(path, signal))
}

export async function fetchCatalogFacets(
  signal?: AbortSignal,
): Promise<CatalogFacets> {
  return catalogFacetsSchema.parse(await getJson('/api/catalog/facets', signal))
}
