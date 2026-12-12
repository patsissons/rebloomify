import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import type { BranchDetail, Iteration } from '@rebloomify/core'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { fetchBranch, fetchIteration, searchRecipes } from '@/lib/api'
import { useDebounced } from '@/lib/useDebounced'
import { useLoad } from '@/lib/useLoad'
import { Comparison } from '@/recipes/Comparison'

interface Side {
  iteration: Iteration
  branch: BranchDetail
}

/** An iteration together with the recipe (branch) it belongs to. */
async function loadSide(id: string, signal: AbortSignal): Promise<Side> {
  const { iteration } = await fetchIteration(id, signal)
  return { iteration, branch: await fetchBranch(iteration.branchId, signal) }
}

const numberOf = (side: Side) =>
  side.branch.iterations.findIndex((item) => item.id === side.iteration.id) + 1

/** Find a recipe by searching, and take its latest iteration. */
function PickRecipe({
  name,
  onPick,
}: {
  name: string
  onPick: (iterationId: string) => void
}) {
  const [text, setText] = useState('')
  const settled = useDebounced(text.trim())
  const found = useLoad(`compare-recipes:${settled}`, (signal) =>
    searchRecipes(settled, signal),
  )
  const [problem, setProblem] = useState(false)
  const pick = (branchId: string) => {
    setProblem(false)
    fetchBranch(branchId)
      .then((branch) => {
        const latest = branch.iterations.at(-1)
        if (latest) onPick(latest.id)
        else setProblem(true)
      })
      .catch(() => setProblem(true))
  }
  return (
    <div className="flex flex-col gap-2">
      <Input
        type="search"
        aria-label={`Find the ${name} recipe`}
        placeholder="Recipe, coffee, roaster or person"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {problem && <p role="alert">That recipe could not be opened.</p>}
      {found.status === 'error' && (
        <p role="alert">Recipes could not be loaded.</p>
      )}
      {found.status === 'ready' &&
        (found.data.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No recipe matches that.
          </p>
        ) : (
          <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
            {found.data.map((branch) => (
              <li key={branch.id}>
                <button
                  type="button"
                  data-testid="compare-choice"
                  className="hover:bg-accent w-full rounded-md border px-2.5 py-1.5 text-left text-sm"
                  onClick={() => pick(branch.id)}
                >
                  <span className="font-medium">{branch.title}</span>{' '}
                  <span className="text-muted-foreground">
                    {branch.ownerName
                      ? `by ${branch.ownerName}`
                      : 'from xBloom'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ))}
    </div>
  )
}

/** One of the two recipes being compared: the chosen one, or a search. */
function Slot({
  name,
  id,
  side,
  failed,
  onPick,
}: {
  /** "first" or "second", for labels. */
  name: string
  id: string | null
  side: Side | null
  failed: boolean
  onPick: (iterationId: string | null) => void
}) {
  return (
    <section
      aria-label={`The ${name} recipe`}
      className="flex min-w-0 flex-col gap-2 rounded-lg border p-3"
    >
      {!id && <PickRecipe name={name} onPick={onPick} />}
      {id && failed && (
        <>
          <p role="alert">That recipe could not be found.</p>
          <Button variant="outline" size="sm" onClick={() => onPick(null)}>
            Choose another recipe
          </Button>
        </>
      )}
      {id && !failed && !side && <p>Loading…</p>}
      {id && side && (
        <>
          <p className="flex flex-wrap items-center gap-2">
            <Link
              to={`/branches/${side.branch.id}?iteration=${side.iteration.id}`}
              className="font-medium underline-offset-4 hover:underline"
            >
              {side.branch.title}
            </Link>
            {side.branch.ownerId ? (
              <span className="text-muted-foreground text-sm">
                by {side.branch.ownerName}
              </span>
            ) : (
              <Badge variant="secondary">From xBloom</Badge>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={`Iteration of the ${name} recipe`}
              className="border-input bg-background h-9 rounded-md border px-2 text-sm"
              value={side.iteration.id}
              onChange={(event) => onPick(event.target.value)}
            >
              {side.branch.iterations.map((item, index) => (
                <option key={item.id} value={item.id}>
                  Iteration {index + 1} ({item.authorName})
                </option>
              ))}
            </select>
            <Button variant="ghost" size="sm" onClick={() => onPick(null)}>
              Choose another recipe
            </Button>
          </div>
        </>
      )}
    </section>
  )
}

/**
 * Compare any two recipes, at any iteration of each: `/compare?a=<iteration
 * id>&b=<iteration id>`. Either side can be missing, in which case it is
 * chosen by searching. The choice lives in the address, so a comparison
 * can be shared as a link.
 */
export function ComparePage() {
  const [params, setParams] = useSearchParams()
  const a = params.get('a')
  const b = params.get('b')
  const left = useLoad(`compare:${a ?? ''}`, (signal) =>
    a ? loadSide(a, signal) : Promise.resolve(null),
  )
  const right = useLoad(`compare:${b ?? ''}`, (signal) =>
    b ? loadSide(b, signal) : Promise.resolve(null),
  )
  const set = (key: 'a' | 'b') => (id: string | null) => {
    const next = new URLSearchParams(params)
    if (id) next.set(key, id)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  const leftSide = left.status === 'ready' ? left.data : null
  const rightSide = right.status === 'ready' ? right.data : null
  const label = (side: Side) =>
    `${side.branch.title} · iteration ${numberOf(side)}`
  return (
    <section aria-label="Compare recipes" className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h2 className="text-2xl font-semibold tracking-tight">
          Compare recipes
        </h2>
        <p className="text-muted-foreground text-sm">
          Pick any two recipes, and which iteration of each, to see how they
          differ.
        </p>
      </header>
      <div className="grid gap-3 sm:grid-cols-2">
        <Slot
          name="first"
          id={a}
          side={leftSide}
          failed={left.status === 'error'}
          onPick={set('a')}
        />
        <Slot
          name="second"
          id={b}
          side={rightSide}
          failed={right.status === 'error'}
          onPick={set('b')}
        />
      </div>
      {leftSide && rightSide && (
        <Comparison
          before={leftSide.iteration.recipe}
          after={rightSide.iteration.recipe}
          beforeLabel={label(leftSide)}
          afterLabel={label(rightSide)}
          defaultView="side-by-side"
        />
      )}
    </section>
  )
}
