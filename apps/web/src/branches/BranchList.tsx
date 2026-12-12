import { Link } from 'react-router'
import { formatRating, type BranchSummary } from '@rebloomify/core'
import { Badge } from '@/components/ui/badge'

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? '' : 's'}`

/** Recipes (branches) as a list, each with who made it and how it is doing. */
export function BranchList({
  branches,
  showOwner = true,
}: {
  branches: BranchSummary[]
  /** Off on a person's own page, where every recipe is theirs. */
  showOwner?: boolean
}) {
  return (
    <ul className="flex flex-col gap-2">
      {branches.map((branch) => (
        <li
          key={branch.id}
          data-testid="branch"
          className="rounded-lg border p-3"
        >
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
        </li>
      ))}
    </ul>
  )
}
