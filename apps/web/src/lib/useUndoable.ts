import { useCallback, useRef, useState } from 'react'

/** Changes closer together than this count as one step (e.g. typing "52"). */
const COALESCE_MS = 600

interface History<T> {
  past: T[]
  present: T
}

/**
 * State with undo. Rapid successive changes collapse into one undo step,
 * so undo steps match what the user thinks of as one edit.
 */
export function useUndoable<T>(initial: T) {
  const [history, setHistory] = useState<History<T>>({
    past: [],
    present: initial,
  })
  const lastChange = useRef(0)

  const set = useCallback((next: T, options?: { separate?: boolean }) => {
    const now = Date.now()
    const coalesce =
      !options?.separate && now - lastChange.current < COALESCE_MS
    lastChange.current = options?.separate ? 0 : now
    setHistory((current) =>
      coalesce && current.past.length > 0
        ? { past: current.past, present: next }
        : { past: [...current.past, current.present], present: next },
    )
  }, [])

  const undo = useCallback(() => {
    lastChange.current = 0
    setHistory((current) => {
      const previous = current.past.at(-1)
      return previous === undefined
        ? current
        : { past: current.past.slice(0, -1), present: previous }
    })
  }, [])

  return {
    value: history.present,
    set,
    undo,
    canUndo: history.past.length > 0,
  }
}
