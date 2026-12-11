import { useCallback, useState } from 'react'

export const FILTER_KEYS = [
  'q',
  'machine',
  'cupType',
  'roast',
  'process',
  'author',
  'tags',
  'notTags',
  'sort',
] as const
export type FilterKey = (typeof FILTER_KEYS)[number]

export type CatalogParams = Partial<Record<FilterKey, string>> & {
  page: number
}

function read(search: string): CatalogParams {
  const url = new URLSearchParams(search)
  const params: CatalogParams = { page: 1 }
  for (const key of FILTER_KEYS) {
    const value = url.get(key)
    if (value) params[key] = value
  }
  const page = Number(url.get('page'))
  if (Number.isInteger(page) && page > 1) params.page = page
  return params
}

/** Serialise to a query string (no leading `?`), omitting defaults. */
export function toSearch(params: CatalogParams): string {
  const url = new URLSearchParams()
  for (const key of FILTER_KEYS) {
    const value = params[key]?.trim()
    if (value) url.set(key, value)
  }
  if (params.page > 1) url.set('page', String(params.page))
  return url.toString()
}

/** Catalogue filters kept in the page URL so searches can be shared. */
export function useCatalogParams() {
  const [params, setParams] = useState(() => read(window.location.search))

  const update = useCallback((changes: Partial<CatalogParams>) => {
    setParams((current) => {
      // Changing any filter returns to the first page.
      const next = { ...current, page: 1, ...changes }
      const search = toSearch(next)
      window.history.replaceState(
        null,
        '',
        search ? `?${search}` : window.location.pathname,
      )
      return next
    })
  }, [])

  return [params, update] as const
}
