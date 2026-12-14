import { useState, type ComponentProps } from 'react'
import {
  Coffee,
  ExternalLink,
  Eye,
  GitBranch,
  GitCompareArrows,
  GitFork,
  Heart,
} from 'lucide-react'
import { Link } from 'react-router'
import {
  CUP_TYPE_LABELS,
  approximateCount,
  INGEST_FAILURE_MESSAGES,
  ingestFailureSchema,
  originTag,
  regionLabel,
  roastTag,
  MACHINE_LABELS,
  ROAST_LABELS,
  type CatalogEntry,
} from '@rebloomify/core'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { BrewDialog } from '@/brews/BrewDialog'
import { ApiError, logEntryBrew } from '@/lib/api'
import { signInUrl, useSession } from '@/session/SessionContext'

const PUBLISHER_BADGES = {
  official: 'Official',
  community: 'Community',
  rebloom: 'ReBloom',
} as const

const PUBLISHER_FILTERS = {
  official: 'Show only official xBloom recipes',
  community: 'Show only community recipes',
  rebloom: 'Show only coffees and teas made on ReBloomify',
} as const

interface Chip {
  /** The tag added to the filters when the chip is clicked. */
  tag: string
  label: string
}

function TagChips({
  tags,
  muted,
  onTag,
}: {
  tags: Chip[]
  muted?: boolean
  onTag?: (tag: string) => void
}) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {tags.map(({ tag, label }) => (
        <li key={tag}>
          <button
            type="button"
            disabled={!onTag}
            title={onTag ? `Show only recipes tagged ${tag}` : undefined}
            aria-label={onTag ? `Filter by ${tag}` : label}
            className={
              'hover:bg-accent rounded-md border px-1.5 py-0.5 text-xs ' +
              (muted ? 'text-muted-foreground border-dashed' : '')
            }
            onClick={() => onTag?.(tag)}
          >
            {label}
          </button>
        </li>
      ))}
    </ul>
  )
}

/**
 * A link to a page of the app. Pages that need an account go by way of
 * sign-in for a signed-out visitor, who then lands on the page.
 */
function PageLink({
  to,
  signIn,
  ...props
}: Omit<ComponentProps<'a'>, 'href'> & { to: string; signIn: boolean }) {
  if (signIn) return <a href={signInUrl(to)} {...props} />
  return <Link to={to} {...props} />
}

/** A badge that sets the matching filter dropdown when clicked. */
function FilterBadge({
  label,
  describe,
  variant = 'outline',
  onClick,
}: {
  label: string
  describe: string
  variant?: 'outline' | 'secondary'
  onClick?: (() => void) | undefined
}) {
  if (!onClick) return <Badge variant={variant}>{label}</Badge>
  return (
    <Badge asChild variant={variant}>
      <button
        type="button"
        title={describe}
        aria-label={describe}
        className="hover:bg-accent cursor-pointer"
        onClick={onClick}
      >
        {label}
      </button>
    </Badge>
  )
}

export function RecipeCard({
  entry,
  onTag,
  onFilter,
  compare,
}: {
  entry: CatalogEntry
  /** Called when a tag on the card is clicked, to filter by it. */
  onTag?: (tag: string) => void
  /** Called when a machine, brewer or published badge is clicked. */
  onFilter?: (key: 'machine' | 'cupType' | 'author', value: string) => void
  /**
   * Shows a Compare button for picking this recipe as one of two to
   * compare. The page holds the picks, since they outlast a search.
   */
  compare?: { picked: boolean; disabled: boolean; onToggle: () => void }
}) {
  const {
    user,
    favouriteIterations,
    favouriteEntry,
    toggleIterationFavourite,
  } = useSession()
  // The recipe this card stands for, once it is stored here: favouriting
  // from the card stores it, after which the card knows it too.
  const [storedHere, setStoredHere] = useState<string | null>(null)
  const recipeId = entry.iterationId ?? storedHere
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  // Where the brew just logged from this card can be seen.
  const [loggedBrew, setLoggedBrew] = useState<string | null>(null)
  const favourite = recipeId !== null && favouriteIterations.has(recipeId)
  // The count came with the page and already includes this visitor's
  // favourite if they had one; only changes made on this card adjust it.
  const [countChange, setCountChange] = useState(0)
  const favouriteCount = Math.max(0, entry.favourites + countChange)

  // Both actions need an account: signed-out visitors go to sign-in and
  // come back to the same page.
  const needsSignIn = () => {
    if (user) return false
    window.location.assign(signInUrl())
    return true
  }

  async function onFavourite() {
    if (needsSignIn()) return
    setBusy(true)
    setProblem(null)
    try {
      // A favourite is of a recipe: the one this card stands for, which
      // is stored first if nobody has kept it yet.
      if (recipeId) await toggleIterationFavourite(recipeId)
      else setStoredHere(await favouriteEntry(entry.id))
      setCountChange((change) => change + (favourite ? -1 : 1))
    } catch (error) {
      const reason = ingestFailureSchema.safeParse(
        error instanceof ApiError ? error.reason : null,
      )
      setProblem(
        reason.success
          ? INGEST_FAILURE_MESSAGES[reason.data]
          : 'Could not update favourites. Please try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  // Opening the editor or the recipe stores nothing; the recipe is
  // fetched for viewing and only kept if a remix is saved. One that is
  // already stored has a page of its own, with its history and brews,
  // which anyone can read.
  const remixTo = `/remix/entry/${entry.id}`
  const viewTo = entry.iterationId
    ? `/recipes/${entry.iterationId}`
    : `/recipes/entry/${entry.id}`
  const viewNeedsAccount = !entry.iterationId

  // Normalised regions and the roast are namespaced tags; everything else
  // filters as written. Raw origin text is kept unless a region already
  // says the same thing.
  const regionNames = new Set(
    entry.regions.map((region) => regionLabel(region).toLowerCase()),
  )
  const roast = roastTag(entry.roast)
  const plain = (tag: string): Chip => ({ tag, label: tag })
  const coffee: Chip[] = [
    ...entry.regions.map((region) => ({
      tag: originTag(region),
      label: regionLabel(region),
    })),
    ...entry.origins
      .filter((origin) => !regionNames.has(origin.toLowerCase()))
      .map(plain),
    ...entry.processes.map(plain),
    ...entry.varietals.map(plain),
    ...(roast && entry.roast !== null
      ? [{ tag: roast, label: `${ROAST_LABELS[entry.roast]} roast` }]
      : []),
  ]

  // Who published it: xBloom, someone on xBloom's hub, or someone here.
  const publisher = entry.brewableId
    ? 'rebloom'
    : entry.official
      ? 'official'
      : 'community'
  const iterations = `${entry.iterations} ${entry.iterations === 1 ? 'iteration' : 'iterations'}`

  return (
    <Card data-testid="recipe-card" className="flex flex-col">
      <CardHeader>
        <CardTitle className="text-base leading-snug">
          <PageLink
            to={viewTo}
            signIn={viewNeedsAccount && !user}
            className="underline-offset-4 hover:underline"
          >
            {entry.title}
          </PageLink>
        </CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-2">
          <span>
            by{' '}
            {entry.authorId ? (
              <Link
                to={`/users/${entry.authorId}`}
                data-testid="card-author"
                className="underline-offset-4 hover:underline"
              >
                {entry.author}
              </Link>
            ) : (
              entry.author
            )}
          </span>
          <FilterBadge
            variant="secondary"
            label={PUBLISHER_BADGES[publisher]}
            describe={PUBLISHER_FILTERS[publisher]}
            onClick={onFilter && (() => onFilter('author', publisher))}
          />
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3 text-sm">
        <div className="flex flex-wrap gap-1.5">
          {entry.machine && (
            <FilterBadge
              label={MACHINE_LABELS[entry.machine]}
              describe={`Show only ${MACHINE_LABELS[entry.machine]} recipes`}
              onClick={onFilter && (() => onFilter('machine', entry.machine!))}
            />
          )}
          {entry.cupType && (
            <FilterBadge
              label={CUP_TYPE_LABELS[entry.cupType]}
              describe={`Show only ${CUP_TYPE_LABELS[entry.cupType]} recipes`}
              onClick={onFilter && (() => onFilter('cupType', entry.cupType!))}
            />
          )}
        </div>
        {coffee.length > 0 && <TagChips tags={coffee} onTag={onTag} />}
        {entry.flavors.length > 0 && (
          <TagChips
            tags={entry.flavors.map((tag) => ({ tag, label: tag }))}
            muted
            onTag={onTag}
          />
        )}
      </CardContent>
      <CardFooter className="flex flex-col items-stretch gap-2">
        {problem && (
          <p role="alert" className="text-destructive text-xs">
            {problem}
          </p>
        )}
        {loggedBrew && (
          <p role="status" className="text-xs">
            Brew logged.{' '}
            <Link to={`/brews/${loggedBrew}`} className="underline">
              See your brew
            </Link>
          </p>
        )}
        {/* Looking: favourite, its recipes, compare and view. Then doing:
            remix, brew, and the way out to xBloom. Rows wrap on the
            narrowest phones instead of pushing the card wider. */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            aria-pressed={favourite}
            aria-label={
              favourite ? 'Remove from favourites' : 'Add to favourites'
            }
            title={`${favouriteCount} on ReBloomify`}
            className="gap-1 px-1.5 tabular-nums"
            onClick={onFavourite}
          >
            <Heart
              aria-hidden="true"
              className={favourite ? 'fill-rose-500 text-rose-500' : undefined}
            />
            <span data-testid="favourite-count">{favouriteCount}</span>
          </Button>
          {entry.iterationId ? (
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="gap-1 px-1.5 tabular-nums"
            >
              <Link
                to={
                  entry.brewableId
                    ? `/reblooms/${entry.brewableId}`
                    : `/recipes/${entry.iterationId}`
                }
                title={
                  entry.brewableId
                    ? 'See every recipe for it'
                    : "See this recipe's iterations and remixes"
                }
                aria-label={
                  entry.brewableId
                    ? `${iterations}: all recipes for ${entry.title}`
                    : `${iterations}: view history and remixes`
                }
              >
                <GitBranch aria-hidden="true" />
                {entry.iterations}
              </Link>
            </Button>
          ) : (
            // The recipe itself counts as one. There is nothing to open
            // until someone favourites, brews or iterates on it, which is
            // what stores it here.
            <Button
              variant="ghost"
              size="sm"
              disabled
              aria-label={`${iterations}, not stored here yet`}
              title="Not stored here yet: favourite, brew or remix it to keep it"
              className="gap-1 px-1.5 tabular-nums"
            >
              <GitBranch aria-hidden="true" />
              {entry.iterations}
            </Button>
          )}
          {compare && (
            <Button
              type="button"
              variant={compare.picked ? 'secondary' : 'outline'}
              size="sm"
              className="flex-1 gap-1.5 px-2"
              aria-pressed={compare.picked}
              aria-label={`Compare ${entry.title}`}
              title="Pick this recipe to compare with another"
              disabled={compare.disabled}
              onClick={compare.onToggle}
            >
              <GitCompareArrows aria-hidden="true" /> Compare
            </Button>
          )}
          <Button
            asChild
            variant="outline"
            size="sm"
            className="flex-1 gap-1.5 px-2"
          >
            <PageLink
              to={viewTo}
              signIn={viewNeedsAccount && !user}
              aria-label={`View ${entry.title}`}
              title="See the recipe's settings and pours"
            >
              <Eye aria-hidden="true" /> View
            </PageLink>
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            asChild
            variant="outline"
            size="sm"
            className="flex-1 gap-1.5"
          >
            <PageLink
              to={remixTo}
              signIn={!user}
              title="Start a recipe of your own from this one"
            >
              <GitFork aria-hidden="true" /> Remix
            </PageLink>
          </Button>
          <BrewDialog
            recipeName={entry.title}
            trigger={
              <Button
                variant="outline"
                size="sm"
                className="flex-1 gap-1.5"
                title="Log that you brewed this recipe"
              >
                <Coffee aria-hidden="true" /> Brew
              </Button>
            }
            onLog={async (brew, photo) => {
              const result = await logEntryBrew(entry.id, brew, photo)
              if (result.ok) {
                setLoggedBrew(result.brewId)
                return null
              }
              return result.reason === 'sign-in' || result.reason === 'unknown'
                ? 'The brew could not be saved. Please try again.'
                : INGEST_FAILURE_MESSAGES[result.reason]
            }}
          />
          {!entry.brewableId && (
            <Button asChild size="sm" className="flex-1">
              <a
                href={entry.shareUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open on xBloom"
                title="Open on xBloom (new window)"
              >
                xBloom <ExternalLink aria-hidden="true" />
              </a>
            </Button>
          )}
        </div>
        <p className="text-muted-foreground text-xs">
          {entry.brewableId ? (
            <span>Made on ReBloomify</span>
          ) : (
            <a
              href={entry.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline-offset-4 hover:underline"
            >
              via {entry.sourceName}
            </a>
          )}
          {entry.likes > 0 && (
            <span
              data-testid="source-likes"
              title={`Likes on ${entry.sourceName} as of ${new Date(entry.syncedAt).toLocaleDateString()}. Not live, and separate from ReBloomify favourites.`}
            >
              {' · '}
              {approximateCount(entry.likes)} likes there
            </span>
          )}
        </p>
      </CardFooter>
    </Card>
  )
}
