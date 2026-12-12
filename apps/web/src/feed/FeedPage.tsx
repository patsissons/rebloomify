import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import type { Brew, FeedScope } from '@rebloomify/core'
import { BrewPost } from '@/brews/BrewList'
import { Button } from '@/components/ui/button'
import { fetchFeed } from '@/lib/api'
import { signInUrl, useSession } from '@/session/SessionContext'

/** One scope's brews, loaded a page at a time. */
function Feed({ scope }: { scope: FeedScope }) {
  const [brews, setBrews] = useState<Brew[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  // Load from the top: on arrival, and again after a brew is logged or
  // removed from here.
  const load = useCallback(
    (signal?: AbortSignal) =>
      fetchFeed(scope, null, signal)
        .then((page) => {
          setBrews(page.brews)
          setNext(page.nextBefore)
          setStatus('ready')
        })
        .catch(() => {
          if (!signal?.aborted) setStatus('error')
        }),
    [scope],
  )
  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])
  const refresh = () => void load()

  if (status === 'error') {
    return <p role="alert">The feed could not be loaded.</p>
  }
  if (status === 'loading' && brews.length === 0) return <p>Loading…</p>
  if (brews.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        {scope === 'following'
          ? 'Nothing yet. Follow people from their pages to see their brews here.'
          : scope === 'me'
            ? 'You have not logged a brew yet. Use Brew on a recipe to log one.'
            : 'Nobody has logged a brew yet.'}
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-3">
      <ul aria-label="Brews" className="flex flex-col gap-3">
        {brews.map((brew) => (
          <li key={brew.id}>
            <BrewPost brew={brew} onChanged={refresh} onRemoved={refresh} />
          </li>
        ))}
      </ul>
      {next && (
        <Button
          variant="outline"
          className="self-center"
          disabled={status === 'loading'}
          onClick={async () => {
            setStatus('loading')
            try {
              const page = await fetchFeed(scope, next)
              setBrews((current) => [...current, ...page.brews])
              setNext(page.nextBefore)
            } catch {
              // Leave what is shown; the button stays for another try.
            }
            setStatus('ready')
          }}
        >
          {status === 'loading' ? 'Loading…' : 'Show more'}
        </Button>
      )}
    </div>
  )
}

/**
 * The feed: what people have been brewing, newest first. One list at a
 * time: everyone's brews, (`?show=following`) those of the people you
 * follow together with your own, or (`?show=me`) only your own.
 */
export function FeedPage() {
  const { user, ready } = useSession()
  const [params, setParams] = useSearchParams()
  const show = params.get('show')
  const scope: FeedScope =
    show === 'following' || show === 'me' ? show : 'everyone'
  const personal = scope !== 'everyone'
  return (
    <section aria-label="Feed" className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h2 className="text-2xl font-semibold tracking-tight">Feed</h2>
        <p className="text-muted-foreground text-sm">
          What people have been brewing. Like a brew, comment on it, brew the
          same recipe or remix it.
        </p>
      </header>
      <div role="group" aria-label="Whose brews" className="flex gap-1">
        {(
          [
            ['everyone', 'Everyone'],
            ['following', 'Following'],
            ['me', 'Me'],
          ] as const
        ).map(([value, name]) => (
          <Button
            key={value}
            type="button"
            size="sm"
            variant={scope === value ? 'secondary' : 'ghost'}
            aria-pressed={scope === value}
            onClick={() =>
              setParams(value === 'everyone' ? {} : { show: value }, {
                replace: true,
              })
            }
          >
            {name}
          </Button>
        ))}
      </div>
      {personal && !ready ? (
        <p>Loading…</p>
      ) : personal && !user ? (
        <div className="flex flex-col items-start gap-3">
          <p>
            {scope === 'me'
              ? 'Sign in to see your own brews.'
              : 'Sign in to see brews from the people you follow.'}
          </p>
          <Button asChild>
            <a href={signInUrl()}>Sign in</a>
          </Button>
        </div>
      ) : (
        <Feed key={scope} scope={scope} />
      )}
    </section>
  )
}
