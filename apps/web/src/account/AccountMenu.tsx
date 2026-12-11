import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { fetchSession, signOut, type SessionUser } from '@/lib/api'
import { SignIn } from './SignIn'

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
      <Dialog>
        <DialogTrigger asChild>
          <Button variant="outline" size="sm">
            Sign in
          </Button>
        </DialogTrigger>
        <DialogContent className="text-center sm:max-w-sm">
          <DialogHeader className="sm:text-center">
            <DialogTitle>Sign in to ReBloomify</DialogTitle>
            <DialogDescription>
              Save favourites, log brews and keep your own recipe iterations.
            </DialogDescription>
          </DialogHeader>
          <SignIn next={returnTo} />
        </DialogContent>
      </Dialog>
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
