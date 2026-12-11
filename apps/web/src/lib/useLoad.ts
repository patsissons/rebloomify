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
): Loaded<T> {
  const [result, setResult] = useState<{
    key: string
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
      .then((data) => setResult({ key, value: { status: 'ready', data } }))
      .catch(() => {
        if (!controller.signal.aborted) {
          setResult({ key, value: { status: 'error' } })
        }
      })
    return () => controller.abort()
  }, [key])

  return result?.key === key ? result.value : { status: 'loading' }
}
