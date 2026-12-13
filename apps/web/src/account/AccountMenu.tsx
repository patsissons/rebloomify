import { useState } from 'react'
import {
  ChevronDown,
  LogOut,
  Menu,
  Moon,
  Newspaper,
  Settings,
  Sun,
  User,
} from 'lucide-react'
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { signOut } from '@/lib/api'
import { useSession } from '@/session/SessionContext'
import { chooseTheme, initialTheme, type Theme } from '@/theme/theme'
import { SignIn } from './SignIn'

/** The first word of a name: enough to show who is signed in. */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? ''

/** The picture from the sign-in provider, or the first letter of the name. */
function Avatar({ name, picture }: { name: string; picture: string | null }) {
  if (picture) {
    return (
      <img
        src={picture}
        alt=""
        className="size-6 shrink-0 rounded-full"
        referrerPolicy="no-referrer"
      />
    )
  }
  return (
    <span
      aria-hidden="true"
      className="bg-muted flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium uppercase"
    >
      {name.trim().charAt(0) || '?'}
    </span>
  )
}

/**
 * The menu at the end of the top bar. Signed in, it opens from the
 * person's name and holds everything about them; signed out, it sits next
 * to Sign in and holds what needs no account.
 */
export function AccountMenu() {
  const session = useSession()
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const nextTheme: Theme = theme === 'dark' ? 'light' : 'dark'

  if (!session.ready) return null

  const shared = (
    <>
      <DropdownMenuItem asChild>
        <Link to="/feed">
          <Newspaper aria-hidden="true" /> Feed
        </Link>
      </DropdownMenuItem>
      <DropdownMenuItem
        aria-label={`Switch to ${nextTheme} theme`}
        onSelect={() => {
          chooseTheme(nextTheme)
          setTheme(nextTheme)
        }}
      >
        {theme === 'dark' ? (
          <Sun aria-hidden="true" />
        ) : (
          <Moon aria-hidden="true" />
        )}
        {nextTheme === 'dark' ? 'Dark theme' : 'Light theme'}
      </DropdownMenuItem>
    </>
  )

  if (!session.user) {
    const returnTo = window.location.pathname + window.location.search
    return (
      <>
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
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Menu">
              <Menu aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">{shared}</DropdownMenuContent>
        </DropdownMenu>
      </>
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          data-testid="account-menu"
          className="min-w-0 shrink gap-1.5 px-1.5 sm:gap-2 sm:px-2"
        >
          <Avatar name={session.user.name} picture={session.user.picture} />
          <span className="max-w-28 min-w-0 truncate sm:max-w-48">
            {firstName(session.user.name)}
          </span>
          <ChevronDown
            aria-hidden="true"
            className="text-muted-foreground hidden sm:block"
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link to="/me">
            <User aria-hidden="true" /> Profile
          </Link>
        </DropdownMenuItem>
        {shared}
        <DropdownMenuItem asChild>
          <Link to="/settings">
            <Settings aria-hidden="true" /> Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={async () => {
            // Leaves the site briefly so the identity broker signs out too.
            window.location.assign(await signOut())
          }}
        >
          <LogOut aria-hidden="true" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
