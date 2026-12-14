import { useState } from 'react'
import { profilePath } from '@rebloomify/core'
import { ShareStack } from '@/share/ShareStack'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { BrewList } from '@/brews/BrewList'
import { fetchFavourites, fetchMyIterations, fetchMyBrews } from '@/lib/api'
import { FavouriteRecipes } from './FavouriteRecipes'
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
  const favourites = useLoad('my-favourites', fetchFavourites)
  const { user } = useSession()
  const [brewsVersion, setBrewsVersion] = useState(0)
  const brews = useLoad('my-brews', fetchMyBrews, brewsVersion)

  return (
    <div className="flex flex-col gap-8">
      <section aria-label="My recipes" className="flex flex-col gap-3">
        <h2 className="text-2xl font-semibold tracking-tight">My recipes</h2>
        {user && (
          <div className="flex flex-wrap items-center gap-x-2 text-sm">
            <p>
              <Link to={profilePath(user)} className="underline">
                See your public profile
              </Link>
              , which shows your recipes and brews to everyone.
            </p>
            <ShareStack
              url={`${window.location.origin}${profilePath(user)}`}
              label="your profile"
              title={`${user.name} on ReBloomify`}
            />
          </div>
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

      <section aria-label="Favourite recipes" className="flex flex-col gap-3">
        <h2 className="text-2xl font-semibold tracking-tight">
          Favourite recipes
        </h2>
        {favourites.status === 'ready' && (
          <FavouriteRecipes
            recipes={favourites.data}
            empty="None yet. Use the heart on any recipe."
          />
        )}
      </section>
    </div>
  )
}
