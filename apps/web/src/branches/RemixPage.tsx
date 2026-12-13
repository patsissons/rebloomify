import { useState } from 'react'
import { RotateCcw, Undo2 } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  INGEST_FAILURE_MESSAGES,
  isPageUrl,
  isTea,
  isWaterBalanced,
  recipeSchema,
  STARTER_RECIPE,
  STARTER_TEA_RECIPE,
  studioRangeIssues,
  type Brewable,
  type Coffee,
  type IngestFailure,
  type CoffeeDetails,
  type Recipe,
} from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  addIteration,
  createBranch,
  fetchBrewable,
  fetchEntryRecipe,
  fetchIteration,
  fetchShareLinkRecipe,
  importShareLink,
  updateBranch,
  uploadBranchPhoto,
} from '@/lib/api'
import { useLoad } from '@/lib/useLoad'
import { useUndoable } from '@/lib/useUndoable'
import { describeRangeIssue } from '@rebloomify/core'
import { DiffView } from '@/recipes/DiffView'
import { RecipeEditor } from '@/recipes/RecipeEditor'
import { signInUrl, useSession } from '@/session/SessionContext'
import { CoffeeDetailsFields } from './CoffeeDetailsFields'
import { DraftRecipe } from './DraftRecipe'
import { StartFromPhoto } from './StartFromPhoto'

/** What the editor starts from, whichever way it was opened. */
interface RemixBase {
  recipe: Recipe
  authorName: string
  title: string
  /** Coffee details the new branch starts with. */
  coffee: Coffee
  /** The shared coffee the recipe is already kept with, if any. */
  brewableId: string | null
  /** Where saving forks from. */
  from:
    | { iterationId: string }
    | { entryId: number }
    | { shareUrl: string }
    | 'scratch'
  /** The branch the recipe is on, when it is already stored. */
  branch: { id: string; ownerId: string | null } | null
}

/** Edit a copy of a stored iteration and save it as a new iteration. */
export function RemixPage() {
  const { iterationId = '' } = useParams()
  const base = useLoad(`iteration:${iterationId}`, (signal) =>
    fetchIteration(iterationId, signal),
  )
  if (base.status === 'loading') return <p>Loading recipe…</p>
  if (base.status === 'error') {
    return <p role="alert">That recipe could not be found.</p>
  }
  const { iteration, branch } = base.data
  return (
    // Keyed so a different base recipe starts the editor afresh.
    <RemixEditor
      key={iteration.id}
      base={{
        recipe: iteration.recipe,
        authorName: iteration.authorName,
        title: branch.title,
        coffee: branch.coffee,
        brewableId: branch.brewableId,
        from: { iterationId: iteration.id },
        branch: { id: branch.id, ownerId: branch.ownerId },
      }}
    />
  )
}

/**
 * Remix a catalogue recipe. The recipe is fetched for viewing only; it is
 * stored on ReBloomify when (and only when) a remix is saved.
 */
export function RemixEntryPage() {
  const { entryId = '' } = useParams()
  const id = Number(entryId)
  const loaded = useLoad(`entry-recipe:${entryId}`, (signal) =>
    fetchEntryRecipe(id, signal),
  )
  if (loaded.status === 'loading') return <p>Loading recipe from xBloom…</p>
  if (loaded.status === 'error' || !loaded.data.ok) {
    return (
      <LoadProblem
        reason={
          loaded.status === 'ready' && !loaded.data.ok
            ? loaded.data.reason
            : 'unknown'
        }
      />
    )
  }
  const { preview } = loaded.data
  return (
    <RemixEditor
      key={`entry:${preview.entryId}`}
      base={{
        recipe: preview.recipe,
        authorName: preview.authorName,
        title: preview.title,
        coffee: preview.coffee,
        brewableId: null,
        // Fork from the stored copy when there is one; otherwise saving
        // stores the recipe first.
        from: preview.existing
          ? { iterationId: preview.existing.iterationId }
          : { entryId: preview.entryId },
        branch: preview.existing
          ? { id: preview.existing.branchId, ownerId: null }
          : null,
      }}
    />
  )
}

/** Why a recipe could not be opened from xBloom, and what to do next. */
export function LoadProblem({
  reason,
  action = 'remix',
}: {
  reason: IngestFailure | 'sign-in' | 'unknown'
  /** What the visitor was trying to do, for the sign-in prompt. */
  action?: 'remix' | 'view'
}) {
  return (
    <div className="flex flex-col items-start gap-3">
      <p role="alert">
        {reason === 'sign-in'
          ? `Sign in to ${action} recipes.`
          : reason === 'unknown'
            ? 'This recipe could not be loaded. Please try again.'
            : INGEST_FAILURE_MESSAGES[reason]}
      </p>
      {reason === 'sign-in' ? (
        <Button asChild>
          <a href={signInUrl()}>Sign in</a>
        </Button>
      ) : (
        <Link to="/" className="underline">
          Back to the catalogue
        </Link>
      )}
    </div>
  )
}

/**
 * Remix the recipe behind a pasted xBloom share link (`?url=`). Like a
 * catalogue recipe, it is only stored once it is kept or a remix is saved.
 */
export function RemixLinkPage() {
  const [params] = useSearchParams()
  const url = params.get('url') ?? ''
  const loaded = useLoad(`share-link:${url}`, () => fetchShareLinkRecipe(url))
  if (loaded.status === 'loading') return <p>Loading recipe from xBloom…</p>
  if (loaded.status === 'error' || !loaded.data.ok) {
    return (
      <LoadProblem
        reason={
          loaded.status === 'ready' && !loaded.data.ok
            ? loaded.data.reason
            : 'unknown'
        }
      />
    )
  }
  const { preview } = loaded.data
  return (
    <RemixEditor
      key={`link:${preview.shareUrl}`}
      base={{
        recipe: preview.recipe,
        authorName: preview.authorName,
        title: preview.title,
        coffee: preview.coffee,
        brewableId: null,
        from: preview.existing
          ? { iterationId: preview.existing.iterationId }
          : { shareUrl: preview.shareUrl },
        branch: preview.existing
          ? { id: preview.existing.branchId, ownerId: null }
          : null,
      }}
    />
  )
}

/** Paste an xBloom share link to start from that recipe. */
function ShareLinkStart() {
  const navigate = useNavigate()
  const [url, setUrl] = useState('')
  return (
    <form
      aria-label="Start from an xBloom share link"
      className="bg-card flex flex-col gap-2 rounded-xl border p-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (url.trim()) {
          void navigate(`/remix/link?url=${encodeURIComponent(url.trim())}`)
        }
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">
          Have a recipe in the xBloom app already?
        </span>
        <span className="text-muted-foreground">
          Share it from the app and paste the link here to start from it.
        </span>
        <span className="flex flex-wrap gap-2">
          <Input
            type="url"
            aria-label="xBloom share link"
            className="min-w-0 flex-1"
            placeholder="https://share-h5.xbloom.com/?id=…"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
          <Button type="submit" variant="outline" disabled={!url.trim()}>
            Open recipe
          </Button>
        </span>
      </label>
    </form>
  )
}

const NO_COFFEE: Coffee = {
  name: null,
  origin: null,
  process: null,
  varietal: null,
  roast: null,
  flavor: null,
  roaster: null,
  roasterRegion: null,
  pageUrl: null,
}

/**
 * Write a recipe from scratch, starting from a sensible default. With
 * `?brewable=<id>` the recipe starts attached to that shared coffee (or tea),
 * and with `?type=tea` it starts as a tea recipe.
 */
export function NewRecipePage() {
  const [params] = useSearchParams()
  const brewableId = params.get('brewable')
  const loaded = useLoad(`new-recipe-brewable:${brewableId ?? ''}`, (signal) =>
    brewableId ? fetchBrewable(brewableId, signal) : Promise.resolve(null),
  )
  if (loaded.status === 'loading') return <p>Loading…</p>
  // A coffee that cannot be loaded just means starting without one.
  const shared =
    loaded.status === 'ready' ? (loaded.data?.brewable ?? null) : null
  const tea = shared ? shared.kind === 'tea' : params.get('type') === 'tea'
  return (
    <div className="flex flex-col gap-6">
      {!shared && <ShareLinkStart />}
      {!shared && (
        <p className="text-sm">
          {tea ? 'Making coffee instead? ' : 'Making tea instead? '}
          <Link to={tea ? '/new' : '/new?type=tea'} className="underline">
            {tea ? 'Start a coffee recipe' : 'Start a tea recipe'}
          </Link>
        </p>
      )}
      <RemixEditor
        key={`${shared?.id ?? 'scratch'}:${tea ? 'tea' : 'coffee'}`}
        base={{
          recipe: tea ? STARTER_TEA_RECIPE : STARTER_RECIPE,
          authorName: '',
          title: shared ? `My ${shared.name}` : tea ? 'My tea' : 'My recipe',
          coffee: shared
            ? {
                ...NO_COFFEE,
                name: shared.name,
                roaster: shared.roaster,
                roasterRegion: shared.roasterRegion,
                origin: shared.origin,
                process: shared.process,
                varietal: shared.varietal,
                pageUrl: shared.pageUrl,
              }
            : NO_COFFEE,
          brewableId: shared?.id ?? null,
          from: 'scratch',
          branch: null,
        }}
      />
    </div>
  )
}

function RemixEditor({ base }: { base: RemixBase }) {
  const { user, ready } = useSession()
  const navigate = useNavigate()
  const {
    value: recipe,
    set: setRecipe,
    undo,
    canUndo,
  } = useUndoable<Recipe>(base.recipe)
  const [message, setMessage] = useState('')
  const [title, setTitle] = useState(
    base.from === 'scratch' ? base.title : `${base.title} (remix)`,
  )
  const [coffee, setCoffee] = useState<CoffeeDetails>({
    name: base.coffee.name,
    roaster: base.coffee.roaster,
    roasterRegion: base.coffee.roasterRegion,
    origin: base.coffee.origin,
    process: base.coffee.process,
    varietal: base.coffee.varietal,
    roast: base.coffee.roast,
    pageUrl: base.coffee.pageUrl,
  })
  const [brewableId, setBrewableId] = useState(base.brewableId)
  const [description, setDescription] = useState('')
  const [photo, setPhoto] = useState<string | null>(null)
  // Coffees already here that a scanned bag looks like.
  const [matches, setMatches] = useState<Brewable[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Saving onto your own branch adds an iteration; anything else starts a
  // new branch forked from the recipe you opened.
  const ownBranch =
    user !== null && base.branch !== null && base.branch.ownerId === user.id
  const valid = recipeSchema.safeParse(recipe)
  const rangeIssues = valid.success ? studioRangeIssues(valid.data) : []
  const balanced = !valid.success || isWaterBalanced(valid.data)
  const scratch = base.from === 'scratch'
  const tea = isTea(recipe)
  const unchanged = JSON.stringify(recipe) === JSON.stringify(base.recipe)

  async function save() {
    if (!valid.success) return
    setSaving(true)
    setError(null)
    try {
      let branchId: string
      if (ownBranch && base.branch) {
        await addIteration(base.branch.id, { recipe: valid.data, message })
        branchId = base.branch.id
        // The roaster's page can be set while drafting; keep it.
        const pageUrl = coffee.pageUrl?.trim() || null
        if (
          pageUrl !== base.coffee.pageUrl &&
          (!pageUrl || isPageUrl(pageUrl))
        ) {
          await updateBranch(branchId, {
            coffee: { ...coffee, pageUrl },
          }).catch(() => {})
        }
      } else {
        branchId = await createBranch({
          ...(base.from === 'scratch'
            ? {}
            : 'iterationId' in base.from
              ? { fromIterationId: base.from.iterationId }
              : 'entryId' in base.from
                ? { fromEntryId: base.from.entryId }
                : { fromShareUrl: base.from.shareUrl }),
          ...(brewableId ? { brewableId } : {}),
          title,
          recipe: valid.data,
          message,
          coffee,
          description,
        })
      }
      if (photo && !(ownBranch && base.branch)) {
        // The recipe is saved either way; a photo that fails to upload can
        // be added again from the recipe's page.
        await uploadBranchPhoto(branchId, photo).catch(() => {})
      }
      await navigate(`/branches/${branchId}`)
    } catch {
      setError('Saving failed. Please try again.')
      setSaving(false)
    }
  }

  /** Store a share link's recipe exactly as it is, without remixing it. */
  async function keepAsIs(shareUrl: string) {
    setSaving(true)
    setError(null)
    try {
      await navigate(`/branches/${await importShareLink(shareUrl)}`)
    } catch {
      setError('Saving failed. Please try again.')
      setSaving(false)
    }
  }
  const unsavedLink =
    base.from !== 'scratch' && 'shareUrl' in base.from
      ? base.from.shareUrl
      : null

  return (
    <section aria-label="Remix recipe" className="flex flex-col gap-6">
      {scratch && !base.brewableId && (
        <StartFromPhoto
          tea={tea}
          doseG={recipe.doseG}
          pageUrl={coffee.pageUrl ?? ''}
          onPageUrl={(pageUrl) =>
            setCoffee((current) => ({ ...current, pageUrl }))
          }
          onPhoto={setPhoto}
          onScan={(scan, found) => {
            // Only what the label showed is filled in; the rest is kept.
            setCoffee((current) => ({
              ...current,
              ...Object.fromEntries(
                Object.entries(scan).filter(([, text]) => text !== null),
              ),
            }))
            setMatches(found)
            // Name the recipe after the coffee unless it was named already.
            if (scan.name?.trim() && title === base.title) {
              setTitle(scan.name.trim().slice(0, 120))
            }
          }}
          // Its own step, so Undo brings back the recipe it replaced.
          onDraft={(draft) => setRecipe(draft, { separate: true })}
        />
      )}
      <header className="flex flex-col gap-1">
        <h2 className="text-2xl font-semibold tracking-tight">
          {scratch
            ? tea
              ? 'New tea recipe'
              : 'New recipe'
            : `${ownBranch ? 'New iteration' : 'Remix'}: ${base.title}`}
        </h2>
        <p className="text-muted-foreground text-sm">
          {scratch ? (
            'Start from these defaults and make it yours.'
          ) : (
            <>
              Starting from {base.authorName}’s recipe
              {base.branch ? (
                <>
                  {' '}
                  on{' '}
                  <Link
                    to={`/branches/${base.branch.id}`}
                    className="underline"
                  >
                    {base.title}
                  </Link>
                </>
              ) : (
                ', as published on xBloom'
              )}
              .
            </>
          )}
        </p>
        {unsavedLink && user && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => keepAsIs(unsavedLink)}
            >
              Keep it as it is
            </Button>
            <span className="text-muted-foreground">
              Saves this recipe unchanged, so you can favourite it or log brews.
            </span>
          </div>
        )}
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <RecipeEditor recipe={recipe} onChange={(next) => setRecipe(next)} />

        {/* Stays in view on wide screens so changes and Save are always at hand. */}
        <aside
          aria-label="Save"
          className="bg-card flex flex-col gap-4 rounded-xl border p-4 lg:sticky lg:top-4"
        >
          {!scratch && (
            <div className="flex flex-col gap-2">
              <h3 className="text-lg font-semibold tracking-tight">
                Your changes
              </h3>
              <DiffView before={base.recipe} after={recipe} />
            </div>
          )}
          {!ownBranch && (
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted-foreground">
                {scratch ? 'Recipe name' : 'Name for your version'}
              </span>
              <Input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
          )}
          {!ownBranch && (
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted-foreground">
                Description (optional)
              </span>
              <Textarea
                value={description}
                maxLength={1000}
                placeholder="What is this recipe, and how does it taste?"
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
          )}
          {!ownBranch && (
            <CoffeeDetailsFields
              value={coffee}
              onChange={setCoffee}
              photo={photo}
              onPhoto={setPhoto}
              brewableId={brewableId}
              onBrewableId={setBrewableId}
              tea={tea}
              matches={matches}
              onMatches={setMatches}
            />
          )}
          {user && (
            <DraftRecipe
              coffee={coffee}
              tea={tea}
              doseG={recipe.doseG}
              // On your own recipe the coffee details are not on this
              // form, so the page is set in the draft panel.
              {...(ownBranch
                ? {
                    onPageUrl: (pageUrl: string) =>
                      setCoffee((current) => ({ ...current, pageUrl })),
                  }
                : {})}
              // Its own step, so Undo brings back the recipe it replaced.
              onDraft={(draft) => setRecipe(draft, { separate: true })}
            />
          )}
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">
              Notes on this iteration (optional)
            </span>
            <Textarea
              value={message}
              placeholder="What did you change, and why?"
              onChange={(event) => setMessage(event.target.value)}
            />
          </label>
          {(rangeIssues.length > 0 || !balanced) && (
            <div
              role="note"
              aria-label="xBloom compatibility"
              className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm"
            >
              <p className="font-medium">
                Outside what official xBloom recipes use
              </p>
              <ul className="mt-1 list-disc pl-5">
                {!balanced && (
                  <li>
                    {tea ? 'Steeps' : 'Pours'} do not add up to dose × ratio
                  </li>
                )}
                {rangeIssues.map((issue) => (
                  <li key={issue.path}>{describeRangeIssue(issue, tea)}</li>
                ))}
              </ul>
              <p className="text-muted-foreground mt-1">
                You can still save it here. The xBloom app may not accept it,
                and what the machine does with it has not been tested.
              </p>
            </div>
          )}
          {!valid.success && (
            <p role="alert" className="text-destructive text-sm">
              Some values are missing or out of range.
            </p>
          )}
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={!canUndo}
              onClick={undo}
            >
              <Undo2 aria-hidden="true" /> Undo
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={unchanged}
              title="Back to the recipe you started from"
              // Its own step, so Undo brings the edits back.
              onClick={() => setRecipe(base.recipe, { separate: true })}
            >
              <RotateCcw aria-hidden="true" /> Reset
            </Button>
          </div>
          {ready && !user ? (
            <Button asChild>
              <a href={signInUrl()}>Sign in to save</a>
            </Button>
          ) : (
            <Button
              disabled={
                saving ||
                !valid.success ||
                (unchanged && !scratch) ||
                (!ownBranch && !title.trim())
              }
              onClick={save}
            >
              {saving ? 'Saving…' : scratch ? 'Save recipe' : 'Save iteration'}
            </Button>
          )}
        </aside>
      </div>
    </section>
  )
}
