import { useEffect, useRef, useState } from 'react'

export type Loaded<T> =
  { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error' }

/**
 * Load data for a key. Results are tagged with their key, so a change of
 * key shows "loading" again without setting state inside the effect body.
 */
export function useLoad<T>(
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
  /**
   * Change this to load the same key again. Unlike a new key, the previous
   * data stays on screen until the fresh data arrives.
   */
  refresh = 0,
): Loaded<T> {
  const [result, setResult] = useState<{
    key: string
    /** Which refresh produced this result (kept for debugging). */
    refresh: number
    value: Loaded<T>
  } | null>(null)

  // Always call the latest `load` without re-running the effect for it.
  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  })

  useEffect(() => {
    const controller = new AbortController()
    loadRef
      .current(controller.signal)
      .then((data) => {
        // A load that was superseded must not replace the newer result,
        // even if it could not be cancelled and still finished.
        if (!controller.signal.aborted) {
          setResult({ key, refresh, value: { status: 'ready', data } })
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setResult({ key, refresh, value: { status: 'error' } })
        }
      })
    return () => controller.abort()
  }, [key, refresh])

  return result?.key === key ? result.value : { status: 'loading' }
}
