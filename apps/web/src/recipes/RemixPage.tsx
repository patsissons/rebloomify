import type { PhotoCrop } from '@rebloomify/core'
import { useState } from 'react'
import { RotateCcw, Undo2 } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  brewableLabel,
  INGEST_FAILURE_MESSAGES,
  isTea,
  iterationLabel,
  MUTATION_BLOCK_MESSAGES,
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
  createIteration,
  fetchBrewable,
  fetchEntryRecipe,
  fetchRecipe,
  fetchShareLinkRecipe,
  importShareLink,
  updateIteration,
  setBrewablePhotoCrop,
  uploadBrewablePhoto,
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
  /** What the recipe being worked from is called. */
  title: string
  /** The coffee it is for (its brewable's details, or xBloom's). */
  coffee: Coffee
  /** How saving stores the result. */
  from:
    /**
     * A new iteration based on a stored one. Its notes, where they are to
     * hand, start off what a draft is told about how it tasted.
     */
    | { baseId: string; message?: string }
    /** A new iteration based on an xBloom recipe, stored on saving. */
    | { entryId: number }
    | { shareUrl: string }
    /** A new recipe for a coffee that is already here (based on its root). */
    | { brewableId: string }
    /** A change to your own recipe, in place. */
    | { editId: string; name: string; message: string }
    /** A recipe for a coffee described on the form. */
    | 'scratch'
}

/** A brewable's details in the shape the editor carries a coffee in. */
const coffeeOf = (brewable: Brewable): Coffee => ({
  name: brewable.name,
  roaster: brewable.roaster,
  roasterRegion: brewable.roasterRegion,
  origin: brewable.origin,
  process: brewable.process,
  varietal: brewable.varietal,
  roast: brewable.roast,
  flavor: brewable.flavor,
  pageUrl: brewable.pageUrl,
})

/** Base a new iteration on a stored one. */
export function RemixPage() {
  const { iterationId = '' } = useParams()
  const base = useLoad(`recipe:${iterationId}`, (signal) =>
    fetchRecipe(iterationId, signal),
  )
  if (base.status === 'loading') return <p>Loading recipe…</p>
  if (base.status === 'error') {
    return <p role="alert">That recipe could not be found.</p>
  }
  const { iteration, brewable } = base.data
  return (
    // Keyed so a different base recipe starts the editor afresh.
    <RemixEditor
      key={iteration.id}
      base={{
        recipe: iteration.recipe,
        authorName: iteration.authorName,
        title: `${iterationLabel(iteration)} for ${brewableLabel(brewable)}`,
        coffee: coffeeOf(brewable),
        from: { baseId: iteration.id, message: iteration.message },
      }}
    />
  )
}

/**
 * Change your own recipe in place. Possible until someone else has brewed
 * it or based a recipe on it; after that, a new iteration is the way.
 */
export function EditRecipePage() {
  const { iterationId = '' } = useParams()
  const base = useLoad(`recipe-edit:${iterationId}`, (signal) =>
    fetchRecipe(iterationId, signal),
  )
  if (base.status === 'loading') return <p>Loading recipe…</p>
  if (base.status === 'error') {
    return <p role="alert">That recipe could not be found.</p>
  }
  const { iteration, brewable, editBlock } = base.data
  if (editBlock) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="alert">
          This recipe cannot be changed. {MUTATION_BLOCK_MESSAGES[editBlock]}
        </p>
        <Button asChild>
          <Link to={`/remix/${iteration.id}`}>Base a new recipe on it</Link>
        </Button>
      </div>
    )
  }
  return (
    <RemixEditor
      key={`edit:${iteration.id}`}
      base={{
        recipe: iteration.recipe,
        authorName: iteration.authorName,
        title: `${iterationLabel(iteration)} for ${brewableLabel(brewable)}`,
        coffee: coffeeOf(brewable),
        from: {
          editId: iteration.id,
          name: iteration.name,
          message: iteration.message,
        },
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
        // Based on the stored copy when there is one; otherwise saving
        // stores the recipe first.
        from: preview.existing
          ? { baseId: preview.existing.iterationId }
          : { entryId: preview.entryId },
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
        from: preview.existing
          ? { baseId: preview.existing.iterationId }
          : { shareUrl: preview.shareUrl },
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
 * `?brewable=<id>` it is a new recipe for that coffee or tea (saved as an
 * iteration based on its root), and with `?type=tea` it starts as a tea
 * recipe.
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
          title: shared ? brewableLabel(shared) : '',
          coffee: shared ? coffeeOf(shared) : NO_COFFEE,
          from: shared ? { brewableId: shared.id } : 'scratch',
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
  const editing =
    base.from !== 'scratch' && 'editId' in base.from ? base.from : null
  const [message, setMessage] = useState(editing?.message ?? '')
  // What the author calls this version; optional.
  const [title, setTitle] = useState(editing?.name ?? '')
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
  // A coffee already here, picked on the form: the recipe is saved for it.
  const [brewableId, setBrewableId] = useState<string | null>(null)
  // A draft adjusts the recipe the editor started from, unless that was
  // only the starter recipe of a new one.
  const adjusts = base.from !== 'scratch' && !('brewableId' in base.from)
  // A stored recipe has notes, and brews by this person, to tell a draft.
  const draftNotesOf =
    base.from === 'scratch'
      ? null
      : 'baseId' in base.from
        ? { iterationId: base.from.baseId, message: base.from.message ?? '' }
        : 'editId' in base.from
          ? { iterationId: base.from.editId, message: base.from.message }
          : null
  const [photo, setPhotoOnly] = useState<string | null>(null)
  // The part of the photo to show. A different photo starts uncropped.
  const [photoCrop, setPhotoCrop] = useState<PhotoCrop | null>(null)
  const setPhoto = (next: string | null) => {
    setPhotoOnly(next)
    setPhotoCrop(null)
  }
  // Coffees already here that a scanned bag looks like.
  const [matches, setMatches] = useState<Brewable[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const valid = recipeSchema.safeParse(recipe)
  const rangeIssues = valid.success ? studioRangeIssues(valid.data) : []
  const balanced = !valid.success || isWaterBalanced(valid.data)
  const scratch = base.from === 'scratch'
  const tea = isTea(recipe)
  const unchanged = JSON.stringify(recipe) === JSON.stringify(base.recipe)
  // A recipe for a new coffee needs to say which coffee.
  const coffeeMissing = scratch && !brewableId && !coffee.name?.trim()
  const detailsChanged =
    editing !== null &&
    (title.trim() !== editing.name || message.trim() !== editing.message)

  async function save() {
    if (!valid.success) return
    setSaving(true)
    setError(null)
    const { from } = base
    if (editing) {
      const result = await updateIteration(editing.editId, {
        name: title,
        message,
        recipe: valid.data,
      }).catch(() => ({ ok: false, reason: 'failed' }) as const)
      if (result.ok) {
        await navigate(`/recipes/${editing.editId}`)
        return
      }
      setError(
        result.reason === 'failed'
          ? 'Saving failed. Please try again.'
          : `This recipe cannot be changed. ${MUTATION_BLOCK_MESSAGES[result.reason]}`,
      )
      setSaving(false)
      return
    }
    const result = await createIteration({
      ...(from === 'scratch'
        ? brewableId
          ? { brewableId }
          : { coffee }
        : 'baseId' in from
          ? { baseId: from.baseId }
          : 'entryId' in from
            ? { fromEntryId: from.entryId }
            : 'shareUrl' in from
              ? { fromShareUrl: from.shareUrl }
              : 'brewableId' in from
                ? { brewableId: from.brewableId }
                : {}),
      name: title,
      recipe: valid.data,
      message,
    }).catch(() => ({ ok: false, reason: 'failed' }) as const)
    if (!result.ok) {
      setError(
        result.reason === 'coffee-required'
          ? 'Say which coffee the recipe is for: its name is needed.'
          : 'Saving failed. Please try again.',
      )
      setSaving(false)
      return
    }
    if (photo && scratch) {
      // The recipe is saved either way. The photo belongs to the coffee,
      // so it is only kept when the coffee is yours; one that fails to
      // upload can be added from the coffee's page.
      await uploadBrewablePhoto(result.brewableId, photo)
        .then(() =>
          photoCrop
            ? setBrewablePhotoCrop(result.brewableId, photoCrop)
            : undefined,
        )
        .catch(() => {})
    }
    await navigate(`/recipes/${result.iterationId}`)
  }

  /** Store a share link's recipe exactly as it is, without remixing it. */
  async function keepAsIs(shareUrl: string) {
    setSaving(true)
    setError(null)
    try {
      await navigate(`/recipes/${await importShareLink(shareUrl)}`)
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
      {scratch && (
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
            : editing
              ? `Edit: ${base.title}`
              : base.from !== 'scratch' && 'brewableId' in base.from
                ? `New recipe for ${base.title}`
                : `New iteration: ${base.title}`}
        </h2>
        <p className="text-muted-foreground text-sm">
          {scratch ? (
            'Start from these defaults and make it yours.'
          ) : editing ? (
            'Changes are saved onto this recipe. Once someone else has brewed it or based a recipe on it, it can no longer be changed.'
          ) : base.from !== 'scratch' && 'brewableId' in base.from ? (
            'Saved as a recipe of your own for this coffee, alongside the others.'
          ) : (
            <>
              Starting from {base.authorName}’s recipe
              {base.from !== 'scratch' && 'baseId' in base.from ? (
                <>
                  ,{' '}
                  <Link
                    to={`/recipes/${base.from.baseId}`}
                    className="underline"
                  >
                    {base.title}
                  </Link>
                </>
              ) : (
                ', as published on xBloom'
              )}
              . Yours is saved as a new recipe based on it.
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
          {!scratch &&
            !(base.from !== 'scratch' && 'brewableId' in base.from) && (
              <div className="flex flex-col gap-2">
                <h3 className="text-lg font-semibold tracking-tight">
                  Your changes
                </h3>
                <DiffView before={base.recipe} after={recipe} />
              </div>
            )}
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">
              Recipe name (optional)
            </span>
            <Input
              value={title}
              maxLength={120}
              placeholder="e.g. Sweeter, slower bloom"
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          {scratch && (
            <CoffeeDetailsFields
              value={coffee}
              onChange={setCoffee}
              photo={photo}
              onPhoto={setPhoto}
              photoCrop={photoCrop}
              onPhotoCrop={setPhotoCrop}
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
              base={adjusts ? base.recipe : undefined}
              notesFrom={draftNotesOf ?? undefined}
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
          {coffeeMissing && (
            <p className="text-muted-foreground text-sm">
              Fill in the {tea ? 'tea' : 'coffee'}’s name to save.
            </p>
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
                coffeeMissing ||
                // Nothing to save: the recipe is as it was. A recipe from
                // scratch or for another coffee can be saved as it stands.
                (unchanged &&
                  !detailsChanged &&
                  base.from !== 'scratch' &&
                  !('brewableId' in base.from))
              }
              onClick={save}
            >
              {saving
                ? 'Saving…'
                : editing
                  ? 'Save changes'
                  : scratch ||
                      (base.from !== 'scratch' && 'brewableId' in base.from)
                    ? 'Save recipe'
                    : 'Save iteration'}
            </Button>
          )}
        </aside>
      </div>
    </section>
  )
}
