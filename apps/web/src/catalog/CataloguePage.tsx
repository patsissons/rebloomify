import { useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import {
  AUTHOR_LABELS,
  CUP_TYPE_LABELS,
  MACHINE_LABELS,
  type CatalogFacets,
  type CatalogEntry,
  type CatalogPage,
} from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { fetchCatalog, fetchCatalogFacets } from '@/lib/api'
import { CompareBar, type ComparePick } from '@/branches/CompareBar'
import { RecipeCard } from './RecipeCard'
import { TagFilterBar } from './TagFilterBar'
import { removeTag, setTag, type TagMode } from './tagFilters'
import { toSearch, useCatalogParams, type FilterKey } from './useCatalogParams'

/** The outcome of the most recently completed request, tagged by its query. */
interface Results {
  search: string
  page?: CatalogPage
  failed: boolean
}

function label(labels: Record<string, string>, value: string): string {
  return labels[value] ?? value
}

function FilterSelect({
  name,
  value,
  options,
  onChange,
}: {
  name: string
  value: string | undefined
  options: { value: string; label: string }[]
  onChange: (value: string) => void
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-muted-foreground">{name}</span>
      {/* The native arrow sits flush against the border, so it is replaced
          with an inset icon. */}
      <span className="relative">
        <select
          className="border-input bg-background h-9 w-full appearance-none rounded-md border pr-8 pl-3"
          value={value ?? ''}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">Any</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="text-muted-foreground pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2"
        />
      </span>
    </label>
  )
}

export function CataloguePage() {
  const [params, update] = useCatalogParams()
  const [searchText, setSearchText] = useState(params.q ?? '')
  const [facets, setFacets] = useState<CatalogFacets | null>(null)
  const [results, setResults] = useState<Results | null>(null)
  const search = toSearch(params)
  // Recipes picked for comparing. Kept here, with what the compare page
  // needs to name them, so a pick survives searching for the second one.
  const [picks, setPicks] = useState<(ComparePick & { id: number })[]>([])
  const togglePick = (entry: CatalogEntry) =>
    setPicks((current) =>
      current.some((pick) => pick.id === entry.id)
        ? current.filter((pick) => pick.id !== entry.id)
        : [
            ...current,
            {
              id: entry.id,
              title: entry.title,
              // A recipe someone has saved is compared as saved, with its
              // history; otherwise it is read from xBloom when compared.
              spec: entry.branchId
                ? `recipe:${entry.branchId}`
                : `entry:${entry.id}`,
            },
          ].slice(0, 2),
    )

  // Debounce typing before it becomes a query.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchText.trim() !== (params.q ?? '')) update({ q: searchText })
    }, 250)
    return () => clearTimeout(timer)
  }, [searchText, params.q, update])

  useEffect(() => {
    const controller = new AbortController()
    fetchCatalogFacets(controller.signal)
      .then(setFacets)
      .catch(() => {
        // Filters are optional; the catalogue still works without counts.
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    fetchCatalog(search, controller.signal)
      .then((page) => setResults({ search, page, failed: false }))
      .catch(() => {
        if (!controller.signal.aborted) setResults({ search, failed: true })
      })
    return () => controller.abort()
  }, [search])

  // Loading is derived: the last completed request is for an older query.
  // The previous page stays on screen until the new one arrives.
  const loading = results?.search !== search
  const failed = !loading && results.failed

  const onSetTag = (tag: string, mode: TagMode) =>
    update(setTag(params, tag, mode))
  const onRemoveTag = (tag: string) => update(removeTag(params, tag))

  const set = (key: FilterKey) => (value: string) => update({ [key]: value })
  const withCount = (
    facet: CatalogFacets[keyof Omit<CatalogFacets, 'total'>] | undefined,
    labels: Record<string, string>,
  ) =>
    (facet ?? []).map((item) => ({
      value: item.value,
      label: `${label(labels, item.value)} (${item.count})`,
    }))

  const page = results?.page
  const pageCount = page ? Math.ceil(page.total / page.pageSize) : 0
  const hasFilters = search !== '' && search !== `page=${params.page}`

  return (
    <section aria-label="Recipe catalogue" className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <Input
          type="search"
          aria-label="Search recipes"
          placeholder="Search coffees, origins, flavours, authors…"
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
        />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <FilterSelect
            name="Machine"
            value={params.machine}
            options={withCount(facets?.machines, MACHINE_LABELS)}
            onChange={set('machine')}
          />
          <FilterSelect
            name="Brewer"
            value={params.cupType}
            options={withCount(facets?.cupTypes, CUP_TYPE_LABELS)}
            onChange={set('cupType')}
          />
          <FilterSelect
            name="Published by"
            value={params.author}
            options={withCount(facets?.authors, AUTHOR_LABELS)}
            onChange={set('author')}
          />
          <FilterSelect
            name="Sort"
            value={params.sort}
            options={[
              { value: 'popular', label: 'Most liked on xBloom' },
              { value: 'title', label: 'Title A–Z' },
            ]}
            onChange={set('sort')}
          />
        </div>
        <TagFilterBar
          tags={params.tags}
          notTags={params.notTags}
          onSet={onSetTag}
          onRemove={onRemoveTag}
        />
      </div>

      <div className="flex items-center justify-between gap-3">
        <p role="status" className="text-muted-foreground text-sm">
          {failed
            ? 'The catalogue could not be loaded. Try again shortly.'
            : page
              ? `${page.total.toLocaleString()} ${page.total === 1 ? 'recipe' : 'recipes'}`
              : 'Loading recipes…'}
        </p>
        {hasFilters && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearchText('')
              update({
                q: '',
                machine: '',
                cupType: '',
                author: '',
                tags: '',
                notTags: '',
                sort: '',
              })
            }}
          >
            Clear filters
          </Button>
        )}
      </div>

      {page && page.items.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {page.items.map((entry) => (
            <RecipeCard
              key={entry.id}
              entry={entry}
              onTag={(tag) => onSetTag(tag, 'include')}
              onFilter={(key, value) => update({ [key]: value })}
              compare={{
                picked: picks.some((pick) => pick.id === entry.id),
                // Two at a time: with two picked, the rest wait.
                disabled:
                  picks.length >= 2 &&
                  !picks.some((pick) => pick.id === entry.id),
                onToggle: () => togglePick(entry),
              }}
            />
          ))}
        </div>
      )}
      {!loading && page?.items.length === 0 && (
        <p>No recipes match. Try fewer filters or a different search.</p>
      )}

      {pageCount > 1 && (
        <nav
          aria-label="Pagination"
          className="flex items-center justify-center gap-4"
        >
          <Button
            variant="outline"
            size="sm"
            disabled={params.page <= 1}
            onClick={() => update({ page: params.page - 1 })}
          >
            Previous
          </Button>
          <span className="text-sm">
            Page {params.page} of {pageCount}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={params.page >= pageCount}
            onClick={() => update({ page: params.page + 1 })}
          >
            Next
          </Button>
        </nav>
      )}
      {/* Stays in view while searching for the second recipe. */}
      <CompareBar
        picks={picks}
        onCancel={() => setPicks([])}
        className="sticky bottom-3 z-10 shadow-lg"
      />
    </section>
  )
}
