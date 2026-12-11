import { useState } from 'react'
import { Heart } from 'lucide-react'
import { useNavigate } from 'react-router'
import {
  CUP_TYPE_LABELS,
  INGEST_FAILURE_MESSAGES,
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
import { startRemix } from '@/lib/api'
import { signInUrl, useSession } from '@/session/SessionContext'

function TagChips({
  tags,
  muted,
  onTag,
}: {
  tags: string[]
  muted?: boolean
  onTag?: (tag: string) => void
}) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {tags.map((tag) => (
        <li key={tag}>
          <button
            type="button"
            disabled={!onTag}
            title={onTag ? `Show only recipes tagged ${tag}` : undefined}
            aria-label={onTag ? `Filter by ${tag}` : tag}
            className={
              'hover:bg-accent rounded-md border px-1.5 py-0.5 text-xs ' +
              (muted ? 'text-muted-foreground border-dashed' : '')
            }
            onClick={() => onTag?.(tag)}
          >
            {tag}
          </button>
        </li>
      ))}
    </ul>
  )
}

export function RecipeCard({
  entry,
  onTag,
}: {
  entry: CatalogEntry
  /** Called when a tag on the card is clicked, to filter by it. */
  onTag?: (tag: string) => void
}) {
  const { user, favourites, toggleFavourite } = useSession()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const favourite = favourites.has(entry.id)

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
      await toggleFavourite(entry.id)
    } catch {
      setProblem('Could not update favourites. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  async function onRemix() {
    if (needsSignIn()) return
    setBusy(true)
    setProblem(null)
    const result = await startRemix(entry.id)
    if (result.ok) {
      await navigate(`/remix/${result.iterationId}`)
      return
    }
    setBusy(false)
    setProblem(
      result.reason === 'sign-in' || result.reason === 'unknown'
        ? 'This recipe could not be loaded. Please try again.'
        : INGEST_FAILURE_MESSAGES[result.reason],
    )
  }

  const coffee = [...entry.origins, ...entry.processes, ...entry.varietals]

  return (
    <Card data-testid="recipe-card" className="flex flex-col">
      <CardHeader>
        <CardTitle className="text-base leading-snug">{entry.title}</CardTitle>
        <CardDescription>
          by {entry.author}
          {entry.official && (
            <Badge variant="secondary" className="ml-2">
              Official
            </Badge>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3 text-sm">
        <div className="flex flex-wrap gap-1.5">
          {entry.machine && (
            <Badge variant="outline">{MACHINE_LABELS[entry.machine]}</Badge>
          )}
          {entry.cupType && (
            <Badge variant="outline">{CUP_TYPE_LABELS[entry.cupType]}</Badge>
          )}
          {entry.roast !== null && ROAST_LABELS[entry.roast] && (
            <Badge variant="outline">{ROAST_LABELS[entry.roast]} roast</Badge>
          )}
        </div>
        {coffee.length > 0 && <TagChips tags={coffee} onTag={onTag} />}
        {entry.flavors.length > 0 && (
          <TagChips tags={entry.flavors} muted onTag={onTag} />
        )}
      </CardContent>
      <CardFooter className="flex flex-col items-stretch gap-2">
        {problem && (
          <p role="alert" className="text-destructive text-xs">
            {problem}
          </p>
        )}
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            disabled={busy}
            aria-pressed={favourite}
            aria-label={
              favourite ? 'Remove from favourites' : 'Add to favourites'
            }
            onClick={onFavourite}
          >
            <Heart
              aria-hidden="true"
              className={favourite ? 'fill-rose-500 text-rose-500' : undefined}
            />
          </Button>
          <Button variant="outline" size="sm" disabled={busy} onClick={onRemix}>
            Remix
          </Button>
          <Button asChild size="sm" className="ml-auto">
            <a href={entry.shareUrl} target="_blank" rel="noopener noreferrer">
              Open on xBloom
            </a>
          </Button>
        </div>
        <a
          href={entry.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-muted-foreground text-xs underline-offset-4 hover:underline"
        >
          via {entry.sourceName}
        </a>
      </CardFooter>
    </Card>
  )
}
