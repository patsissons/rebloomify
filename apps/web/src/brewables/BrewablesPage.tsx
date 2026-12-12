import { useState } from 'react'
import { Link } from 'react-router'
import { BranchList } from '@/branches/BranchList'
import { Input } from '@/components/ui/input'
import { searchBrewables, searchRecipes } from '@/lib/api'
import { useDebounced } from '@/lib/useDebounced'
import { useLoad } from '@/lib/useLoad'
import { BrewableSummary } from './BrewableSearch'

/**
 * ReBlooms: the coffees (and teas) people have saved, brewed or remixed a
 * recipe for here, and those recipes. One search box looks through both.
 * It is not a list of every coffee in the catalogue.
 */
export function BrewablesPage() {
  const [text, setText] = useState('')
  const settled = useDebounced(text.trim())
  const brewables = useLoad(`brewables:${settled}`, (signal) =>
    searchBrewables(settled, signal),
  )
  const recipes = useLoad(`recipes:${settled}`, (signal) =>
    searchRecipes(settled, signal),
  )
  return (
    <section aria-label="ReBlooms" className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h2 className="text-2xl font-semibold tracking-tight">ReBlooms</h2>
        <p className="text-muted-foreground text-sm">
          The coffees and teas people have saved, brewed or remixed a recipe
          for, and the recipes themselves.
        </p>
      </header>
      <Input
        type="search"
        aria-label="Search ReBlooms"
        placeholder="Coffee, roaster, recipe or person"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {/* Next to each other where there is room, so neither list hides
          the other. */}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section aria-label="Coffees and teas" className="flex flex-col gap-2">
          <h3 className="text-lg font-semibold">Coffees and teas</h3>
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
        <section aria-label="Recipes" className="flex flex-col gap-2">
          <h3 className="text-lg font-semibold">Recipes</h3>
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
      </div>
    </section>
  )
}
