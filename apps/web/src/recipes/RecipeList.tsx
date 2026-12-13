import { useState } from 'react'
import { GitCompareArrows } from 'lucide-react'
import { Link } from 'react-router'
import {
  brewableLabel,
  formatRating,
  iterationLabel,
  recipeHeadline,
  type Iteration,
} from '@rebloomify/core'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CompareBar } from './CompareBar'

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? '' : 's'}`

/**
 * Recipes as a list, each with who wrote it and how it is doing. Each has
 * a Compare button: pick two to compare them, or pick one and compare it
 * with any other recipe.
 */
export function RecipeList({
  recipes,
  showOwner = true,
  showCoffee = true,
}: {
  recipes: Iteration[]
  /** Off on a person's own page, where every recipe is theirs. */
  showOwner?: boolean
  /** Off on a coffee's own page, where every recipe is for it. */
  showCoffee?: boolean
}) {
  // The recipes picked for comparing, in the order they were picked. Ones
  // no longer in the list (after a new search) are ignored.
  const [pickedIds, setPickedIds] = useState<string[]>([])
  const picked = pickedIds.flatMap(
    (id) => recipes.find((recipe) => recipe.id === id) ?? [],
  )
  const toggle = (id: string) =>
    setPickedIds(
      picked.some((recipe) => recipe.id === id)
        ? picked.flatMap((recipe) => (recipe.id === id ? [] : recipe.id))
        : [...picked.map((recipe) => recipe.id), id],
    )
  // On a coffee's page every recipe's base is in the list too.
  const base = (recipe: Iteration) =>
    recipes.find((other) => other.id === recipe.baseId) ?? null
  const title = (recipe: Iteration) =>
    showCoffee
      ? `${iterationLabel(recipe)} for ${brewableLabel(recipe.coffee)}`
      : iterationLabel(recipe)
  return (
    <div className="flex flex-col gap-2">
      <CompareBar
        picks={picked.map((recipe) => ({
          title: title(recipe),
          spec: recipe.id,
        }))}
        onCancel={() => setPickedIds([])}
      />
      <ul className="flex flex-col gap-2">
        {recipes.map((recipe) => {
          const isPicked = picked.some((item) => item.id === recipe.id)
          return (
            <li
              key={recipe.id}
              data-testid="recipe"
              className={
                'flex items-start justify-between gap-3 rounded-lg border p-3 ' +
                (isPicked ? 'border-primary bg-accent' : '')
              }
            >
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/recipes/${recipe.id}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {title(recipe)}
                  </Link>
                  {recipe.baseId === null && !showCoffee && (
                    <Badge variant="outline">First recipe</Badge>
                  )}
                  {recipe.imported && (
                    <Badge variant="secondary">From xBloom</Badge>
                  )}
                  {showOwner &&
                    (recipe.ownerId && !recipe.imported ? (
                      <Link
                        to={`/users/${recipe.ownerId}`}
                        className="text-muted-foreground text-sm underline-offset-4 hover:underline"
                      >
                        by {recipe.authorName}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground text-sm">
                        by {recipe.authorName}
                      </span>
                    ))}
                </p>
                {!showCoffee && base(recipe) && (
                  <p data-testid="based-on" className="text-sm">
                    Based on{' '}
                    <Link
                      to={`/recipes/${base(recipe)!.id}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {iterationLabel(base(recipe)!)}
                    </Link>{' '}
                    <span className="text-muted-foreground">
                      by {base(recipe)!.authorName}
                    </span>
                  </p>
                )}
                <p className="text-muted-foreground text-sm">
                  {recipeHeadline(recipe.recipe)}
                  {' · '}
                  {plural(recipe.brews, 'brew')}
                  {recipe.rating !== null &&
                    ` · rated ${formatRating(recipe.rating)} of 5`}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant={isPicked ? 'secondary' : 'ghost'}
                aria-pressed={isPicked}
                aria-label={`Compare ${title(recipe)}`}
                // Two at a time: with two picked, the rest wait.
                disabled={!isPicked && picked.length >= 2}
                onClick={() => toggle(recipe.id)}
              >
                <GitCompareArrows aria-hidden="true" /> Compare
              </Button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
