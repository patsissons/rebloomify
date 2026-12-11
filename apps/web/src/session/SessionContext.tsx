import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  fetchFavouriteIds,
  fetchSession,
  setFavourite,
  type SessionUser,
} from '@/lib/api'

interface SessionValue {
  /** False until the first session check has finished. */
  ready: boolean
  user: SessionUser | null
  favourites: ReadonlySet<number>
  /** Add or remove a favourite; resolves once the server has it. */
  toggleFavourite: (entryId: number) => Promise<void>
}

const SessionContext = createContext<SessionValue>({
  ready: false,
  user: null,
  favourites: new Set(),
  toggleFavourite: async () => {},
})

/** Where "sign in, then come back here" should send the browser. */
export function signInUrl(): string {
  const here = window.location.pathname + window.location.search
  return `/api/auth/login?return_to=${encodeURIComponent(here)}`
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{
    ready: boolean
    user: SessionUser | null
  }>({ ready: false, user: null })
  const [favourites, setFavourites] = useState<ReadonlySet<number>>(new Set())

  useEffect(() => {
    const controller = new AbortController()
    fetchSession(controller.signal)
      .then((user) => {
        setState({ ready: true, user })
        if (!user) return
        // Favourites are a nicety: failing to load them must not look like
        // being signed out.
        fetchFavouriteIds(controller.signal)
          .then((ids) => setFavourites(new Set(ids)))
          .catch(() => {})
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ ready: true, user: null })
      })
    return () => controller.abort()
  }, [])

  const toggleFavourite = useCallback(
    async (entryId: number) => {
      const next = !favourites.has(entryId)
      await setFavourite(entryId, next)
      setFavourites((current) => {
        const updated = new Set(current)
        if (next) updated.add(entryId)
        else updated.delete(entryId)
        return updated
      })
    },
    [favourites],
  )

  const value = useMemo(
    () => ({ ...state, favourites, toggleFavourite }),
    [state, favourites, toggleFavourite],
  )
  return <SessionContext value={value}>{children}</SessionContext>
}

export function useSession(): SessionValue {
  return useContext(SessionContext)
}
