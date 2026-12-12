import { GitCompareArrows } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'

/** A recipe picked for comparing, and how the compare page names it. */
export interface ComparePick {
  title: string
  /** A side of the compare page's address: `recipe:<id>` or `entry:<id>`. */
  spec: string
}

/**
 * What has been picked for comparing so far, and the way on: with one
 * recipe, find another; with two, compare them. Shown wherever recipes
 * have a Compare button.
 */
export function CompareBar({
  picks,
  onCancel,
  className = '',
}: {
  picks: ComparePick[]
  onCancel: () => void
  className?: string
}) {
  const [first, second] = picks
  if (!first) return null
  return (
    <div
      role="status"
      data-testid="compare-bar"
      className={`bg-accent flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm ${className}`}
    >
      {second ? (
        <>
          <span>
            “{first.title}” and “{second.title}”
          </span>
          <Button asChild size="sm">
            <Link
              // Specs are ids with a prefix, so they are safe in an address.
              to={`/compare?a=${first.spec}&b=${second.spec}`}
            >
              <GitCompareArrows aria-hidden="true" /> Compare these two
            </Link>
          </Button>
        </>
      ) : (
        <>
          <span>Pick a second recipe to compare with “{first.title}”, or</span>
          <Button asChild size="sm" variant="outline">
            <Link to={`/compare?a=${first.spec}`}>
              find one to compare it with
            </Link>
          </Button>
        </>
      )}
      <Button size="sm" variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  )
}
