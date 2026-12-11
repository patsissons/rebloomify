import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CatalogEntry, CatalogFacets, CatalogPage } from '@rebloomify/core'
import { App } from './App'

const entry: CatalogEntry = {
  id: 1,
  sourceId: 'xbloom-hub',
  sourceName: 'xBloom Recipe Hub',
  title: 'Guji Natural',
  author: 'Test Roasters',
  official: true,
  recipeType: 'coffee',
  machine: 'studio',
  cupType: 'omni',
  kind: 'Single Origin',
  roast: 1,
  origins: ['Ethiopia'],
  varietals: ['Heirloom'],
  processes: ['Natural'],
  flavors: ['Blueberry', 'Jasmine'],
  likes: 42,
  shareUrl: 'https://share-h5.xbloom.com/?id=abc',
  sourceUrl: 'https://collective.xbloom.com/recipe/1',
}

const facets: CatalogFacets = {
  total: 2,
  machines: [{ value: 'studio', count: 2 }],
  cupTypes: [{ value: 'omni', count: 2 }],
  roasts: [{ value: '1', count: 2 }],
  processes: [{ value: 'Natural', count: 2 }],
}

function stubApi(page: CatalogPage | 'fail') {
  const requests: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      requests.push(path)
      if (path === '/api/catalog/facets') return Response.json(facets)
      if (page === 'fail') return new Response('down', { status: 500 })
      return Response.json(page)
    }),
  )
  return requests
}

const onePage = (items: CatalogEntry[], total = items.length): CatalogPage => ({
  items,
  total,
  page: 1,
  pageSize: 24,
})

beforeEach(() => {
  window.history.replaceState(null, '', '/')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('App', () => {
  it('lists catalogue recipes with attribution and a link to the source', async () => {
    stubApi(onePage([entry]))
    render(<App />)

    const card = await screen.findByTestId('recipe-card')
    expect(within(card).getByText('Guji Natural')).toBeInTheDocument()
    expect(
      within(card).getByText('Ethiopia · Natural · Heirloom'),
    ).toBeInTheDocument()
    expect(within(card).getByText('Light roast')).toBeInTheDocument()
    expect(
      within(card).getByRole('link', { name: 'Open on xBloom' }),
    ).toHaveAttribute('href', entry.shareUrl)
    expect(
      within(card).getByRole('link', { name: 'via xBloom Recipe Hub' }),
    ).toHaveAttribute('href', entry.sourceUrl)
    expect(screen.getByRole('status')).toHaveTextContent('1 recipe')
  })

  it('sends search text and filters to the API and mirrors them in the URL', async () => {
    const requests = stubApi(onePage([entry]))
    render(<App />)
    // Exactly one card: a leaked render from the previous test would add more.
    expect(await screen.findAllByTestId('recipe-card')).toHaveLength(1)

    await userEvent.type(screen.getByRole('searchbox'), 'guji')
    await userEvent.selectOptions(screen.getByLabelText('Machine'), 'studio')

    await vi.waitFor(() =>
      expect(requests).toContain('/api/catalog?q=guji&machine=studio'),
    )
    expect(window.location.search).toBe('?q=guji&machine=studio')
  })

  it('restores filters from the URL and pages through results', async () => {
    window.history.replaceState(null, '', '/?roast=1')
    const requests = stubApi(onePage([entry], 60))
    render(<App />)

    expect(await screen.findByText('Page 1 of 3')).toBeInTheDocument()
    expect(requests).toContain('/api/catalog?roast=1')
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()

    await userEvent.click(screen.getByRole('button', { name: 'Next' }))

    await vi.waitFor(() =>
      expect(requests).toContain('/api/catalog?roast=1&page=2'),
    )
  })

  it('explains when nothing matches', async () => {
    stubApi(onePage([]))
    render(<App />)

    expect(await screen.findByText(/No recipes match/)).toBeInTheDocument()
  })

  it('reports when the catalogue cannot be loaded', async () => {
    stubApi('fail')
    render(<App />)

    expect(
      await screen.findByText(/catalogue could not be loaded/),
    ).toBeInTheDocument()
  })
})
