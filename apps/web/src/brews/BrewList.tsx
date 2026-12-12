import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Link } from 'react-router'
import type { Brew } from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { deleteBrew } from '@/lib/api'
import { useSession } from '@/session/SessionContext'
import { Stars } from './Stars'

const formatDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })

/**
 * A list of brews, newest first. Each says who brewed which iteration of
 * which recipe; leave out whichever the page already makes obvious.
 */
export function BrewList({
  brews,
  hide,
  empty,
  onChanged,
}: {
  brews: Brew[]
  /** `person` on a profile, `recipe` on a recipe's own page. */
  hide?: 'person' | 'recipe'
  /** What to say when there are no brews. */
  empty: string
  /** Called after the viewer removes one of their own brews. */
  onChanged?: () => void
}) {
  const { user } = useSession()
  const [removing, setRemoving] = useState<string | null>(null)
  if (brews.length === 0) {
    return <p className="text-muted-foreground text-sm">{empty}</p>
  }
  return (
    <ul aria-label="Brews" className="flex flex-col gap-2">
      {brews.map((brew) => (
        <li
          key={brew.id}
          data-testid="brew"
          className="flex items-start gap-3 rounded-lg border p-3 text-sm"
        >
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {hide !== 'person' && (
                <Link
                  to={`/users/${brew.userId}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {brew.userName}
                </Link>
              )}
              {hide !== 'recipe' ? (
                <Link
                  to={`/branches/${brew.branchId}?iteration=${brew.iterationId}`}
                  className={
                    'underline-offset-4 hover:underline ' +
                    (hide === 'person' ? 'font-medium' : '')
                  }
                >
                  {brew.branchTitle}: iteration {brew.number}
                </Link>
              ) : (
                <span>Iteration {brew.number}</span>
              )}
              {brew.rating !== null && <Stars rating={brew.rating} />}
              <span className="text-muted-foreground">
                {formatDate(brew.brewedAt)}
              </span>
            </p>
            {brew.notes && <p className="whitespace-pre-line">{brew.notes}</p>}
          </div>
          {onChanged && user?.id === brew.userId && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Remove this brew"
              title="Remove this brew"
              disabled={removing === brew.id}
              onClick={async () => {
                setRemoving(brew.id)
                await deleteBrew(brew.id).catch(() => {})
                setRemoving(null)
                onChanged()
              }}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          )}
        </li>
      ))}
    </ul>
  )
}
