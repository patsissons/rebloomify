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
  favouriteEntry as favouriteEntryRequest,
  type SessionUser,
} from '@/lib/api'

interface SessionValue {
  /** False until the first session check has finished. */
  ready: boolean
  user: SessionUser | null
  /** Record a change to the signed-in person made on this page. */
  updateUser: (changes: Partial<SessionUser>) => void
  /**
   * Favourite the recipe a catalogue card stands for, storing it first if
   * need be. Resolves with that recipe's id once the server has it.
   */
  favouriteEntry: (entryId: number) => Promise<string>
  /** Ids of the recipes this user has favourited. */
  favouriteIterations: ReadonlySet<string>
  toggleIterationFavourite: (iterationId: string) => Promise<void>
}

const SessionContext = createContext<SessionValue>({
  ready: false,
  user: null,
  updateUser: () => {},
  favouriteEntry: async () => '',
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
            setFavouriteIterations(
              new Set(mine.map((item) => item.iterationId)),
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

  const favouriteEntry = useCallback(async (entryId: number) => {
    const iterationId = await favouriteEntryRequest(entryId)
    setFavouriteIterations((current) => new Set(current).add(iterationId))
    return iterationId
  }, [])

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
      favouriteEntry,
      favouriteIterations,
      toggleIterationFavourite,
    }),
    [
      state,
      updateUser,
      favouriteEntry,
      favouriteIterations,
      toggleIterationFavourite,
    ],
  )
  return <SessionContext value={value}>{children}</SessionContext>
}

export function useSession(): SessionValue {
  return useContext(SessionContext)
}
