import { useState } from 'react'
import { coffeeLabel, type SharedCoffee } from '@rebloomify/core'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { searchCoffees } from '@/lib/api'
import { useDebounced } from '@/lib/useDebounced'
import { useLoad } from '@/lib/useLoad'

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? '' : 's'}`

/** One line of what is known about a coffee beyond its name. */
export function coffeeFacts(coffee: SharedCoffee): string {
  return [coffee.origin, coffee.process, coffee.varietal]
    .filter(Boolean)
    .join(' · ')
}

/**
 * Search the shared coffees as you type. Each match is rendered by
 * `renderResult`, so the same search serves the browse page (links) and
 * the pickers (buttons).
 */
export function CoffeeSearch({
  label,
  renderResult,
  children,
}: {
  label: string
  renderResult: (coffee: SharedCoffee) => React.ReactNode
  /** Extra content under the results, given the text typed. */
  children?: (text: string) => React.ReactNode
}) {
  const [text, setText] = useState('')
  const settled = useDebounced(text.trim())
  const found = useLoad(`coffees:${settled}`, (signal) =>
    searchCoffees(settled, signal),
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
            {found.data.map((coffee) => (
              <li key={coffee.id}>{renderResult(coffee)}</li>
            ))}
          </ul>
        ))}
      {children?.(text.trim())}
    </div>
  )
}

/** A coffee's name, facts and counts, for use inside a link or button. */
export function CoffeeSummary({ coffee }: { coffee: SharedCoffee }) {
  const facts = coffeeFacts(coffee)
  return (
    <>
      <span className="flex flex-wrap items-center gap-2 font-medium">
        {coffeeLabel(coffee)}
        {coffee.kind === 'tea' && <Badge variant="secondary">Tea</Badge>}
      </span>
      <span className="text-muted-foreground block text-sm">
        {plural(coffee.recipes, 'recipe')} · {plural(coffee.brews, 'brew')}
        {facts ? ` · ${facts}` : ''}
      </span>
    </>
  )
}
