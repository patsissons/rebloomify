import { Plus } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { formatRating, ROAST_LABELS } from '@rebloomify/core'
import { BranchList } from '@/branches/BranchList'
import { BrewList } from '@/brews/BrewList'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { fetchBrewable } from '@/lib/api'
import { useLoad } from '@/lib/useLoad'
import { brewableFacts } from './BrewableSearch'

/** One coffee: what it is, every recipe made for it, and recent brews. */
export function BrewablePage() {
  const { brewableId = '' } = useParams()
  const loaded = useLoad(`brewable:${brewableId}`, (signal) =>
    fetchBrewable(brewableId, signal),
  )
  if (loaded.status === 'loading') return <p>Loading…</p>
  if (loaded.status === 'error') {
    return <p role="alert">That coffee could not be found.</p>
  }
  const { brewable, branches, brews } = loaded.data
  const facts = [
    brewableFacts(brewable),
    brewable.roast !== null && ROAST_LABELS[brewable.roast]
      ? `${ROAST_LABELS[brewable.roast]} roast`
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
          {brewable.name}
          {brewable.kind === 'tea' && <Badge variant="secondary">Tea</Badge>}
        </h2>
        {(brewable.roaster || brewable.roasterRegion) && (
          <p className="text-sm">
            {brewable.kind === 'tea' ? 'From' : 'Roasted by'}{' '}
            {brewable.roaster ??
              (brewable.kind === 'tea'
                ? 'an unnamed producer'
                : 'an unnamed roaster')}
            {brewable.roasterRegion ? ` · ${brewable.roasterRegion}` : ''}
          </p>
        )}
        {facts && <p className="text-muted-foreground text-sm">{facts}</p>}
        <p data-testid="brewable-stats" className="text-sm">
          {brewable.recipes} {brewable.recipes === 1 ? 'recipe' : 'recipes'} ·{' '}
          {brewable.brews} {brewable.brews === 1 ? 'brew' : 'brews'}
          {brewable.rating !== null &&
            ` · rated ${formatRating(brewable.rating)} of 5`}
        </p>
        <Button asChild size="sm" className="self-start">
          <Link to={`/new?brewable=${brewable.id}`}>
            <Plus aria-hidden="true" /> New recipe for this{' '}
            {brewable.kind === 'tea' ? 'tea' : 'coffee'}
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
