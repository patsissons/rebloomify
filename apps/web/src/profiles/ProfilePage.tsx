import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { formatRating, profilePath, type Person } from '@rebloomify/core'
import { FavouriteRecipes } from '@/recipes/FavouriteRecipes'
import { RecipeList } from '@/recipes/RecipeList'
import { BrewList } from '@/brews/BrewList'
import { Button } from '@/components/ui/button'
import { ShareStack } from '@/share/ShareStack'
import { fetchProfile, setFollow } from '@/lib/api'
import { useLoad } from '@/lib/useLoad'
import { signInUrl, useSession } from '@/session/SessionContext'

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? '' : 's'}`

/** A short list of people, each linking to their page. */
function People({ label, people }: { label: string; people: Person[] }) {
  if (people.length === 0) return null
  return (
    <p className="text-sm">
      <span className="text-muted-foreground">{label}: </span>
      {people.map((person, index) => (
        <span key={person.id}>
          {index > 0 && ', '}
          <Link
            to={`/users/${person.id}`}
            className="underline-offset-4 hover:underline"
          >
            {person.name}
          </Link>
        </span>
      ))}
    </p>
  )
}

/** A person's public page: their recipes and what they have brewed. */
export function ProfilePage() {
  const { userId = '' } = useParams()
  const { user: viewer } = useSession()
  const [version, setVersion] = useState(0)
  const [busy, setBusy] = useState(false)
  const profile = useLoad(
    `profile:${userId}`,
    (signal) => fetchProfile(userId, signal),
    version,
  )
  // Whatever address was used, show the one worth sharing.
  const navigate = useNavigate()
  const username =
    profile.status === 'ready' ? profile.data.user.username : null
  const { pathname } = useLocation()
  useEffect(() => {
    if (username && pathname !== `/u/${username}`) {
      void navigate(`/u/${username}`, { replace: true })
    }
  }, [navigate, pathname, username])
  if (profile.status === 'loading') return <p>Loading…</p>
  if (profile.status === 'error') {
    return <p role="alert">That person could not be found.</p>
  }
  const { user, iterations, brews, stats, favourites } = profile.data
  const reload = () => setVersion((current) => current + 1)
  const following = profile.data.followedByViewer

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-center gap-4">
        {user.picture && (
          <img
            src={user.picture}
            alt=""
            className="size-16 rounded-full"
            referrerPolicy="no-referrer"
          />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-2">
            <h2 className="text-2xl font-semibold tracking-tight">
              {user.name}
            </h2>
            <ShareStack
              url={`${window.location.origin}${profilePath(user)}`}
              label={
                viewer?.id === user.id
                  ? 'your profile'
                  : `${user.name}’s profile`
              }
              title={`${user.name} on ReBloomify`}
            />
          </div>
          {user.username && (
            <p data-testid="profile-username" className="text-sm">
              @{user.username}
            </p>
          )}
          <p className="text-muted-foreground text-sm">
            On ReBloomify since{' '}
            {new Date(user.joinedAt).toLocaleDateString(undefined, {
              year: 'numeric',
              month: 'long',
            })}
          </p>
          <p data-testid="follow-counts" className="text-sm">
            {plural(profile.data.followerCount, 'follower')} · following{' '}
            {profile.data.followingCount}
          </p>
        </div>
        {viewer?.id !== user.id && (
          <Button
            variant={following ? 'outline' : 'default'}
            aria-pressed={following}
            disabled={busy}
            onClick={async () => {
              if (!viewer) {
                window.location.assign(signInUrl())
                return
              }
              setBusy(true)
              await setFollow(user.id, !following).catch(() => {})
              setBusy(false)
              reload()
            }}
          >
            {following ? 'Following' : 'Follow'}
          </Button>
        )}
      </header>
      {(profile.data.followers.length > 0 ||
        profile.data.following.length > 0) && (
        <section aria-label="People" className="flex flex-col gap-1">
          <People label="Followed by" people={profile.data.followers} />
          <People label="Following" people={profile.data.following} />
        </section>
      )}
      {stats.brews > 0 && (
        <section
          aria-label="Brewing in numbers"
          className="flex flex-col gap-3"
        >
          <h3 className="text-lg font-semibold tracking-tight">
            Brewing in numbers
          </h3>
          <p data-testid="user-stats" className="text-sm">
            {plural(stats.brews, 'brew')} of {plural(stats.recipes, 'recipe')} ·{' '}
            {stats.brewables === 1
              ? '1 coffee or tea'
              : `${stats.brewables} coffees and teas`}
            {stats.rating !== null &&
              ` · average rating given ${formatRating(stats.rating)} of 5`}
          </p>
          {stats.top.length > 0 && (
            <div className="flex flex-col gap-1 text-sm">
              <span className="text-muted-foreground">Brewed most</span>
              <ol className="flex flex-col gap-1">
                {stats.top.map((item) => (
                  <li key={item.brewableId}>
                    <Link
                      to={`/reblooms/${item.brewableId}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {item.label}
                    </Link>
                    <span className="text-muted-foreground">
                      {' '}
                      · {plural(item.brews, 'brew')}
                      {item.rating !== null &&
                        ` · rated ${formatRating(item.rating)} of 5`}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>
      )}
      <section aria-label="Recipes" className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold tracking-tight">Recipes</h3>
        {iterations.length === 0 ? (
          <p className="text-muted-foreground text-sm">No recipes yet.</p>
        ) : (
          <RecipeList recipes={iterations} showOwner={false} />
        )}
      </section>
      <section aria-label="Recent brews" className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold tracking-tight">Recent brews</h3>
        <BrewList brews={brews} hide="person" empty="No brews logged yet." />
      </section>
      <section aria-label="Favourite recipes" className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold tracking-tight">
          Favourite recipes
        </h3>
        <FavouriteRecipes recipes={favourites} empty="No favourites yet." />
      </section>
    </div>
  )
}
