import { CroppedPhoto } from '@/photos/CroppedPhoto'
import { useCropPreview } from '@/photos/useCropPreview'
import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import {
  isPageUrl,
  describeBrewableChange,
  formatRating,
  MUTATION_BLOCK_MESSAGES,
  type Brewable,
  ROAST_LABELS,
} from '@rebloomify/core'
import { refusalMessage } from '@/recipes/DeleteRecipe'
import { RecipeList } from '@/recipes/RecipeList'
import { BrewList } from '@/brews/BrewList'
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
import { deleteBrewable, fetchBrewable, type MutationRefusal } from '@/lib/api'
import { useLoad } from '@/lib/useLoad'
import { useSession } from '@/session/SessionContext'
import { brewableFacts } from './BrewableSearch'
import { EditBrewable } from './EditBrewable'
import { MergeBrewable } from './MergeBrewable'

/** One coffee: what it is, every recipe made for it, and recent brews. */
export function BrewablePage() {
  const { brewableId = '' } = useParams()
  const { user } = useSession()
  const navigate = useNavigate()
  const [version, setVersion] = useState(0)
  const loaded = useLoad(
    `brewable:${brewableId}`,
    (signal) => fetchBrewable(brewableId, signal),
    version,
  )
  // A coffee that was merged into another answers with that one: move to
  // its address so the page and its links agree.
  const actualId = loaded.status === 'ready' ? loaded.data.brewable.id : null
  useEffect(() => {
    if (actualId && actualId !== brewableId) {
      navigate(`/reblooms/${actualId}`, { replace: true })
    }
  }, [actualId, brewableId, navigate])
  const ready = loaded.status === 'ready' ? loaded.data : null
  useCropPreview(
    ready?.brewable ?? null,
    user !== null && ready?.editBlock === null,
  )
  if (loaded.status === 'loading') return <p>Loading…</p>
  if (loaded.status === 'error') {
    return <p role="alert">That coffee could not be found.</p>
  }
  const {
    brewable,
    iterations,
    brews,
    changes,
    stats,
    editBlock,
    deleteBlock,
  } = loaded.data
  const isOwner = user !== null && brewable.createdBy === user.id
  const what = brewable.kind === 'tea' ? 'tea' : 'coffee'
  const rated = stats.ratings.reduce((sum, count) => sum + count, 0)
  const facts = [
    brewableFacts(brewable),
    brewable.roast !== null && ROAST_LABELS[brewable.roast]
      ? `${ROAST_LABELS[brewable.roast]} roast`
      : '',
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <p className="text-muted-foreground text-sm">
          <Link to="/" className="underline-offset-4 hover:underline">
            Catalogue
          </Link>
        </p>
        <h2 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
          {brewable.name}
          {brewable.kind === 'tea' && <Badge variant="secondary">Tea</Badge>}
        </h2>
        {(brewable.roaster || brewable.roasterRegion) && (
          <p className="text-sm">
            {brewable.kind === 'tea' ? 'From' : 'Roasted by'}{' '}
            {brewable.roaster ??
              (brewable.kind === 'tea'
                ? 'an unnamed producer'
                : 'an unnamed roaster')}
            {brewable.roasterRegion ? ` · ${brewable.roasterRegion}` : ''}
          </p>
        )}
        {facts && <p className="text-muted-foreground text-sm">{facts}</p>}
        {brewable.flavor && (
          <p className="text-muted-foreground text-sm">{brewable.flavor}</p>
        )}
        {brewable.photoUrl && (
          <CroppedPhoto
            data-testid="brewable-photo"
            src={brewable.photoUrl}
            crop={brewable.photoCrop}
            alt={`The ${what} bag for ${brewable.name}`}
            className="rounded-xl border"
          />
        )}
        {brewable.pageUrl && isPageUrl(brewable.pageUrl) && (
          <p className="text-sm">
            <a
              href={brewable.pageUrl}
              data-testid="brewable-page"
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="underline"
            >
              {brewable.roaster ? `${brewable.roaster}’s` : 'The roaster’s'}{' '}
              page for it
            </a>
          </p>
        )}
        {brewable.createdBy && (
          <p data-testid="brewable-added-by" className="text-sm">
            {brewable.imported ? 'From xBloom, added by' : 'Owned by'}{' '}
            <Link
              to={`/users/${brewable.createdBy}`}
              className="underline-offset-4 hover:underline"
            >
              {brewable.createdByName ?? 'someone'}
            </Link>
          </p>
        )}
        <p data-testid="brewable-stats" className="text-sm">
          {brewable.recipes} {brewable.recipes === 1 ? 'recipe' : 'recipes'} ·{' '}
          {brewable.brews} {brewable.brews === 1 ? 'brew' : 'brews'}
          {brewable.rating !== null &&
            ` · rated ${formatRating(brewable.rating)} of 5`}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm">
            <Link to={`/new?brewable=${brewable.id}`}>
              <Plus aria-hidden="true" /> New recipe for this{' '}
              {brewable.kind === 'tea' ? 'tea' : 'coffee'}
            </Link>
          </Button>
          {user && editBlock === null && (
            <EditBrewable
              brewable={brewable}
              onChanged={() => setVersion((current) => current + 1)}
              onMerged={(intoId) => navigate(`/reblooms/${intoId}`)}
            />
          )}
          {user && (
            <MergeBrewable
              brewable={brewable}
              viewerId={user.id}
              onMerged={(intoId) => navigate(`/reblooms/${intoId}`)}
            />
          )}
          {user && deleteBlock === null && (
            <DeleteBrewable
              brewable={brewable}
              onDeleted={() => navigate('/me')}
            />
          )}
        </div>
        {isOwner && (editBlock || deleteBlock) && (
          <p
            data-testid="brewable-locked"
            className="text-muted-foreground text-sm"
          >
            {editBlock === 'imported'
              ? `This ${what} came from xBloom, so its details are kept as published there.`
              : ''}
            {deleteBlock
              ? ` It can no longer be deleted: ${MUTATION_BLOCK_MESSAGES[deleteBlock]}`
              : ''}
          </p>
        )}
      </header>
      {brewable.brews > 0 && (
        <section
          aria-label="Brewing in numbers"
          className="flex flex-col gap-3"
        >
          <h3 className="text-lg font-semibold tracking-tight">
            Brewing in numbers
          </h3>
          <p data-testid="brewable-brewers" className="text-sm">
            Brewed {brewable.brews === 1 ? 'once' : `${brewable.brews} times`}{' '}
            by {stats.brewers === 1 ? '1 person' : `${stats.brewers} people`}
            {rated > 0 && ` · ${rated} rated`}
          </p>
          {rated > 0 && (
            <ol
              aria-label="Ratings"
              className="flex max-w-sm flex-col gap-1 text-sm"
            >
              {[5, 4, 3, 2, 1].map((score) => {
                const count = stats.ratings[score - 1] ?? 0
                return (
                  <li
                    key={score}
                    aria-label={`${score} out of 5: ${count}`}
                    className="flex items-center gap-2"
                  >
                    <span className="w-3 text-right">{score}</span>
                    <span className="bg-muted h-2 flex-1 overflow-hidden rounded-full">
                      <span
                        className="block h-full rounded-full bg-amber-500"
                        style={{ width: `${(count / rated) * 100}%` }}
                      />
                    </span>
                    <span className="text-muted-foreground w-6">{count}</span>
                  </li>
                )
              })}
            </ol>
          )}
        </section>
      )}
      <section aria-label="Recipes" className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold tracking-tight">Recipes</h3>
        <RecipeList recipes={iterations} showCoffee={false} />
      </section>
      <section aria-label="Recent brews" className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold tracking-tight">Recent brews</h3>
        <BrewList brews={brews} empty="Nobody has logged a brew yet." />
      </section>
      {changes.length > 0 && (
        <section aria-label="Changes" className="flex flex-col gap-2">
          <h3 className="text-lg font-semibold tracking-tight">Changes</h3>
          <ul className="text-muted-foreground flex flex-col gap-1 text-sm">
            {changes.map((change) => (
              <li key={change.id} data-testid="brewable-change">
                {describeBrewableChange(change)} ·{' '}
                {new Date(change.createdAt).toLocaleDateString(undefined, {
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                })}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

/**
 * Delete your own coffee or tea with every recipe for it, after
 * confirming. Possible while every recipe and brew of it is yours.
 */
function DeleteBrewable({
  brewable,
  onDeleted,
}: {
  brewable: Brewable
  onDeleted: () => void
}) {
  const what = brewable.kind === 'tea' ? 'tea' : 'coffee'
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<MutationRefusal | null>(null)
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setRefusal(null)
        setOpen(next)
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Trash2 aria-hidden="true" /> Delete this {what}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete this {what}?</DialogTitle>
          <DialogDescription>
            “{brewable.name}”, its photo,{' '}
            {brewable.recipes === 1
              ? 'its recipe'
              : `all ${brewable.recipes} of its recipes`}{' '}
            and your brews of them will be removed for good.
          </DialogDescription>
        </DialogHeader>
        {refusal && (
          <p role="alert" className="text-destructive text-sm">
            It cannot be deleted. {refusalMessage(refusal)}
          </p>
        )}
        <div className="flex gap-2">
          <Button
            variant="destructive"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setRefusal(null)
              const result = await deleteBrewable(brewable.id)
              setBusy(false)
              if (!result.ok) {
                setRefusal(result.reason)
                return
              }
              setOpen(false)
              onDeleted()
            }}
          >
            {busy ? 'Deleting…' : `Delete ${what}`}
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => setOpen(false)}
          >
            Keep it
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
