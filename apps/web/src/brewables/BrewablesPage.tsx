import { Link } from 'react-router'
import { BrewableSearch, BrewableSummary } from './BrewableSearch'

/**
 * ReBlooms: the coffees (and teas) people have saved, brewed or remixed a
 * recipe for here. It is not a list of every coffee in the catalogue.
 */
export function BrewablesPage() {
  return (
    <section aria-label="ReBlooms" className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h2 className="text-2xl font-semibold tracking-tight">ReBlooms</h2>
        <p className="text-muted-foreground text-sm">
          The coffees and teas people have saved, brewed or remixed a recipe
          for. Open one to see every recipe made for it.
        </p>
      </header>
      <BrewableSearch
        label="Search coffees"
        renderResult={(brewable) => (
          <Link
            to={`/reblooms/${brewable.id}`}
            data-testid="brewable"
            className="hover:bg-accent block rounded-lg border p-3"
          >
            <BrewableSummary brewable={brewable} />
          </Link>
        )}
      />
    </section>
  )
}
