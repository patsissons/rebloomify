import { useState, type FormEvent } from 'react'
import {
  normalizeUsername,
  USERNAME_MAX,
  USERNAME_PROBLEMS,
  usernameProblem,
} from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { setUsername } from '@/lib/api'
import { useSession } from '@/session/SessionContext'

/**
 * Lets the signed-in person choose the username in their profile's
 * address (`/u/<username>`), change it or remove it.
 */
export function UsernameForm() {
  const { user, updateUser } = useSession()
  const [draft, setDraft] = useState(user?.username ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  if (!user) return null

  const wanted = normalizeUsername(draft)
  const unchanged = wanted === (user.username ?? '')

  const save = async (username: string | null) => {
    setSaved(false)
    const problem = username === null ? null : usernameProblem(username)
    if (problem) {
      setError(USERNAME_PROBLEMS[problem])
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await setUsername(username)
      if (result.ok) {
        updateUser({ username: result.username })
        setDraft(result.username ?? '')
        setSaved(true)
      } else if (result.error === 'taken') {
        setError('Someone else already has that username.')
      } else {
        setError(USERNAME_PROBLEMS[result.problem ?? 'characters'])
      }
    } catch {
      setError('Your username could not be saved. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    void save(wanted === '' ? null : wanted)
  }

  return (
    <form
      onSubmit={submit}
      aria-label="Username"
      className="flex max-w-md flex-col gap-2 rounded-lg border p-3"
    >
      <Label htmlFor="username">Username</Label>
      <p className="text-muted-foreground text-sm">
        Gives your profile a short address to share:
        {/* On a line of its own and never wrapped; a long name on a narrow
            phone scrolls sideways inside the box instead. */}
        <span
          data-testid="username-address"
          className="text-foreground block overflow-x-auto whitespace-nowrap"
        >
          {window.location.host}/u/{wanted || 'your-name'}
        </span>
      </p>
      <div className="flex flex-wrap gap-2">
        <Input
          id="username"
          className="min-w-0 flex-1"
          value={draft}
          maxLength={USERNAME_MAX}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={error !== null}
          aria-describedby={error ? 'username-error' : undefined}
          onChange={(event) => {
            setDraft(event.target.value)
            setError(null)
            setSaved(false)
          }}
        />
        <Button type="submit" disabled={busy || unchanged}>
          Save
        </Button>
        {user.username && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void save(null)}
          >
            Remove
          </Button>
        )}
      </div>
      {error && (
        <p
          id="username-error"
          role="alert"
          className="text-destructive text-sm"
        >
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="text-sm">
          {user.username
            ? 'Saved. Your old address by id still works.'
            : 'Username removed.'}
        </p>
      )}
      {user.username && !saved && (
        <p className="text-muted-foreground text-sm">
          Changing or removing it frees the old name for someone else, and links
          that used it stop working.
        </p>
      )}
    </form>
  )
}
