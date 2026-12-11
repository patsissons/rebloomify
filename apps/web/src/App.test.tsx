import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('App', () => {
  it('renders the app name', () => {
    render(<App />)

    expect(
      screen.getByRole('heading', { name: 'rebloomify' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('API status: unknown')
  })

  it('reports a healthy API after checking', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 200 })),
    )
    render(<App />)

    await userEvent.click(screen.getByRole('button', { name: 'Check API' }))

    // getByRole throws if a previous test's render leaked into this one.
    expect(await screen.findByText('API status: ok')).toBeInTheDocument()
    expect(screen.getAllByRole('heading')).toHaveLength(1)
  })

  it('reports an error when the API is unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline')
      }),
    )
    render(<App />)

    await userEvent.click(screen.getByRole('button', { name: 'Check API' }))

    expect(await screen.findByText('API status: error')).toBeInTheDocument()
  })
})
