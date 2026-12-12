import { Link } from 'react-router'
import { CoffeeSearch, CoffeeSummary } from './CoffeeSearch'

/** Browse and search the coffees that recipes have been made for. */
export function CoffeesPage() {
  return (
    <section aria-label="Coffees" className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h2 className="text-2xl font-semibold tracking-tight">Coffees</h2>
        <p className="text-muted-foreground text-sm">
          Every recipe on ReBloomify belongs to a coffee. Find a coffee to see
          all the recipes people have made for it.
        </p>
      </header>
      <CoffeeSearch
        label="Search coffees"
        renderResult={(coffee) => (
          <Link
            to={`/coffees/${coffee.id}`}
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
