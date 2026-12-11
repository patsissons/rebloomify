import {
  CUP_TYPE_LABELS,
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

function TagChips({
  tags,
  muted,
  onTag,
}: {
  tags: string[]
  muted?: boolean
  onTag: (tag: string) => void
}) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {tags.map((tag) => (
        <li key={tag}>
          <button
            type="button"
            title={`Show only recipes tagged ${tag}`}
            aria-label={`Filter by ${tag}`}
            className={
              'hover:bg-accent rounded-md border px-1.5 py-0.5 text-xs ' +
              (muted ? 'text-muted-foreground border-dashed' : '')
            }
            onClick={() => onTag(tag)}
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
  onTag: (tag: string) => void
}) {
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
      <CardFooter className="flex items-center justify-between gap-3">
        <a
          href={entry.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-muted-foreground text-xs underline-offset-4 hover:underline"
        >
          via {entry.sourceName}
        </a>
        <Button asChild size="sm">
          <a href={entry.shareUrl} target="_blank" rel="noopener noreferrer">
            Open on xBloom
          </a>
        </Button>
      </CardFooter>
    </Card>
  )
}
