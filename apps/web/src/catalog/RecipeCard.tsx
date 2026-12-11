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

export function RecipeCard({ entry }: { entry: CatalogEntry }) {
  const coffee = [
    entry.origins.join(', '),
    entry.processes.join(', '),
    entry.varietals.join(', '),
  ].filter(Boolean)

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
        {coffee.length > 0 && <p>{coffee.join(' · ')}</p>}
        {entry.flavors.length > 0 && (
          <p className="text-muted-foreground">{entry.flavors.join(', ')}</p>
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
