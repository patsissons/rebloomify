import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUndoable } from './useUndoable'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(10_000)
})

afterEach(() => {
  vi.useRealTimers()
})

const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

describe('useUndoable', () => {
  it('undoes changes one step at a time, back to the start', () => {
    const { result } = renderHook(() => useUndoable('a'))
    expect(result.current.canUndo).toBe(false)

    act(() => result.current.set('b'))
    later(1000)
    act(() => result.current.set('c'))

    act(() => result.current.undo())
    expect(result.current.value).toBe('b')
    act(() => result.current.undo())
    expect(result.current.value).toBe('a')
    expect(result.current.canUndo).toBe(false)

    // Undoing with nothing left is harmless.
    act(() => result.current.undo())
    expect(result.current.value).toBe('a')
  })

  it('treats rapid changes as one step', () => {
    const { result } = renderHook(() => useUndoable('55'))

    act(() => result.current.set('5'))
    later(100)
    act(() => result.current.set('52'))

    act(() => result.current.undo())
    expect(result.current.value).toBe('55')
  })

  it('keeps a separate change as its own step even when rapid', () => {
    const { result } = renderHook(() => useUndoable('start'))

    act(() => result.current.set('edited'))
    later(100)
    act(() => result.current.set('start', { separate: true }))
    later(100)
    act(() => result.current.set('after reset'))

    act(() => result.current.undo())
    expect(result.current.value).toBe('start')
    act(() => result.current.undo())
    expect(result.current.value).toBe('edited')
  })
})
