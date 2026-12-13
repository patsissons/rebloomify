import { useState } from 'react'
import { Heart } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router'
import { Coffee as CoffeeIcon } from 'lucide-react'
import {
  formatRating,
  isPageUrl,
  type BranchDetail,
  type CoffeeDetails,
  type Iteration,
} from '@rebloomify/core'
import { BrewDialog } from '@/brews/BrewDialog'
import { BrewList } from '@/brews/BrewList'
import { AttachBrewable } from '@/brewables/AttachBrewable'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  fetchBranch,
  fetchBranchBrews,
  logIterationBrew,
  removeBranchPhoto,
  updateBranch,
  uploadBranchPhoto,
} from '@/lib/api'
import { useLoad } from '@/lib/useLoad'
import { Comparison } from '@/recipes/Comparison'
import { RecipeView } from '@/recipes/RecipeView'
import { signInUrl, useSession } from '@/session/SessionContext'
import { CoffeeDetailsFields } from './CoffeeDetailsFields'
import { DeleteRecipe } from './DeleteRecipe'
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
  // Reloaded whenever the branch is (a brew logged or removed bumps both).
  const brews = useLoad(`branch-brews:${branch.id}:${branch.brews}`, (signal) =>
    fetchBranchBrews(branch.id, signal),
  )
  // Everything this branch's iterations can be compared against: its own
  // history plus the iteration it was forked from.
  const origin = branch.forkedFrom?.iteration
  const history: Iteration[] = [
    ...(origin ? [origin] : []),
    ...branch.iterations,
  ]
  const latest = branch.iterations.at(-1)
  // `?iteration=<id>` opens the page on that exact iteration.
  const [searchParams, setSearchParams] = useSearchParams()
  const [selectedId, setSelectedId] = useState(
    searchParams.get('iteration') ?? latest?.id ?? '',
  )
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
  const { coffee } = branch
  const about = [coffee.origin, coffee.process, coffee.varietal]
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
            <span>
              by{' '}
              <Link to={`/users/${branch.ownerId}`} className="underline">
                {branch.ownerName}
              </Link>
            </span>
          ) : (
            <Badge variant="secondary">As published on xBloom</Badge>
          )}
          {about && <span>{about}</span>}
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
        {branch.photoUrl && (
          <img
            data-testid="recipe-photo"
            src={branch.photoUrl}
            alt={`The coffee bag for ${branch.title}`}
            className="max-h-72 max-w-sm rounded-xl border object-contain"
          />
        )}
        {branch.description && (
          <p
            data-testid="description"
            className="max-w-prose whitespace-pre-line"
          >
            {branch.description}
          </p>
        )}
        {(coffee.roaster || coffee.roasterRegion) && (
          <p data-testid="roaster" className="text-sm">
            Roasted by {coffee.roaster ?? 'an unnamed roaster'}
            {coffee.roasterRegion ? ` · ${coffee.roasterRegion}` : ''}
          </p>
        )}
        {coffee.pageUrl && isPageUrl(coffee.pageUrl) && (
          <p className="text-sm">
            <a
              href={coffee.pageUrl}
              data-testid="roaster-page"
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="underline"
            >
              {coffee.roaster ? `${coffee.roaster}’s` : 'The roaster’s'} page
              for it
            </a>
          </p>
        )}
        {branch.brewableId ? (
          <p className="text-sm">
            <Link
              to={`/reblooms/${branch.brewableId}`}
              data-testid="coffee-link"
              className="underline"
            >
              All recipes for this coffee
            </Link>
          </p>
        ) : (
          // A recipe from xBloom has no owner to do this, so anyone signed
          // in can say which coffee it is for.
          user &&
          !branch.ownerId && (
            <AttachBrewable branchId={branch.id} onChanged={onChanged} />
          )
        )}
        {isOwner && (
          <div className="flex flex-wrap gap-2">
            <EditDetails branch={branch} onChanged={onChanged} />
            <DeleteRecipe branchId={branch.id} title={branch.title} />
          </div>
        )}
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
                  setSearchParams({ iteration: item.id }, { replace: true })
                }}
              >
                <span className="font-medium">{label(item)}</span>
                <span className="text-muted-foreground block">
                  {item.authorName} · {formatDate(item.createdAt)}
                </span>
                {item.brews > 0 && (
                  <span className="text-muted-foreground block">
                    {item.brews} {item.brews === 1 ? 'brew' : 'brews'}
                    {item.rating !== null &&
                      ` · rated ${formatRating(item.rating)} of 5`}
                  </span>
                )}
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
                  by{' '}
                  {selected.authorId ? (
                    <Link
                      to={`/users/${selected.authorId}`}
                      className="underline"
                    >
                      {selected.authorName}
                    </Link>
                  ) : (
                    selected.authorName
                  )}{' '}
                  · {formatDate(selected.createdAt)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <FavouriteIterationButton iteration={selected} />
                <BrewDialog
                  recipeName={`${branch.title} (${label(selected).toLowerCase()})`}
                  trigger={
                    <Button variant="outline" size="sm">
                      <CoffeeIcon aria-hidden="true" /> Log a brew
                    </Button>
                  }
                  onLog={async (brew, photo) => {
                    await logIterationBrew(selected.id, brew, photo)
                    onChanged()
                    return null
                  }}
                />
                {isOwner && selected.branchId === branch.id && (
                  <PublishPanel
                    iteration={selected}
                    defaultName={branch.title}
                    defaultDescription={branch.description}
                    onChanged={onChanged}
                  />
                )}
                <Button asChild size="sm">
                  <Link to={`/remix/${selected.id}`}>
                    {isOwner && selected.branchId === branch.id
                      ? 'Edit this recipe'
                      : 'Remix this iteration'}
                  </Link>
                </Button>
              </div>
            </div>
            <PublishedLinks iteration={selected} />
            <RecipeView recipe={selected.recipe} />

            <div className="flex flex-col gap-2">
              {history.length > 1 && (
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
              )}
              {base && (
                <Comparison
                  // A fresh comparison starts on the short list of changes.
                  key={`${base.id}:${selected.id}`}
                  before={base.recipe}
                  after={selected.recipe}
                  beforeLabel={label(base)}
                  afterLabel={label(selected)}
                />
              )}
              <p className="text-sm">
                <Link to={`/compare?a=${selected.id}`} className="underline">
                  Compare with another recipe
                </Link>
              </p>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="font-medium">Brews of this recipe</h3>
        {brews.status === 'ready' && (
          <BrewList
            brews={brews.data}
            hide="recipe"
            empty="Nobody has logged a brew of this recipe yet."
            onChanged={onChanged}
          />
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
                  {fork.ownerId ? (
                    <Link to={`/users/${fork.ownerId}`} className="underline">
                      by {fork.ownerName}
                    </Link>
                  ) : (
                    'from xBloom'
                  )}{' '}
                  · {fork.iterationCount}{' '}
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

/** Lets the owner rename the branch and fill in the coffee details. */
function EditDetails({
  branch,
  onChanged,
}: {
  branch: BranchDetail
  onChanged: () => void
}) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState(branch.title)
  const [description, setDescription] = useState(branch.description)
  const [photo, setPhoto] = useState<string | null>(branch.photoUrl)
  const [coffee, setCoffee] = useState<CoffeeDetails>({
    name: branch.coffee.name,
    roaster: branch.coffee.roaster,
    roasterRegion: branch.coffee.roasterRegion,
    origin: branch.coffee.origin,
    process: branch.coffee.process,
    varietal: branch.coffee.varietal,
    roast: branch.coffee.roast,
    pageUrl: branch.coffee.pageUrl,
  })
  const [brewableId, setBrewableId] = useState(branch.brewableId)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="self-start">
          Edit details
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Recipe details</DialogTitle>
          <DialogDescription>
            Name your recipe and say what the coffee is, who roasted it and
            where it was grown.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={async (event) => {
            event.preventDefault()
            setBusy(true)
            setFailed(false)
            try {
              await updateBranch(branch.id, {
                title,
                description,
                coffee,
                // Without a chosen coffee, it follows the coffee's name.
                ...(brewableId ? { brewableId } : {}),
              })
              // A data URL is a newly chosen photo; null means it was removed.
              if (photo?.startsWith('data:')) {
                await uploadBranchPhoto(branch.id, photo)
              } else if (photo === null && branch.photoUrl) {
                await removeBranchPhoto(branch.id)
              }
              setOpen(false)
              onChanged()
            } catch {
              setFailed(true)
            } finally {
              setBusy(false)
            }
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">Recipe name</span>
            <Input
              value={title}
              maxLength={120}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">Description</span>
            <Textarea
              value={description}
              maxLength={1000}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <CoffeeDetailsFields
            value={coffee}
            onChange={setCoffee}
            photo={photo}
            onPhoto={setPhoto}
            brewableId={brewableId}
            onBrewableId={setBrewableId}
            tea={branch.iterations.at(-1)?.recipe.cupType === 'tea'}
          />
          {failed && (
            <p role="alert" className="text-destructive text-sm">
              Saving failed. Please try again.
            </p>
          )}
          <Button type="submit" disabled={busy || !title.trim()}>
            {busy ? 'Saving…' : 'Save details'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Heart for one exact iteration, with how many people have favourited it. */
function FavouriteIterationButton({ iteration }: { iteration: Iteration }) {
  const { user, favouriteIterations, toggleIterationFavourite } = useSession()
  const [busy, setBusy] = useState(false)
  // Changes made here since the page loaded, per iteration.
  const [changes, setChanges] = useState<Record<string, number>>({})
  const favourite = favouriteIterations.has(iteration.id)
  const count = Math.max(0, iteration.favourites + (changes[iteration.id] ?? 0))

  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={busy}
      aria-pressed={favourite}
      aria-label={
        favourite
          ? 'Remove this iteration from favourites'
          : 'Add this iteration to favourites'
      }
      className="gap-1.5 px-2 tabular-nums"
      onClick={async () => {
        if (!user) {
          window.location.assign(signInUrl())
          return
        }
        setBusy(true)
        try {
          await toggleIterationFavourite(iteration.id)
          setChanges((current) => ({
            ...current,
            [iteration.id]: (current[iteration.id] ?? 0) + (favourite ? -1 : 1),
          }))
        } catch {
          // Left as it was; the button state shows nothing changed.
        } finally {
          setBusy(false)
        }
      }}
    >
      <Heart
        aria-hidden="true"
        className={favourite ? 'fill-rose-500 text-rose-500' : undefined}
      />
      <span data-testid="iteration-favourite-count">{count}</span>
    </Button>
  )
}
