import { CroppedPhoto } from '@/photos/CroppedPhoto'
import { useState } from 'react'
import {
  Coffee as CoffeeIcon,
  GitCompareArrows,
  Heart,
  Pencil,
} from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import {
  brewableLabel,
  formatRating,
  formatRecipeCode,
  isPageUrl,
  isTea,
  iterationLabel,
  MUTATION_BLOCK_MESSAGES,
  recipeCodePath,
  ROAST_LABELS,
  type Iteration,
  type RecipeDetail,
} from '@rebloomify/core'
import { EditBrewable } from '@/brewables/EditBrewable'
import { ShareStack } from '@/share/ShareStack'
import { useCropPreview } from '@/photos/useCropPreview'
import { BrewDialog } from '@/brews/BrewDialog'
import { BrewList } from '@/brews/BrewList'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { fetchIterationBrews, fetchRecipe, logIterationBrew } from '@/lib/api'
import { useLoad } from '@/lib/useLoad'
import { Comparison } from '@/recipes/Comparison'
import { RecipeView } from '@/recipes/RecipeView'
import { signInUrl, useSession } from '@/session/SessionContext'
import { DeleteRecipe } from './DeleteRecipe'
import { PublishedLinks, PublishPanel } from './PublishPanel'

const formatDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })

/**
 * A recipe's own page. Every recipe is an iteration: the page shows its
 * settings, the coffee it is for, the recipes it descends from and the
 * ones based on it.
 */
export function RecipePage() {
  const { iterationId = '' } = useParams()
  // Bumped to reload after a change made on this page.
  const [version, setVersion] = useState(0)
  const recipe = useLoad(
    `recipe:${iterationId}`,
    (signal) => fetchRecipe(iterationId, signal),
    version,
  )
  if (recipe.status === 'loading') return <p>Loading…</p>
  if (recipe.status === 'error') {
    return <p role="alert">That recipe could not be found.</p>
  }
  return (
    <RecipeDetailView
      key={recipe.data.iteration.id}
      detail={recipe.data}
      onChanged={() => setVersion((current) => current + 1)}
    />
  )
}

function RecipeDetailView({
  detail,
  onChanged,
}: {
  detail: RecipeDetail
  onChanged: () => void
}) {
  const { user } = useSession()
  const navigate = useNavigate()
  const { iteration, brewable, lineage, children } = detail
  const isOwner = user !== null && iteration.ownerId === user.id
  const tea = isTea(iteration.recipe)
  const what = tea ? 'tea' : 'coffee'
  useCropPreview(brewable, user !== null && detail.brewableEditBlock === null)
  // Reloaded whenever the recipe is (a brew logged or removed bumps both).
  const brews = useLoad(
    `recipe-brews:${iteration.id}:${iteration.brews}`,
    (signal) => fetchIterationBrews(iteration.id, signal),
  )
  // What this recipe can be compared against: the ones it descends from.
  const ancestors = lineage.filter((item) => item.id !== iteration.id)
  const [baseId, setBaseId] = useState<string | null>(iteration.baseId ?? null)
  const base = ancestors.find((item) => item.id === baseId) ?? null

  /** "Original" for the root, then numbered down the lineage. */
  const place = (item: Iteration) => {
    const index = lineage.findIndex((other) => other.id === item.id)
    return index <= 0 ? 'Original recipe' : `Iteration ${index + 1}`
  }
  const label = (item: Iteration) =>
    item.name.trim() ? `${place(item)}: ${item.name.trim()}` : place(item)
  const about = [
    brewable.origin,
    brewable.process,
    brewable.varietal,
    brewable.roast === null ? null : `${ROAST_LABELS[brewable.roast]} roast`,
    brewable.flavor,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <section aria-label="Recipe" className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <p className="text-sm">
          <Link
            to={`/reblooms/${brewable.id}`}
            data-testid="coffee-link"
            className="underline-offset-4 hover:underline"
          >
            {brewableLabel(brewable)}
          </Link>
        </p>
        <h2 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
          {iterationLabel(iteration)}
          {iteration.baseId === null && (
            <Badge variant="outline">First recipe for this {what}</Badge>
          )}
        </h2>
        {iteration.code && (
          <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 text-sm">
            <span>
              Code{' '}
              <span
                data-testid="recipe-code"
                className="text-foreground font-mono font-medium tracking-wider"
              >
                {formatRecipeCode(iteration.code)}
              </span>
            </span>
            <ShareStack
              url={`${window.location.origin}${recipeCodePath(iteration.code)}`}
              label="this recipe"
              title={`${iterationLabel(iteration)} for ${brewableLabel(brewable)}`}
            />
          </div>
        )}
        <p className="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
          <span data-testid="iteration-author">
            by{' '}
            {iteration.ownerId && !iteration.imported ? (
              <Link to={`/users/${iteration.ownerId}`} className="underline">
                {iteration.authorName}
              </Link>
            ) : (
              iteration.authorName
            )}{' '}
            · {formatDate(iteration.createdAt)}
          </span>
          {iteration.imported && (
            <Badge variant="secondary">As published on xBloom</Badge>
          )}
          {iteration.sourceUrl && (
            <a
              href={iteration.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              View source
            </a>
          )}
        </p>
        {brewable.photoUrl && (
          <CroppedPhoto
            data-testid="recipe-photo"
            src={brewable.photoUrl}
            crop={brewable.photoCrop}
            alt={`The ${what} bag for ${brewable.name}`}
            className="rounded-xl border"
          />
        )}
        {iteration.message && (
          <p
            data-testid="description"
            className="max-w-prose whitespace-pre-line"
          >
            {iteration.message}
          </p>
        )}
        {(brewable.roaster || brewable.roasterRegion) && (
          <p data-testid="roaster" className="text-sm">
            {tea ? 'From' : 'Roasted by'}{' '}
            {brewable.roaster ??
              (tea ? 'an unnamed producer' : 'an unnamed roaster')}
            {brewable.roasterRegion ? ` · ${brewable.roasterRegion}` : ''}
          </p>
        )}
        {about && <p className="text-muted-foreground text-sm">{about}</p>}
        {brewable.pageUrl && isPageUrl(brewable.pageUrl) && (
          <p className="text-sm">
            <a
              href={brewable.pageUrl}
              data-testid="roaster-page"
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="underline"
            >
              {brewable.roaster ? `${brewable.roaster}’s` : 'The roaster’s'}{' '}
              page for it
            </a>
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <FavouriteIterationButton iteration={iteration} />
          <BrewDialog
            recipeName={`${iterationLabel(iteration)} for ${brewableLabel(brewable)}`}
            trigger={
              <Button variant="outline" size="sm">
                <CoffeeIcon aria-hidden="true" /> Log a brew
              </Button>
            }
            onLog={async (brew, photo) => {
              await logIterationBrew(iteration.id, brew, photo)
              onChanged()
              return null
            }}
          />
          {/* A recipe that came from xBloom is already there. */}
          {isOwner && !iteration.imported && (
            <PublishPanel
              iteration={iteration}
              defaultName={iteration.name || brewable.name}
              defaultDescription={iteration.message}
              onChanged={onChanged}
            />
          )}
          <Button asChild size="sm">
            <Link to={`/remix/${iteration.id}`}>Iterate on this recipe</Link>
          </Button>
          {isOwner && detail.editBlock === null && (
            <Button asChild variant="outline" size="sm">
              <Link to={`/edit/${iteration.id}`}>
                <Pencil aria-hidden="true" /> Edit
              </Link>
            </Button>
          )}
          {user && detail.brewableEditBlock === null && (
            <EditBrewable
              brewable={brewable}
              buttonLabel={`Edit ${what}`}
              onChanged={onChanged}
              onMerged={(intoId) => navigate(`/reblooms/${intoId}`)}
            />
          )}
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <Link
              to={`/compare?a=${iteration.id}`}
              title="Compare this recipe with another"
            >
              <GitCompareArrows aria-hidden="true" /> Compare
            </Link>
          </Button>
          {isOwner && detail.deleteBlock === null && (
            <DeleteRecipe detail={detail} />
          )}
        </div>
        {isOwner && detail.editBlock && (
          <p
            data-testid="locked-note"
            className="text-muted-foreground text-sm"
          >
            This recipe can no longer be changed
            {detail.deleteBlock ? ' or deleted' : ''}.{' '}
            {MUTATION_BLOCK_MESSAGES[detail.editBlock]}
          </p>
        )}
      </header>

      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <ol aria-label="Lineage" className="flex flex-col gap-2">
          {[...lineage].reverse().map((item) => {
            const current = item.id === iteration.id
            const content = (
              <>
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
              </>
            )
            const box = 'block w-full rounded-lg border p-3 text-left text-sm '
            return (
              <li key={item.id}>
                {current ? (
                  <div
                    aria-current="true"
                    className={`${box}border-primary bg-accent`}
                  >
                    {content}
                  </div>
                ) : (
                  <Link
                    to={`/recipes/${item.id}`}
                    className={`${box}hover:bg-accent`}
                  >
                    {content}
                  </Link>
                )}
              </li>
            )
          })}
        </ol>

        <div className="flex min-w-0 flex-col gap-5">
          <PublishedLinks iteration={iteration} />
          <RecipeView recipe={iteration.recipe} />

          <div className="flex flex-col gap-2">
            {ancestors.length > 0 && (
              <label className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">Compare with</span>
                <select
                  className="border-input bg-background h-9 max-w-full rounded-md border px-2"
                  value={base?.id ?? ''}
                  onChange={(event) => setBaseId(event.target.value || null)}
                >
                  <option value="">Nothing</option>
                  {ancestors.map((item) => (
                    <option key={item.id} value={item.id}>
                      {label(item)} ({item.authorName})
                    </option>
                  ))}
                </select>
              </label>
            )}
            {base && (
              <Comparison
                // A fresh comparison starts on the short list of changes.
                key={`${base.id}:${iteration.id}`}
                before={base.recipe}
                after={iteration.recipe}
                beforeLabel={label(base)}
                afterLabel={label(iteration)}
              />
            )}
          </div>
        </div>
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

      {children.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="font-medium">Recipes based on this one</h3>
          <ul
            aria-label="Based on this"
            className="flex flex-col gap-1 text-sm"
          >
            {children.map((child) => (
              <li key={child.id}>
                <Link to={`/recipes/${child.id}`} className="underline">
                  {iterationLabel(child)}
                </Link>{' '}
                <span className="text-muted-foreground">
                  {child.ownerId && !child.imported ? (
                    <Link to={`/users/${child.ownerId}`} className="underline">
                      by {child.authorName}
                    </Link>
                  ) : (
                    `by ${child.authorName}`
                  )}
                  {child.brews > 0 &&
                    ` · ${child.brews} ${child.brews === 1 ? 'brew' : 'brews'}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

/** Heart for one exact iteration, with how many people have favourited it. */
function FavouriteIterationButton({ iteration }: { iteration: Iteration }) {
  const { user, favouriteIterations, toggleIterationFavourite } = useSession()
  const [busy, setBusy] = useState(false)
  // Changes made here since the page loaded.
  const [change, setChange] = useState(0)
  const favourite = favouriteIterations.has(iteration.id)
  const count = Math.max(0, iteration.favourites + change)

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
          setChange((current) => current + (favourite ? -1 : 1))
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
