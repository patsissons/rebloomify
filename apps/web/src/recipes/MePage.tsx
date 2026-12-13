import { useState } from 'react'
import { iterationLabel, profilePath } from '@rebloomify/core'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { RecipeCard } from '@/catalog/RecipeCard'
import { BrewList } from '@/brews/BrewList'
import {
  fetchFavouriteEntries,
  fetchFavourites,
  fetchMyIterations,
  fetchMyBrews,
} from '@/lib/api'
import { RecipeList } from './RecipeList'
import { UsernameForm } from '@/profiles/UsernameForm'
import { useLoad } from '@/lib/useLoad'
import { signInUrl, useSession } from '@/session/SessionContext'

/** The signed-in user's own recipes, brews and favourites. */
export function MePage() {
  const { user, ready } = useSession()
  if (!ready) return <p>Loading…</p>
  if (!user) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p>Sign in to see your recipes and favourites.</p>
        <Button asChild>
          <a href={signInUrl()}>Sign in</a>
        </Button>
      </div>
    )
  }
  return <MyRecipes />
}

function MyRecipes() {
  const recipes = useLoad('my-recipes', fetchMyIterations)
  const favourites = useLoad('my-favourites', fetchFavouriteEntries)
  const mine = useLoad('my-favourite-iterations', fetchFavourites)
  const { user } = useSession()
  const [brewsVersion, setBrewsVersion] = useState(0)
  const brews = useLoad('my-brews', fetchMyBrews, brewsVersion)

  return (
    <div className="flex flex-col gap-8">
      <section aria-label="My recipes" className="flex flex-col gap-3">
        <h2 className="text-2xl font-semibold tracking-tight">My recipes</h2>
        {user && (
          <p className="text-sm">
            <Link to={profilePath(user)} className="underline">
              See your public profile
            </Link>
            , which shows your recipes and brews to everyone.
          </p>
        )}
        {user && <UsernameForm />}
        {recipes.status === 'ready' &&
          (recipes.data.length === 0 ? (
            <p className="text-muted-foreground">
              Nothing yet. Open a recipe in the catalogue and choose Remix to
              start your own version.
            </p>
          ) : (
            <RecipeList recipes={recipes.data} showOwner={false} />
          ))}
        {recipes.status === 'error' && (
          <p role="alert">Your recipes could not be loaded.</p>
        )}
      </section>

      <section aria-label="My brews" className="flex flex-col gap-3">
        <h2 className="text-2xl font-semibold tracking-tight">My brews</h2>
        {brews.status === 'ready' && (
          <BrewList
            brews={brews.data}
            hide="person"
            empty="None yet. Use Brew on a recipe to log one."
            onChanged={() => setBrewsVersion((current) => current + 1)}
          />
        )}
      </section>

      <section
        aria-label="Favourite iterations"
        className="flex flex-col gap-3"
      >
        <h2 className="text-2xl font-semibold tracking-tight">
          Favourite iterations
        </h2>
        {mine.status === 'ready' &&
          (mine.data.iterations.length === 0 ? (
            <p className="text-muted-foreground">
              None yet. Use the heart on any iteration of a recipe.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {mine.data.iterations.map((item) => (
                <li key={item.iterationId} className="rounded-lg border p-3">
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
                  <p className="text-muted-foreground text-sm">
                    by {item.authorName}
                  </p>
                </li>
              ))}
            </ul>
          ))}
      </section>

      <section aria-label="Favourites" className="flex flex-col gap-3">
        <h2 className="text-2xl font-semibold tracking-tight">
          Favourite catalogue recipes
        </h2>
        {favourites.status === 'ready' &&
          (favourites.data.length === 0 ? (
            <p className="text-muted-foreground">
              No favourites yet. Use the heart on any recipe.
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {favourites.data.map((entry) => (
                <RecipeCard key={entry.id} entry={entry} />
              ))}
            </div>
          ))}
      </section>
    </div>
  )
}
