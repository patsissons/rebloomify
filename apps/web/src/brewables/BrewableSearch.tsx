import { useState } from 'react'
import { brewableLabel, type Brewable } from '@rebloomify/core'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { searchBrewables } from '@/lib/api'
import { useDebounced } from '@/lib/useDebounced'
import { useLoad } from '@/lib/useLoad'

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? '' : 's'}`

/** One line of what is known about a coffee beyond its name. */
export function brewableFacts(brewable: Brewable): string {
  return [brewable.origin, brewable.process, brewable.varietal]
    .filter(Boolean)
    .join(' · ')
}

/**
 * Search the shared coffees as you type. Each match is rendered by
 * `renderResult`, so the same search serves the browse page (links) and
 * the pickers (buttons).
 */
export function BrewableSearch({
  label,
  renderResult,
  children,
}: {
  label: string
  renderResult: (brewable: Brewable) => React.ReactNode
  /** Extra content under the results, given the text typed. */
  children?: (text: string) => React.ReactNode
}) {
  const [text, setText] = useState('')
  const settled = useDebounced(text.trim())
  const found = useLoad(`brewable:${settled}`, (signal) =>
    searchBrewables(settled, signal),
  )
  return (
    <div className="flex flex-col gap-3">
      <Input
        type="search"
        aria-label={label}
        placeholder="Coffee, roaster or growing region"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {found.status === 'error' && (
        <p role="alert">Coffees could not be loaded.</p>
      )}
      {found.status === 'ready' &&
        (found.data.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {settled ? 'No coffee matches that.' : 'No coffees yet.'}
          </p>
        ) : (
          <ul aria-label="Coffees" className="flex flex-col gap-2">
            {found.data.map((brewable) => {
              // A picker may leave some out (returning nothing for them).
              const result = renderResult(brewable)
              return result ? <li key={brewable.id}>{result}</li> : null
            })}
          </ul>
        ))}
      {children?.(text.trim())}
    </div>
  )
}

/** A coffee's name, facts and counts, for use inside a link or button. */
export function BrewableSummary({ brewable }: { brewable: Brewable }) {
  const facts = brewableFacts(brewable)
  return (
    <>
      <span className="flex flex-wrap items-center gap-2 font-medium">
        {brewableLabel(brewable)}
        {brewable.kind === 'tea' && <Badge variant="secondary">Tea</Badge>}
      </span>
      <span className="text-muted-foreground block text-sm">
        {plural(brewable.recipes, 'recipe')} · {plural(brewable.brews, 'brew')}
        {facts ? ` · ${facts}` : ''}
      </span>
    </>
  )
}
