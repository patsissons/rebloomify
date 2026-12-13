import { Link, Navigate, useParams } from 'react-router'
import { ROAST_LABELS } from '@rebloomify/core'
import { LoadProblem } from '@/branches/RemixPage'
import { Button } from '@/components/ui/button'
import { fetchEntryRecipe } from '@/lib/api'
import { useLoad } from '@/lib/useLoad'
import { RecipeView } from '@/recipes/RecipeView'

/**
 * Look at a catalogue recipe without changing or keeping it. The recipe is
 * fetched from xBloom for viewing only; nothing is stored. One that is
 * already stored here is shown on its own page instead.
 */
export function EntryViewPage() {
  const { entryId = '' } = useParams()
  const loaded = useLoad(`entry-recipe:${entryId}`, (signal) =>
    fetchEntryRecipe(Number(entryId), signal),
  )
  if (loaded.status === 'loading') return <p>Loading recipe from xBloom…</p>
  if (loaded.status === 'error' || !loaded.data.ok) {
    return (
      <LoadProblem
        action="view"
        reason={
          loaded.status === 'ready' && !loaded.data.ok
            ? loaded.data.reason
            : 'unknown'
        }
      />
    )
  }
  const { preview } = loaded.data
  if (preview.existing) {
    return (
      <Navigate
        replace
        to={`/branches/${preview.existing.branchId}?iteration=${preview.existing.iterationId}`}
      />
    )
  }
  const { coffee } = preview
  const facts = [
    coffee.origin,
    coffee.process,
    coffee.varietal,
    coffee.roast === null ? null : `${ROAST_LABELS[coffee.roast]} roast`,
    coffee.flavor,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <section aria-label="Recipe" className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <p className="text-sm">
          <Link to="/" className="underline-offset-4 hover:underline">
            Catalogue
          </Link>
        </p>
        <h2 className="text-2xl font-semibold tracking-tight">
          {preview.title}
        </h2>
        <p className="text-muted-foreground text-sm">
          By {preview.authorName}, as published on xBloom.
        </p>
        {(coffee.name || facts) && (
          <p data-testid="entry-coffee" className="text-sm">
            {[coffee.name, facts].filter(Boolean).join(' · ')}
          </p>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button asChild size="sm">
            <Link to={`/remix/entry/${preview.entryId}`}>
              Remix this recipe
            </Link>
          </Button>
        </div>
      </header>
      <RecipeView recipe={preview.recipe} />
    </section>
  )
}
