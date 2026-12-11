import { useId, useState } from 'react'
import { Minus, Plus, X } from 'lucide-react'
import { parseTagList, type CatalogFacets } from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { TagMode } from './tagFilters'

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
        title={`Switch to ${other}`}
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

/**
 * Tag filters: recipes must carry every included tag and none of the
 * excluded ones. Tags can be typed here or picked by clicking one on a card.
 */
export function TagFilterBar({
  tags,
  notTags,
  suggestions,
  onSet,
  onRemove,
}: {
  tags: string | undefined
  notTags: string | undefined
  suggestions: CatalogFacets['tags'] | undefined
  onSet: (tag: string, mode: TagMode) => void
  onRemove: (tag: string) => void
}) {
  const [text, setText] = useState('')
  const listId = useId()
  const included = parseTagList(tags)
  const excluded = parseTagList(notTags)

  const add = (mode: TagMode) => {
    if (!text.trim()) return
    onSet(text, mode)
    setText('')
  }

  return (
    <div className="flex flex-col gap-2">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          add('include')
        }}
      >
        <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm sm:max-w-xs">
          <span className="text-muted-foreground">Tag</span>
          <Input
            list={listId}
            value={text}
            placeholder="Origin, varietal, process or flavour"
            onChange={(event) => setText(event.target.value)}
          />
          <datalist id={listId}>
            {(suggestions ?? []).map((item) => (
              <option key={item.value} value={item.value} />
            ))}
          </datalist>
        </label>
        <Button type="submit" variant="outline" size="sm" className="h-9">
          <Plus aria-hidden="true" /> Include
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9"
          onClick={() => add('exclude')}
        >
          <Minus aria-hidden="true" /> Exclude
        </Button>
      </form>
      {included.length + excluded.length > 0 && (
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
