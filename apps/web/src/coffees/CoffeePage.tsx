import { Plus } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { formatRating, ROAST_LABELS } from '@rebloomify/core'
import { BranchList } from '@/branches/BranchList'
import { BrewList } from '@/brews/BrewList'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { fetchCoffee } from '@/lib/api'
import { useLoad } from '@/lib/useLoad'
import { coffeeFacts } from './CoffeeSearch'

/** One coffee: what it is, every recipe made for it, and recent brews. */
export function CoffeePage() {
  const { coffeeId = '' } = useParams()
  const loaded = useLoad(`coffee:${coffeeId}`, (signal) =>
    fetchCoffee(coffeeId, signal),
  )
  if (loaded.status === 'loading') return <p>Loading…</p>
  if (loaded.status === 'error') {
    return <p role="alert">That coffee could not be found.</p>
  }
  const { coffee, branches, brews } = loaded.data
  const facts = [
    coffeeFacts(coffee),
    coffee.roast !== null && ROAST_LABELS[coffee.roast]
      ? `${ROAST_LABELS[coffee.roast]} roast`
      : '',
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <p className="text-muted-foreground text-sm">
          <Link to="/reblooms" className="underline-offset-4 hover:underline">
            ReBlooms
          </Link>
        </p>
        <h2 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
          {coffee.name}
          {coffee.kind === 'tea' && <Badge variant="secondary">Tea</Badge>}
        </h2>
        {(coffee.roaster || coffee.roasterRegion) && (
          <p className="text-sm">
            {coffee.kind === 'tea' ? 'From' : 'Roasted by'}{' '}
            {coffee.roaster ??
              (coffee.kind === 'tea'
                ? 'an unnamed producer'
                : 'an unnamed roaster')}
            {coffee.roasterRegion ? ` · ${coffee.roasterRegion}` : ''}
          </p>
        )}
        {facts && <p className="text-muted-foreground text-sm">{facts}</p>}
        <p data-testid="coffee-stats" className="text-sm">
          {coffee.recipes} {coffee.recipes === 1 ? 'recipe' : 'recipes'} ·{' '}
          {coffee.brews} {coffee.brews === 1 ? 'brew' : 'brews'}
          {coffee.rating !== null &&
            ` · rated ${formatRating(coffee.rating)} of 5`}
        </p>
        <Button asChild size="sm" className="self-start">
          <Link to={`/new?coffee=${coffee.id}`}>
            <Plus aria-hidden="true" /> New recipe for this{' '}
            {coffee.kind === 'tea' ? 'tea' : 'coffee'}
          </Link>
        </Button>
      </header>
      <section aria-label="Recipes" className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold tracking-tight">Recipes</h3>
        <BranchList branches={branches} />
      </section>
      <section aria-label="Recent brews" className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold tracking-tight">Recent brews</h3>
        <BrewList brews={brews} empty="Nobody has logged a brew yet." />
      </section>
    </div>
  )
}
