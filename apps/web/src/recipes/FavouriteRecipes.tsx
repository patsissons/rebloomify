import { iterationLabel, type FavouriteIteration } from '@rebloomify/core'
import { Link } from 'react-router'

/** A person's favourite recipes, each linking to the recipe's page. */
export function FavouriteRecipes({
  recipes,
  empty,
}: {
  recipes: FavouriteIteration[]
  /** What to say when there are none. */
  empty: string
}) {
  if (recipes.length === 0) {
    return <p className="text-muted-foreground text-sm">{empty}</p>
  }
  return (
    <ul className="flex flex-col gap-2">
      {recipes.map((item) => (
        <li
          key={item.iterationId}
          data-testid="favourite-recipe"
          className="rounded-lg border p-3"
        >
          <Link
            to={`/recipes/${item.iterationId}`}
            className="font-medium underline-offset-4 hover:underline"
          >
            {iterationLabel({
              name: item.name,
              baseId: item.root ? null : item.iterationId,
            })}{' '}
            for {item.brewableLabel}
          </Link>
          <p className="text-muted-foreground text-sm">by {item.authorName}</p>
        </li>
      ))}
    </ul>
  )
}
