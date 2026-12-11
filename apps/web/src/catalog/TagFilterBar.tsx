import { useEffect, useState } from 'react'
import { Minus, Plus, X } from 'lucide-react'
import { parseTagList, type TagSearch } from '@rebloomify/core'
import { Input } from '@/components/ui/input'
import { searchCatalogTags } from '@/lib/api'
import type { TagMode } from './tagFilters'

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** A tag in the filter list. Click it to flip between include and exclude. */
function ActiveTag({
  tag,
  mode,
  onSet,
  onRemove,
}: {
  tag: string
  mode: TagMode
  onSet: (tag: string, mode: TagMode) => void
  onRemove: (tag: string) => void
}) {
  const other: TagMode = mode === 'include' ? 'exclude' : 'include'
  return (
    <li
      data-testid={`tag-${mode}`}
      className={
        'flex items-center overflow-hidden rounded-full border text-sm ' +
        (mode === 'exclude'
          ? 'border-destructive/50 text-destructive'
          : 'border-primary/40')
      }
    >
      <button
        type="button"
        title={`Click to ${other} instead`}
        aria-label={`${mode === 'include' ? 'Including' : 'Excluding'} ${tag}. Switch to ${other}.`}
        className="hover:bg-accent flex items-center gap-1 py-1 pr-1.5 pl-2.5"
        onClick={() => onSet(tag, other)}
      >
        {mode === 'include' ? (
          <Plus aria-hidden="true" className="size-3.5" />
        ) : (
          <Minus aria-hidden="true" className="size-3.5" />
        )}
        <span className={mode === 'exclude' ? 'line-through' : undefined}>
          {tag}
        </span>
      </button>
      <button
        type="button"
        aria-label={`Remove ${tag} filter`}
        className="hover:bg-accent py-1 pr-2 pl-1"
        onClick={() => onRemove(tag)}
      >
        <X aria-hidden="true" className="size-3.5" />
      </button>
    </li>
  )
}

/** Debounced live search over every tag in the catalogue. */
function useTagSearch(text: string) {
  const term = text.trim()
  const [found, setFound] = useState<{ term: string; tags: TagSearch['tags'] }>(
    { term: '', tags: [] },
  )

  useEffect(() => {
    if (!term) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      searchCatalogTags(term, controller.signal)
        .then((tags) => setFound({ term, tags }))
        .catch(() => {
          if (!controller.signal.aborted) setFound({ term, tags: [] })
        })
    }, 250)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [term])

  // Results for an older term are not shown while the next search runs.
  const current = term !== '' && found.term === term
  return { tags: current ? found.tags : [], searched: current }
}

/**
 * Tag filters. Type to search all tags and click a match to add it; click a
 * tag on a recipe card to add it too. Tags start as "include"; clicking one
 * in the list flips it to "exclude" (and back). Recipes must carry every
 * included tag and none of the excluded ones.
 */
export function TagFilterBar({
  tags,
  notTags,
  onSet,
  onRemove,
}: {
  tags: string | undefined
  notTags: string | undefined
  onSet: (tag: string, mode: TagMode) => void
  onRemove: (tag: string) => void
}) {
  const [text, setText] = useState('')
  const included = parseTagList(tags)
  const excluded = parseTagList(notTags)
  const active = [...included, ...excluded]
  const { tags: matches, searched } = useTagSearch(text)
  const available = matches.filter(
    (match) => !active.some((tag) => same(tag, match.value)),
  )

  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-sm sm:max-w-sm">
        <span className="text-muted-foreground">Tags</span>
        <Input
          type="search"
          value={text}
          placeholder="Find an origin, varietal, process or flavour"
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      {searched &&
        (available.length > 0 ? (
          <ul aria-label="Matching tags" className="flex flex-wrap gap-1.5">
            {available.map((match) => (
              <li key={match.value}>
                <button
                  type="button"
                  aria-label={`Add ${match.value} filter`}
                  className="hover:bg-accent rounded-md border px-2 py-0.5 text-sm"
                  onClick={() => onSet(match.value, 'include')}
                >
                  {match.value}{' '}
                  <span className="text-muted-foreground text-xs">
                    {match.count}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-sm">
            {matches.length > 0
              ? 'Every matching tag is already in your filters.'
              : 'No tags match.'}
          </p>
        ))}
      {active.length > 0 && (
        <ul aria-label="Tag filters" className="flex flex-wrap gap-2">
          {included.map((tag) => (
            <ActiveTag
              key={tag}
              tag={tag}
              mode="include"
              onSet={onSet}
              onRemove={onRemove}
            />
          ))}
          {excluded.map((tag) => (
            <ActiveTag
              key={tag}
              tag={tag}
              mode="exclude"
              onSet={onSet}
              onRemove={onRemove}
            />
          ))}
        </ul>
      )}
    </div>
  )
}
