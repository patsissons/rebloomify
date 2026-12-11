import { z } from 'zod'
import {
  catalogFacetsSchema,
  catalogPageSchema,
  tagSearchSchema,
  type CatalogFacets,
  type CatalogPage,
  type TagSearch,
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

/** Tags matching the typed text, best first. */
export async function searchCatalogTags(
  text: string,
  signal?: AbortSignal,
): Promise<TagSearch['tags']> {
  const path = `/api/catalog/tags?q=${encodeURIComponent(text)}`
  return tagSearchSchema.parse(await getJson(path, signal)).tags
}

const sessionUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  picture: z.string().nullable(),
  provider: z.string(),
})
export type SessionUser = z.infer<typeof sessionUserSchema>

/** The signed-in user, or null. */
export async function fetchSession(
  signal?: AbortSignal,
): Promise<SessionUser | null> {
  const body = await getJson('/api/auth/me', signal)
  return z.object({ user: sessionUserSchema.nullable() }).parse(body).user
}

/** End the session; resolves to the URL the browser should visit next. */
export async function signOut(): Promise<string> {
  const response = await fetch('/api/auth/logout', { method: 'POST' })
  if (!response.ok) throw new Error(`Sign-out responded ${response.status}`)
  return z.object({ logoutUrl: z.string() }).parse(await response.json())
    .logoutUrl
}
