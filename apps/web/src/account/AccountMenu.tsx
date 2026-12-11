import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { fetchSession, signOut, type SessionUser } from '@/lib/api'

type Session =
  { status: 'loading' } | { status: 'ready'; user: SessionUser | null }

export function AccountMenu() {
  const [session, setSession] = useState<Session>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    fetchSession(controller.signal)
      .then((user) => setSession({ status: 'ready', user }))
      .catch(() => {
        if (!controller.signal.aborted)
          setSession({ status: 'ready', user: null })
      })
    return () => controller.abort()
  }, [])

  if (session.status === 'loading') return null

  if (!session.user) {
    const returnTo = window.location.pathname + window.location.search
    return (
      <Button asChild variant="outline" size="sm">
        <a href={`/api/auth/login?return_to=${encodeURIComponent(returnTo)}`}>
          Sign in
        </a>
      </Button>
    )
  }

  return (
    <div className="flex items-center gap-3 text-sm">
      {session.user.picture && (
        <img
          src={session.user.picture}
          alt=""
          className="size-7 rounded-full"
          referrerPolicy="no-referrer"
        />
      )}
      <span>{session.user.name}</span>
      <Button
        variant="ghost"
        size="sm"
        onClick={async () => {
          // Leaves the site briefly so the identity broker signs out too.
          window.location.assign(await signOut())
        }}
      >
        Sign out
      </Button>
    </div>
  )
}
