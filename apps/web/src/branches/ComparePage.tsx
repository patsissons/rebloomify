import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import {
  INGEST_FAILURE_MESSAGES,
  type BranchDetail,
  type Iteration,
  type Recipe,
} from '@rebloomify/core'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  fetchBranch,
  fetchCatalog,
  fetchEntryRecipe,
  fetchIteration,
  searchRecipes,
} from '@/lib/api'
import { useDebounced } from '@/lib/useDebounced'
import { useLoad } from '@/lib/useLoad'
import { Comparison } from '@/recipes/Comparison'
import { signInUrl } from '@/session/SessionContext'

/**
 * One of the two recipes being compared. A recipe saved on ReBloomify has
 * iterations to choose from; one straight from the xBloom catalogue is
 * read from xBloom for the comparison and has just the one version.
 */
type Side =
  | { kind: 'saved'; iteration: Iteration; branch: BranchDetail }
  | { kind: 'catalogue'; entryId: number; title: string; authorName: string }

interface Loaded {
  side: Side
  recipe: Recipe
  /** Column heading in the comparison. */
  label: string
}

type SideResult =
  | { ok: true; loaded: Loaded }
  | { ok: false; reason: 'sign-in' }
  /** `message` says why, when xBloom's recipe cannot be used here. */
  | { ok: false; reason: 'failed'; message?: string }

async function savedSide(
  branchId: string,
  iterationId: string | null,
  signal: AbortSignal,
): Promise<SideResult> {
  const branch = await fetchBranch(branchId, signal)
  // Without a particular iteration, the latest one.
  const iteration = iterationId
    ? branch.iterations.find((item) => item.id === iterationId)
    : branch.iterations.at(-1)
  if (!iteration) return { ok: false, reason: 'failed' }
  const number = branch.iterations.indexOf(iteration) + 1
  return {
    ok: true,
    loaded: {
      side: { kind: 'saved', iteration, branch },
      recipe: iteration.recipe,
      label: `${branch.title} · iteration ${number}`,
    },
  }
}

/**
 * Load what a side of the address names:
 * - `recipe:<branch id>`: a saved recipe, at its latest iteration;
 * - `entry:<catalogue id>`: a recipe from the xBloom catalogue;
 * - anything else: the id of one exact iteration.
 */
async function loadSide(
  spec: string,
  signal: AbortSignal,
): Promise<SideResult> {
  if (spec.startsWith('recipe:')) {
    return savedSide(spec.slice('recipe:'.length), null, signal)
  }
  if (spec.startsWith('entry:')) {
    const entryId = Number(spec.slice('entry:'.length))
    if (!Number.isInteger(entryId) || entryId <= 0) {
      return { ok: false, reason: 'failed' }
    }
    const result = await fetchEntryRecipe(entryId, signal)
    if (!result.ok) {
      if (result.reason === 'sign-in') return { ok: false, reason: 'sign-in' }
      return {
        ok: false,
        reason: 'failed',
        ...(result.reason === 'unknown'
          ? {}
          : { message: INGEST_FAILURE_MESSAGES[result.reason] }),
      }
    }
    const { preview } = result
    // Someone has saved it since: use the saved recipe, with its history.
    if (preview.existing) {
      return savedSide(preview.existing.branchId, null, signal)
    }
    return {
      ok: true,
      loaded: {
        side: {
          kind: 'catalogue',
          entryId,
          title: preview.title,
          authorName: preview.authorName,
        },
        recipe: preview.recipe,
        label: `${preview.title} · xBloom`,
      },
    }
  }
  const { iteration } = await fetchIteration(spec, signal)
  return savedSide(iteration.branchId, iteration.id, signal)
}

const choiceClass =
  'hover:bg-accent w-full rounded-md border px-2.5 py-1.5 text-left text-sm'

/**
 * Find any recipe by searching: the ones saved on ReBloomify and the whole
 * xBloom catalogue.
 */
function PickRecipe({
  name,
  onPick,
}: {
  name: string
  onPick: (spec: string) => void
}) {
  const [text, setText] = useState('')
  const settled = useDebounced(text.trim())
  const saved = useLoad(`compare-recipes:${settled}`, (signal) =>
    searchRecipes(settled, signal),
  )
  const catalogue = useLoad(`compare-catalogue:${settled}`, (signal) =>
    fetchCatalog(settled ? `q=${encodeURIComponent(settled)}` : '', signal),
  )
  // A few of each, so that both groups are in view; typing narrows them.
  const savedList = saved.status === 'ready' ? saved.data.slice(0, 6) : []
  const savedIds = new Set(savedList.map((branch) => branch.id))
  // A catalogue recipe already listed as saved is not offered twice.
  const catalogueList =
    catalogue.status === 'ready'
      ? catalogue.data.items
          .filter((entry) => !entry.branchId || !savedIds.has(entry.branchId))
          .slice(0, 8)
      : []
  const ready = saved.status !== 'loading' && catalogue.status !== 'loading'
  return (
    <div className="flex flex-col gap-2">
      <Input
        type="search"
        aria-label={`Find the ${name} recipe`}
        placeholder="Recipe, coffee, roaster or person"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {saved.status === 'error' && catalogue.status === 'error' && (
        <p role="alert">Recipes could not be loaded.</p>
      )}
      <p className="text-muted-foreground text-xs">
        {ready && savedList.length === 0 && catalogueList.length === 0
          ? 'No recipe matches that.'
          : 'Showing the best matches. Type to narrow them down.'}
      </p>
      <div className="flex flex-col gap-3">
        {savedList.length > 0 && (
          <section aria-label="Saved on ReBloomify">
            <h4 className="text-muted-foreground mb-1 text-xs font-medium">
              Saved on ReBloomify
            </h4>
            <ul className="flex flex-col gap-1">
              {savedList.map((branch) => (
                <li key={branch.id}>
                  <button
                    type="button"
                    data-testid="compare-choice"
                    className={choiceClass}
                    onClick={() => onPick(`recipe:${branch.id}`)}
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
          </section>
        )}
        {catalogueList.length > 0 && (
          <section aria-label="xBloom catalogue">
            <h4 className="text-muted-foreground mb-1 text-xs font-medium">
              xBloom catalogue
            </h4>
            <ul className="flex flex-col gap-1">
              {catalogueList.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    data-testid="compare-catalogue-choice"
                    className={choiceClass}
                    onClick={() =>
                      onPick(
                        entry.branchId
                          ? `recipe:${entry.branchId}`
                          : `entry:${entry.id}`,
                      )
                    }
                  >
                    <span className="font-medium">{entry.title}</span>{' '}
                    <span className="text-muted-foreground">
                      by {entry.author}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}

/** One of the two recipes being compared: the chosen one, or a search. */
function Slot({
  name,
  spec,
  result,
  failed,
  onPick,
}: {
  /** "first" or "second", for labels. */
  name: string
  spec: string | null
  result: SideResult | null
  failed: boolean
  onPick: (spec: string | null) => void
}) {
  const another = (
    <Button variant="ghost" size="sm" onClick={() => onPick(null)}>
      Choose another recipe
    </Button>
  )
  const side = result?.ok ? result.loaded.side : null
  return (
    <section
      aria-label={`The ${name} recipe`}
      className="flex min-w-0 flex-col gap-2 rounded-lg border p-3"
    >
      {!spec && <PickRecipe name={name} onPick={onPick} />}
      {spec && !failed && !result && <p>Loading…</p>}
      {spec && result && !result.ok && result.reason === 'sign-in' && (
        <>
          <p>
            Nobody has saved this xBloom recipe here yet, so it has to be read
            from xBloom.{' '}
            <a href={signInUrl()} className="underline">
              Sign in
            </a>{' '}
            to compare it.
          </p>
          <div>{another}</div>
        </>
      )}
      {spec &&
        (failed || (result && !result.ok && result.reason === 'failed')) && (
          <>
            <p role="alert">
              {(result && !result.ok && result.reason === 'failed'
                ? result.message
                : undefined) ?? 'That recipe could not be opened.'}
            </p>
            <div>{another}</div>
          </>
        )}
      {side?.kind === 'saved' && (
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
            {another}
          </div>
        </>
      )}
      {side?.kind === 'catalogue' && (
        <>
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{side.title}</span>
            <span className="text-muted-foreground text-sm">
              by {side.authorName}
            </span>
            <Badge variant="secondary">From xBloom</Badge>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to={`/remix/entry/${side.entryId}`}>Remix it</Link>
            </Button>
            {another}
          </div>
        </>
      )}
    </section>
  )
}

/**
 * Compare any two recipes: `/compare?a=…&b=…`. Each side is a saved recipe
 * (at any of its iterations) or a recipe straight from the xBloom
 * catalogue; see `loadSide` for how a side is written. A missing side is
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
  const set = (key: 'a' | 'b') => (spec: string | null) => {
    const next = new URLSearchParams(params)
    if (spec) next.set(key, spec)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  const leftResult = left.status === 'ready' ? left.data : null
  const rightResult = right.status === 'ready' ? right.data : null
  return (
    <section aria-label="Compare recipes" className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h2 className="text-2xl font-semibold tracking-tight">
          Compare recipes
        </h2>
        <p className="text-muted-foreground text-sm">
          Pick any two recipes, saved here or from the xBloom catalogue, to see
          how they differ.
        </p>
      </header>
      <div className="grid gap-3 sm:grid-cols-2">
        <Slot
          name="first"
          spec={a}
          result={leftResult}
          failed={left.status === 'error'}
          onPick={set('a')}
        />
        <Slot
          name="second"
          spec={b}
          result={rightResult}
          failed={right.status === 'error'}
          onPick={set('b')}
        />
      </div>
      {leftResult?.ok && rightResult?.ok && (
        <Comparison
          before={leftResult.loaded.recipe}
          after={rightResult.loaded.recipe}
          beforeLabel={leftResult.loaded.label}
          afterLabel={rightResult.loaded.label}
          defaultView="side-by-side"
        />
      )}
    </section>
  )
}
