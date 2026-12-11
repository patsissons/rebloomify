import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { RecipeCard } from '@/catalog/RecipeCard'
import {
  fetchFavouriteEntries,
  fetchFavourites,
  fetchMyBranches,
} from '@/lib/api'
import { useLoad } from '@/lib/useLoad'
import { signInUrl, useSession } from '@/session/SessionContext'

/** The signed-in user's own branches and favourite recipes. */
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
  const branches = useLoad('my-branches', fetchMyBranches)
  const favourites = useLoad('my-favourites', fetchFavouriteEntries)
  const mine = useLoad('my-favourite-iterations', fetchFavourites)

  return (
    <div className="flex flex-col gap-8">
      <section aria-label="My recipes" className="flex flex-col gap-3">
        <h2 className="text-2xl font-semibold tracking-tight">My recipes</h2>
        {branches.status === 'ready' &&
          (branches.data.length === 0 ? (
            <p className="text-muted-foreground">
              Nothing yet. Open a recipe in the catalogue and choose Remix to
              start your own version.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {branches.data.map((branch) => (
                <li key={branch.id} className="rounded-lg border p-3">
                  <Link
                    to={`/branches/${branch.id}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {branch.title}
                  </Link>
                  <p className="text-muted-foreground text-sm">
                    {branch.iterationCount}{' '}
                    {branch.iterationCount === 1 ? 'iteration' : 'iterations'}
                    {branch.coffee.origin ? ` · ${branch.coffee.origin}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          ))}
        {branches.status === 'error' && (
          <p role="alert">Your recipes could not be loaded.</p>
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
                    to={`/branches/${item.branchId}?iteration=${item.iterationId}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {item.branchTitle}: iteration {item.number}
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
