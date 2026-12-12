import { useState } from 'react'
import { GitCompareArrows } from 'lucide-react'
import { Link } from 'react-router'
import { formatRating, type BranchSummary } from '@rebloomify/core'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CompareBar } from './CompareBar'

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? '' : 's'}`

/**
 * Recipes (branches) as a list, each with who made it and how it is doing.
 * Each has a Compare button: pick two to compare them, or pick one and
 * compare it with any other recipe.
 */
export function BranchList({
  branches,
  showOwner = true,
}: {
  branches: BranchSummary[]
  /** Off on a person's own page, where every recipe is theirs. */
  showOwner?: boolean
}) {
  // The recipes picked for comparing, in the order they were picked. Ones
  // no longer in the list (after a new search) are ignored.
  const [pickedIds, setPickedIds] = useState<string[]>([])
  const picked = pickedIds.flatMap(
    (id) => branches.find((branch) => branch.id === id) ?? [],
  )
  const toggle = (id: string) =>
    setPickedIds(
      picked.some((branch) => branch.id === id)
        ? picked.flatMap((branch) => (branch.id === id ? [] : branch.id))
        : [...picked.map((branch) => branch.id), id],
    )
  return (
    <div className="flex flex-col gap-2">
      <CompareBar
        picks={picked.map((branch) => ({
          title: branch.title,
          spec: `recipe:${branch.id}`,
        }))}
        onCancel={() => setPickedIds([])}
      />
      <ul className="flex flex-col gap-2">
        {branches.map((branch) => {
          const isPicked = picked.some((item) => item.id === branch.id)
          return (
            <li
              key={branch.id}
              data-testid="branch"
              className={
                'flex items-start justify-between gap-3 rounded-lg border p-3 ' +
                (isPicked ? 'border-primary bg-accent' : '')
              }
            >
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/branches/${branch.id}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {branch.title}
                  </Link>
                  {showOwner &&
                    (branch.ownerId ? (
                      <Link
                        to={`/users/${branch.ownerId}`}
                        className="text-muted-foreground text-sm underline-offset-4 hover:underline"
                      >
                        by {branch.ownerName}
                      </Link>
                    ) : (
                      <Badge variant="secondary">From xBloom</Badge>
                    ))}
                </p>
                <p className="text-muted-foreground text-sm">
                  {plural(branch.iterationCount, 'iteration')}
                  {' · '}
                  {plural(branch.brews, 'brew')}
                  {branch.rating !== null &&
                    ` · rated ${formatRating(branch.rating)} of 5`}
                  {branch.coffee.origin ? ` · ${branch.coffee.origin}` : ''}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant={isPicked ? 'secondary' : 'ghost'}
                aria-pressed={isPicked}
                aria-label={`Compare ${branch.title}`}
                // Two at a time: with two picked, the rest wait.
                disabled={!isPicked && picked.length >= 2}
                onClick={() => toggle(branch.id)}
              >
                <GitCompareArrows aria-hidden="true" /> Compare
              </Button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
