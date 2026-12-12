import { useParams } from 'react-router'
import { BranchList } from '@/branches/BranchList'
import { BrewList } from '@/brews/BrewList'
import { fetchProfile } from '@/lib/api'
import { useLoad } from '@/lib/useLoad'

/** A person's public page: their recipes and what they have brewed. */
export function ProfilePage() {
  const { userId = '' } = useParams()
  const profile = useLoad(`profile:${userId}`, (signal) =>
    fetchProfile(userId, signal),
  )
  if (profile.status === 'loading') return <p>Loading…</p>
  if (profile.status === 'error') {
    return <p role="alert">That person could not be found.</p>
  }
  const { user, branches, brews } = profile.data
  return (
    <div className="flex flex-col gap-8">
      <header className="flex items-center gap-4">
        {user.picture && (
          <img
            src={user.picture}
            alt=""
            className="size-16 rounded-full"
            referrerPolicy="no-referrer"
          />
        )}
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{user.name}</h2>
          <p className="text-muted-foreground text-sm">
            On ReBloomify since{' '}
            {new Date(user.joinedAt).toLocaleDateString(undefined, {
              year: 'numeric',
              month: 'long',
            })}
          </p>
        </div>
      </header>
      <section aria-label="Recipes" className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold tracking-tight">Recipes</h3>
        {branches.length === 0 ? (
          <p className="text-muted-foreground text-sm">No recipes yet.</p>
        ) : (
          <BranchList branches={branches} showOwner={false} />
        )}
      </section>
      <section aria-label="Recent brews" className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold tracking-tight">Recent brews</h3>
        <BrewList brews={brews} hide="person" empty="No brews logged yet." />
      </section>
    </div>
  )
}
