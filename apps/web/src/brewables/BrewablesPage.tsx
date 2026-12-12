import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { BranchList } from '@/branches/BranchList'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { searchBrewables, searchRecipes } from '@/lib/api'
import { useDebounced } from '@/lib/useDebounced'
import { useLoad } from '@/lib/useLoad'
import { BrewableSummary } from './BrewableSearch'

/**
 * ReBlooms: the coffees (and teas) people have saved, brewed or remixed a
 * recipe for here. A switch lists those recipes instead; one list shows at
 * a time and the search box searches whichever it is. It is not a list of
 * every coffee in the catalogue.
 */
export function BrewablesPage() {
  const [text, setText] = useState('')
  const settled = useDebounced(text.trim())
  // `?show=recipes` opens on the recipes; the choice stays in the address.
  const [params, setParams] = useSearchParams()
  const view = params.get('show') === 'recipes' ? 'recipes' : 'reblooms'
  const setView = (next: 'reblooms' | 'recipes') =>
    setParams(next === 'recipes' ? { show: 'recipes' } : {}, { replace: true })
  // Only the list on screen is loaded.
  const brewables = useLoad(`brewables:${view}:${settled}`, (signal) =>
    view === 'reblooms'
      ? searchBrewables(settled, signal)
      : Promise.resolve([]),
  )
  const recipes = useLoad(`recipes:${view}:${settled}`, (signal) =>
    view === 'recipes' ? searchRecipes(settled, signal) : Promise.resolve([]),
  )
  return (
    <section aria-label="ReBlooms" className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h2 className="text-2xl font-semibold tracking-tight">ReBlooms</h2>
        <p className="text-muted-foreground text-sm">
          The coffees and teas people have saved, brewed or remixed a recipe
          for. Switch to Recipes to search the recipes themselves.
        </p>
      </header>
      <Input
        type="search"
        aria-label="Search ReBlooms"
        placeholder={
          view === 'reblooms'
            ? 'Coffee, tea, roaster or growing region'
            : 'Recipe, person, coffee or roaster'
        }
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {/* One list at a time: the coffees and teas, or the recipes. */}
      <div role="group" aria-label="What to list" className="flex gap-1">
        {(
          [
            ['reblooms', 'Coffees and teas'],
            ['recipes', 'Recipes'],
          ] as const
        ).map(([value, name]) => (
          <Button
            key={value}
            type="button"
            size="sm"
            variant={view === value ? 'secondary' : 'ghost'}
            aria-pressed={view === value}
            onClick={() => setView(value)}
          >
            {name}
          </Button>
        ))}
      </div>
      {view === 'reblooms' && (
        <section aria-label="Coffees and teas" className="flex flex-col gap-2">
          {brewables.status === 'error' && (
            <p role="alert">Coffees could not be loaded.</p>
          )}
          {brewables.status === 'ready' &&
            (brewables.data.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                {settled ? 'No coffee or tea matches that.' : 'None yet.'}
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {brewables.data.map((brewable) => (
                  <li key={brewable.id}>
                    <Link
                      to={`/reblooms/${brewable.id}`}
                      data-testid="brewable"
                      className="hover:bg-accent block rounded-lg border p-3"
                    >
                      <BrewableSummary brewable={brewable} />
                    </Link>
                  </li>
                ))}
              </ul>
            ))}
        </section>
      )}
      {view === 'recipes' && (
        <section aria-label="Recipes" className="flex flex-col gap-2">
          {recipes.status === 'error' && (
            <p role="alert">Recipes could not be loaded.</p>
          )}
          {recipes.status === 'ready' &&
            (recipes.data.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                {settled ? 'No recipe matches that.' : 'None yet.'}
              </p>
            ) : (
              <BranchList branches={recipes.data} />
            ))}
        </section>
      )}
    </section>
  )
}
