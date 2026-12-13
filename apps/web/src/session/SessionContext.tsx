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
  fetchFavourites,
  setIterationFavourite,
  fetchSession,
  setFavourite,
  type SessionUser,
} from '@/lib/api'

interface SessionValue {
  /** False until the first session check has finished. */
  ready: boolean
  user: SessionUser | null
  /** Record a change to the signed-in person made on this page. */
  updateUser: (changes: Partial<SessionUser>) => void
  favourites: ReadonlySet<number>
  /** Add or remove a favourite; resolves once the server has it. */
  toggleFavourite: (entryId: number) => Promise<void>
  /** Ids of the exact iterations this user has favourited. */
  favouriteIterations: ReadonlySet<string>
  toggleIterationFavourite: (iterationId: string) => Promise<void>
}

const SessionContext = createContext<SessionValue>({
  ready: false,
  user: null,
  updateUser: () => {},
  favourites: new Set(),
  toggleFavourite: async () => {},
  favouriteIterations: new Set(),
  toggleIterationFavourite: async () => {},
})

/** Where "sign in, then come back here" should send the browser. */
export function signInUrl(returnTo?: string): string {
  const here = window.location.pathname + window.location.search
  return `/api/auth/login?return_to=${encodeURIComponent(returnTo ?? here)}`
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{
    ready: boolean
    user: SessionUser | null
  }>({ ready: false, user: null })
  const [favourites, setFavourites] = useState<ReadonlySet<number>>(new Set())
  const [favouriteIterations, setFavouriteIterations] = useState<
    ReadonlySet<string>
  >(new Set())

  useEffect(() => {
    const controller = new AbortController()
    fetchSession(controller.signal)
      .then((user) => {
        setState({ ready: true, user })
        if (!user) return
        // Favourites are a nicety: failing to load them must not look like
        // being signed out.
        fetchFavourites(controller.signal)
          .then((mine) => {
            setFavourites(new Set(mine.entryIds))
            setFavouriteIterations(
              new Set(mine.iterations.map((item) => item.iterationId)),
            )
          })
          .catch(() => {})
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ ready: true, user: null })
      })
    return () => controller.abort()
  }, [])

  const updateUser = useCallback((changes: Partial<SessionUser>) => {
    setState((current) =>
      current.user
        ? { ...current, user: { ...current.user, ...changes } }
        : current,
    )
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

  const toggleIterationFavourite = useCallback(
    async (iterationId: string) => {
      const next = !favouriteIterations.has(iterationId)
      await setIterationFavourite(iterationId, next)
      setFavouriteIterations((current) => {
        const updated = new Set(current)
        if (next) updated.add(iterationId)
        else updated.delete(iterationId)
        return updated
      })
    },
    [favouriteIterations],
  )

  const value = useMemo(
    () => ({
      ...state,
      updateUser,
      favourites,
      toggleFavourite,
      favouriteIterations,
      toggleIterationFavourite,
    }),
    [
      state,
      updateUser,
      favourites,
      toggleFavourite,
      favouriteIterations,
      toggleIterationFavourite,
    ],
  )
  return <SessionContext value={value}>{children}</SessionContext>
}

export function useSession(): SessionValue {
  return useContext(SessionContext)
}
