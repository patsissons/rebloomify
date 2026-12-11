import { Settings } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { signOut } from '@/lib/api'
import { useSession } from '@/session/SessionContext'
import { SignIn } from './SignIn'

export function AccountMenu() {
  const session = useSession()

  if (!session.ready) return null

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
      <Link
        to="/me"
        className="max-w-28 truncate underline-offset-4 hover:underline sm:max-w-none"
      >
        {session.user.name}
      </Link>
      <Button asChild variant="ghost" size="icon">
        <Link to="/settings" aria-label="Settings" title="Settings">
          <Settings aria-hidden="true" />
        </Link>
      </Button>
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
