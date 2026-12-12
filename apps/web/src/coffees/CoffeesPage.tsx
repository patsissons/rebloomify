import { Link } from 'react-router'
import { CoffeeSearch, CoffeeSummary } from './CoffeeSearch'

/**
 * ReBlooms: the coffees (and teas) people have saved, brewed or remixed a
 * recipe for here. It is not a list of every coffee in the catalogue.
 */
export function CoffeesPage() {
  return (
    <section aria-label="ReBlooms" className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h2 className="text-2xl font-semibold tracking-tight">ReBlooms</h2>
        <p className="text-muted-foreground text-sm">
          The coffees and teas people have saved, brewed or remixed a recipe
          for. Open one to see every recipe made for it.
        </p>
      </header>
      <CoffeeSearch
        label="Search coffees"
        renderResult={(coffee) => (
          <Link
            to={`/reblooms/${coffee.id}`}
            data-testid="coffee"
            className="hover:bg-accent block rounded-lg border p-3"
          >
            <CoffeeSummary coffee={coffee} />
          </Link>
        )}
      />
    </section>
  )
}
