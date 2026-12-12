import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LogBrew } from '@rebloomify/core'
import { SessionProvider } from '@/session/SessionContext'
import { BrewDialog } from './BrewDialog'
import { Stars } from './Stars'

function stubSession(signedIn: boolean) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      if (path === '/api/auth/me') {
        return Response.json({
          user: signedIn
            ? { id: 'u1', name: 'Pat', picture: null, provider: 'dev' }
            : null,
        })
      }
      return Response.json({ ids: [], items: [], iterations: [] })
    }),
  )
}

async function open(
  onLog: (brew: LogBrew, photo: string | null) => Promise<string | null>,
) {
  render(
    <SessionProvider>
      <BrewDialog
        recipeName="Guji"
        trigger={<button type="button">Brew</button>}
        onLog={onLog}
      />
    </SessionProvider>,
  )
  // Wait for the session, then open the dialog.
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
  await new Promise((resolve) => setTimeout(resolve, 0))
  await userEvent.click(screen.getByRole('button', { name: 'Brew' }))
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('BrewDialog', () => {
  it('logs a rating and notes, then closes', async () => {
    stubSession(true)
    const onLog = vi.fn<
      (brew: LogBrew, photo: string | null) => Promise<string | null>
    >(async () => null)
    await open(onLog)

    await userEvent.click(screen.getByRole('radio', { name: '4 out of 5' }))
    await userEvent.type(screen.getByLabelText(/Tasting notes/), 'Juicy')
    await userEvent.click(screen.getByRole('button', { name: 'Log brew' }))

    expect(onLog).toHaveBeenCalledWith({ rating: 4, notes: 'Juicy' }, null)
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('clears the rating when the chosen star is clicked again', async () => {
    stubSession(true)
    const onLog = vi.fn<
      (brew: LogBrew, photo: string | null) => Promise<string | null>
    >(async () => null)
    await open(onLog)

    const three = screen.getByRole('radio', { name: '3 out of 5' })
    await userEvent.click(three)
    expect(three.getAttribute('aria-checked')).toBe('true')
    await userEvent.click(three)
    await userEvent.click(screen.getByRole('button', { name: 'Log brew' }))

    expect(onLog).toHaveBeenCalledWith({ rating: null, notes: '' }, null)
  })

  it('stays open and says why when the brew could not be saved', async () => {
    stubSession(true)
    await open(async () => 'xBloom did not respond.')

    await userEvent.click(screen.getByRole('button', { name: 'Log brew' }))

    expect((await screen.findByRole('alert')).textContent).toBe(
      'xBloom did not respond.',
    )
    expect(screen.getByRole('dialog')).toBeTruthy()
  })
})

describe('Stars', () => {
  it('describes the rating in words', () => {
    render(<Stars rating={3.6} />)
    expect(screen.getByRole('img', { name: '4 out of 5' })).toBeTruthy()
  })
})
