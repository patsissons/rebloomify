import { useState } from 'react'
import { Coffee, GitFork, Heart, MessageCircle, Trash2 } from 'lucide-react'
import { Link } from 'react-router'
import type { Brew } from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { deleteBrew, logIterationBrew, setBrewLike } from '@/lib/api'
import { signInUrl, useSession } from '@/session/SessionContext'
import { BrewDialog } from './BrewDialog'
import { Stars } from './Stars'

export const formatDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? '' : 's'}`

/** A small round picture of a person; their initial when they have none. */
export function Avatar({
  name,
  picture,
}: {
  name: string
  picture: string | null
}) {
  return picture ? (
    <img
      src={picture}
      alt=""
      className="size-8 shrink-0 rounded-full"
      referrerPolicy="no-referrer"
    />
  ) : (
    <span
      aria-hidden="true"
      className="bg-muted text-muted-foreground flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-medium"
    >
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  )
}

/** The like button: a heart with the count; signs in first when needed. */
function LikeButton({ brew }: { brew: Brew }) {
  const { user } = useSession()
  // Shown at once; put back if the server refuses.
  const [state, setState] = useState({ liked: brew.liked, likes: brew.likes })
  const [busy, setBusy] = useState(false)
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-pressed={state.liked}
      aria-label={
        (state.liked ? 'Unlike this brew' : 'Like this brew') +
        `, ${plural(state.likes, 'like')}`
      }
      disabled={busy}
      onClick={async () => {
        if (!user) {
          window.location.assign(signInUrl())
          return
        }
        const before = state
        const liked = !before.liked
        setState({ liked, likes: before.likes + (liked ? 1 : -1) })
        setBusy(true)
        await setBrewLike(brew.id, liked).catch(() => setState(before))
        setBusy(false)
      }}
    >
      <Heart
        aria-hidden="true"
        className={state.liked ? 'fill-rose-500 text-rose-500' : ''}
      />
      <span data-testid="like-count">{state.likes}</span>
    </Button>
  )
}

/**
 * One brew as a post: who brewed which iteration of which recipe, how it
 * went, a photo, and what people can do with it (like, comment, brew it
 * themselves, remix it).
 */
export function BrewPost({
  brew,
  hide,
  onChanged,
  onRemoved,
}: {
  brew: Brew
  /** `person` on a profile, `recipe` on a recipe's own page. */
  hide?: 'person' | 'recipe' | undefined
  /** Called after a brew is logged from this post. */
  onChanged?: (() => void) | undefined
  /** When given, the brewer can remove their brew; called afterwards. */
  onRemoved?: (() => void) | undefined
}) {
  const { user } = useSession()
  const [removing, setRemoving] = useState(false)
  return (
    <article
      data-testid="brew"
      className="flex flex-col gap-2 rounded-lg border p-3 text-sm"
    >
      <div className="flex items-start gap-3">
        {hide !== 'person' && (
          <Avatar name={brew.userName} picture={brew.userPicture} />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {hide !== 'person' && (
              <Link
                to={`/users/${brew.userId}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {brew.userName}
              </Link>
            )}
            {hide !== 'recipe' ? (
              <Link
                to={`/branches/${brew.branchId}?iteration=${brew.iterationId}`}
                className={
                  'underline-offset-4 hover:underline ' +
                  (hide === 'person' ? 'font-medium' : '')
                }
              >
                {brew.branchTitle}: iteration {brew.number}
              </Link>
            ) : (
              <span>Iteration {brew.number}</span>
            )}
            {brew.rating !== null && <Stars rating={brew.rating} />}
            <Link
              to={`/brews/${brew.id}`}
              className="text-muted-foreground underline-offset-4 hover:underline"
            >
              {formatDate(brew.brewedAt)}
            </Link>
          </p>
          <p data-testid="brew-stats" className="text-muted-foreground">
            {brew.brewableId && hide !== 'recipe' && (
              <>
                <Link
                  to={`/reblooms/${brew.brewableId}`}
                  className="underline-offset-4 hover:underline"
                >
                  {brew.brewableLabel}
                </Link>
                {' · '}
              </>
            )}
            {brew.headline}
          </p>
          {brew.notes && <p className="whitespace-pre-line">{brew.notes}</p>}
        </div>
        {onRemoved && user?.id === brew.userId && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Remove this brew"
            title="Remove this brew"
            disabled={removing}
            onClick={async () => {
              setRemoving(true)
              await deleteBrew(brew.id).catch(() => {})
              setRemoving(false)
              onRemoved()
            }}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        )}
      </div>
      {brew.photoUrl && (
        <img
          src={brew.photoUrl}
          alt={`${brew.userName}’s photo of this brew`}
          loading="lazy"
          className="max-h-96 self-start rounded-md object-contain"
        />
      )}
      <div className="flex flex-wrap items-center gap-1">
        <LikeButton brew={brew} />
        <Button asChild variant="ghost" size="sm">
          <Link
            to={`/brews/${brew.id}`}
            aria-label={plural(brew.comments, 'comment')}
          >
            <MessageCircle aria-hidden="true" /> {brew.comments}
          </Link>
        </Button>
        {hide !== 'recipe' && (
          <>
            <BrewDialog
              recipeName={`${brew.branchTitle} (iteration ${brew.number})`}
              trigger={
                <Button
                  variant="ghost"
                  size="sm"
                  title="Log that you brewed this too"
                >
                  <Coffee aria-hidden="true" /> Brew this
                </Button>
              }
              onLog={async (mine, photo) => {
                await logIterationBrew(brew.iterationId, mine, photo)
                onChanged?.()
                return null
              }}
            />
            <Button asChild variant="ghost" size="sm">
              <Link
                to={`/remix/${brew.iterationId}`}
                title="Make your own version of this recipe"
              >
                <GitFork aria-hidden="true" /> Remix this
              </Link>
            </Button>
          </>
        )}
      </div>
    </article>
  )
}

/**
 * A list of brews, newest first. Each says who brewed which iteration of
 * which recipe; leave out whichever the page already makes obvious.
 */
export function BrewList({
  brews,
  hide,
  empty,
  onChanged,
}: {
  brews: Brew[]
  /** `person` on a profile, `recipe` on a recipe's own page. */
  hide?: 'person' | 'recipe'
  /** What to say when there are no brews. */
  empty: string
  /**
   * Called after the viewer logs or removes a brew here. When given, the
   * viewer can remove their own brews.
   */
  onChanged?: () => void
}) {
  if (brews.length === 0) {
    return <p className="text-muted-foreground text-sm">{empty}</p>
  }
  return (
    <ul aria-label="Brews" className="flex flex-col gap-2">
      {brews.map((brew) => (
        <li key={brew.id}>
          <BrewPost
            brew={brew}
            hide={hide}
            onChanged={onChanged}
            onRemoved={onChanged}
          />
        </li>
      ))}
    </ul>
  )
}
