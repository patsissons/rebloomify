import { useState } from 'react'
import { Link, useParams } from 'react-router'
import type { BranchDetail, Iteration } from '@rebloomify/core'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { fetchBranch } from '@/lib/api'
import { useLoad } from '@/lib/useLoad'
import { DiffView } from '@/recipes/DiffView'
import { RecipeView } from '@/recipes/RecipeView'
import { useSession } from '@/session/SessionContext'
import { PublishedLinks, PublishPanel } from './PublishPanel'

const formatDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })

export function BranchPage() {
  const { branchId = '' } = useParams()
  // Bumped to reload the branch after a change made on this page.
  const [version, setVersion] = useState(0)
  const branch = useLoad(
    `branch:${branchId}`,
    (signal) => fetchBranch(branchId, signal),
    version,
  )
  if (branch.status === 'loading') return <p>Loading…</p>
  if (branch.status === 'error') {
    return <p role="alert">That recipe branch could not be found.</p>
  }
  return (
    <BranchView
      key={branch.data.id}
      branch={branch.data}
      onChanged={() => setVersion((current) => current + 1)}
    />
  )
}

function BranchView({
  branch,
  onChanged,
}: {
  branch: BranchDetail
  onChanged: () => void
}) {
  const { user } = useSession()
  const isOwner = user !== null && branch.ownerId === user.id
  // Everything this branch's iterations can be compared against: its own
  // history plus the iteration it was forked from.
  const origin = branch.forkedFrom?.iteration
  const history: Iteration[] = [
    ...(origin ? [origin] : []),
    ...branch.iterations,
  ]
  const latest = branch.iterations.at(-1)
  const [selectedId, setSelectedId] = useState(latest?.id ?? '')
  const selected = history.find((item) => item.id === selectedId) ?? latest
  const defaultBase = selected
    ? (history.find((item) => item.id === selected.parentId) ?? null)
    : null
  const [baseId, setBaseId] = useState<string | null>(null)
  const base =
    history.find((item) => item.id === baseId && item.id !== selected?.id) ??
    defaultBase

  const label = (item: Iteration) => {
    if (item.id === origin?.id) return `Forked from: ${item.authorName}`
    const number = branch.iterations.findIndex((i) => i.id === item.id) + 1
    return `Iteration ${number}`
  }
  const coffee = [
    branch.coffee.origin,
    branch.coffee.process,
    branch.coffee.varietal,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <section aria-label="Recipe branch" className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h2 className="text-2xl font-semibold tracking-tight">
          {branch.title}
        </h2>
        <p className="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
          {branch.ownerId ? (
            <span>by {branch.ownerName}</span>
          ) : (
            <Badge variant="secondary">As published on xBloom</Badge>
          )}
          {coffee && <span>{coffee}</span>}
          {branch.sourceUrl && (
            <a
              href={branch.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              View source
            </a>
          )}
        </p>
        {branch.forkedFrom && (
          <p className="text-sm">
            Forked from{' '}
            <Link
              to={`/branches/${branch.forkedFrom.branchId}`}
              className="underline"
            >
              {branch.forkedFrom.branchTitle}
            </Link>
          </p>
        )}
      </header>

      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <ol aria-label="Iterations" className="flex flex-col gap-2">
          {[...branch.iterations].reverse().map((item) => (
            <li key={item.id}>
              <button
                type="button"
                aria-current={item.id === selected?.id}
                className={
                  'hover:bg-accent w-full rounded-lg border p-3 text-left text-sm ' +
                  (item.id === selected?.id ? 'border-primary bg-accent' : '')
                }
                onClick={() => {
                  setSelectedId(item.id)
                  setBaseId(null)
                }}
              >
                <span className="font-medium">{label(item)}</span>
                <span className="text-muted-foreground block">
                  {item.authorName} · {formatDate(item.createdAt)}
                </span>
                {item.message && (
                  <span className="mt-1 block">{item.message}</span>
                )}
              </button>
            </li>
          ))}
        </ol>

        {selected && (
          <div className="flex min-w-0 flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-medium">{label(selected)}</h3>
                <p
                  data-testid="iteration-author"
                  className="text-muted-foreground text-sm"
                >
                  by {selected.authorName} · {formatDate(selected.createdAt)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isOwner && selected.branchId === branch.id && (
                  <PublishPanel iteration={selected} onChanged={onChanged} />
                )}
                <Button asChild size="sm">
                  <Link to={`/remix/${selected.id}`}>Remix this iteration</Link>
                </Button>
              </div>
            </div>
            <PublishedLinks iteration={selected} />
            <RecipeView recipe={selected.recipe} />

            {history.length > 1 && (
              <div className="flex flex-col gap-2">
                <label className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">Compare with</span>
                  <select
                    className="border-input bg-background h-9 rounded-md border px-2"
                    value={base?.id ?? ''}
                    onChange={(event) => setBaseId(event.target.value || null)}
                  >
                    <option value="">Nothing</option>
                    {history
                      .filter((item) => item.id !== selected.id)
                      .map((item) => (
                        <option key={item.id} value={item.id}>
                          {label(item)}
                          {item.id === origin?.id
                            ? ''
                            : ` (${item.authorName})`}
                        </option>
                      ))}
                  </select>
                </label>
                {base && (
                  <DiffView before={base.recipe} after={selected.recipe} />
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {branch.forks.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="font-medium">Remixes of this recipe</h3>
          <ul className="flex flex-col gap-1 text-sm">
            {branch.forks.map((fork) => (
              <li key={fork.id}>
                <Link to={`/branches/${fork.id}`} className="underline">
                  {fork.title}
                </Link>{' '}
                <span className="text-muted-foreground">
                  {fork.ownerName ? `by ${fork.ownerName}` : 'from xBloom'} ·{' '}
                  {fork.iterationCount}{' '}
                  {fork.iterationCount === 1 ? 'iteration' : 'iterations'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
