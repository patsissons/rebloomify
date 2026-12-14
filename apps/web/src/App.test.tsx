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
  authorId: null,
  official: true,
  recipeType: 'coffee',
  machine: 'studio',
  cupType: 'omni',
  kind: 'Single Origin',
  roast: 1,
  regions: ['Ethiopia'],
  origins: ['Ethiopia'],
  varietals: ['Heirloom'],
  processes: ['Natural'],
  flavors: ['Blueberry', 'Jasmine'],
  likes: 5123,
  syncedAt: Date.UTC(2026, 11, 1),
  favourites: 3,
  iterationId: null,
  brewableId: null,
  iterations: 1,
  shareUrl: 'https://share-h5.xbloom.com/?id=abc',
  sourceUrl: 'https://collective.xbloom.com/recipe/1',
}

const facets: CatalogFacets = {
  total: 2,
  authors: [
    { value: 'official', count: 1 },
    { value: 'community', count: 1 },
  ],
  machines: [{ value: 'studio', count: 2 }],
  cupTypes: [{ value: 'omni', count: 2 }],
}

function stubApi(
  page: CatalogPage | 'fail',
  user: {
    id: string
    name: string
    picture: null
    provider: string
  } | null = null,
) {
  const requests: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      requests.push(path)
      if (path === '/api/catalog/facets') return Response.json(facets)
      if (path.startsWith('/api/catalog/tags')) {
        return Response.json({
          tags: [
            { value: 'Kenya', count: 9 },
            { value: 'Kenyan SL28', count: 2 },
          ],
        })
      }
      if (path === '/api/auth/me') return Response.json({ user })
      if (path.startsWith('/api/me/favourites')) {
        return Response.json({ iterations: [] })
      }
      if (path === '/api/auth/logout') {
        return Response.json({ logoutUrl: 'https://auth.example/logout' })
      }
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
  window.localStorage.clear()
  document.documentElement.classList.remove('dark')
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
      within(card).getByRole('button', { name: 'Filter by origin:Ethiopia' }),
    ).toBeInTheDocument()
    expect(
      within(card).getByRole('button', { name: 'Filter by Blueberry' }),
    ).toBeInTheDocument()
    expect(
      within(card).getByRole('button', { name: 'Filter by roast:light' }),
    ).toHaveTextContent('Light roast')
    expect(
      within(card).getByRole('link', { name: 'Open on xBloom' }),
    ).toHaveAttribute('href', entry.shareUrl)
    expect(
      within(card).getByRole('link', { name: 'via xBloom Recipe Hub' }),
    ).toHaveAttribute('href', entry.sourceUrl)
    expect(screen.getByRole('status')).toHaveTextContent('1 recipe')
    // Source likes are a snapshot (approximate); ReBloomify's count is its own.
    expect(within(card).getByTestId('source-likes')).toHaveTextContent(
      '~5,123 likes there',
    )
    expect(within(card).getByTestId('favourite-count')).toHaveTextContent('3')
  })

  it('sends search text and filters to the API and mirrors them in the URL', async () => {
    const requests = stubApi(onePage([entry]))
    render(<App />)
    // Exactly one card: a leaked render from the previous test would add more.
    expect(await screen.findAllByTestId('recipe-card')).toHaveLength(1)

    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search recipes' }),
      'guji',
    )
    await userEvent.selectOptions(screen.getByLabelText('Machine'), 'studio')

    await vi.waitFor(() =>
      expect(requests).toContain('/api/catalog?q=guji&machine=studio'),
    )
    expect(window.location.search).toBe('?q=guji&machine=studio')
  })

  it('restores filters from the URL and pages through results', async () => {
    window.history.replaceState(null, '', '/?machine=studio')
    const requests = stubApi(onePage([entry], 60))
    render(<App />)

    expect(await screen.findByText('Page 1 of 3')).toBeInTheDocument()
    expect(requests).toContain('/api/catalog?machine=studio')
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()

    await userEvent.click(screen.getByRole('button', { name: 'Next' }))

    await vi.waitFor(() =>
      expect(requests).toContain('/api/catalog?machine=studio&page=2'),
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

  it('offers sign-in that returns to the current search', async () => {
    window.history.replaceState(null, '', '/?q=guji')
    stubApi(onePage([entry]))
    render(<App />)

    await userEvent.click(
      await screen.findByRole('button', { name: 'Sign in' }),
    )

    const dialog = await screen.findByRole('dialog', {
      name: 'Sign in to ReBloomify',
    })
    expect(
      within(dialog).getByRole('link', { name: 'Continue with Google' }),
    ).toHaveAttribute(
      'href',
      '/api/auth/login?provider=google&return_to=%2F%3Fq%3Dguji',
    )
    expect(
      within(dialog).getByRole('link', { name: 'Continue with GitHub' }),
    ).toHaveAttribute(
      'href',
      '/api/auth/login?provider=github&return_to=%2F%3Fq%3Dguji',
    )
  })

  it('shows the signed-in user and signs out through the broker', async () => {
    const assign = vi.fn<(url: string) => void>()
    vi.stubGlobal('location', { ...window.location, assign })
    stubApi(onePage([entry]), {
      id: 'u1',
      name: 'Test Brewer',
      picture: null,
      provider: 'github',
    })
    render(<App />)

    // The menu shows the first name only.
    expect(await screen.findByText('Test')).toBeInTheDocument()
    expect(screen.queryByText('Test Brewer')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull()

    await userEvent.click(screen.getByTestId('account-menu'))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }))

    await vi.waitFor(() =>
      expect(assign).toHaveBeenCalledWith('https://auth.example/logout'),
    )
  })

  it('says so when sign-in failed', async () => {
    window.history.replaceState(null, '', '/?signin=failed')
    stubApi(onePage([entry]))
    render(<App />)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Sign-in did not complete',
    )
  })

  it('filters to community recipes', async () => {
    const requests = stubApi(onePage([entry]))
    render(<App />)
    await screen.findByTestId('recipe-card')

    await userEvent.selectOptions(
      screen.getByLabelText('Published by'),
      'Community (1)',
    )

    await vi.waitFor(() =>
      expect(requests).toContain('/api/catalog?author=community'),
    )
  })

  it('starts in the system theme, then toggles and remembers the choice', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-color-scheme: dark)',
    }))
    stubApi(onePage([entry]))
    render(<App />)

    // System is dark and nothing is saved, so the offer is to go light.
    await userEvent.click(await screen.findByRole('button', { name: 'Menu' }))
    await userEvent.click(
      screen.getByRole('menuitem', { name: 'Switch to light theme' }),
    )

    expect(document.documentElement).not.toHaveClass('dark')
    expect(window.localStorage.getItem('rb-theme')).toBe('light')

    await userEvent.click(screen.getByRole('button', { name: 'Menu' }))
    await userEvent.click(
      screen.getByRole('menuitem', { name: 'Switch to dark theme' }),
    )

    expect(document.documentElement).toHaveClass('dark')
    expect(window.localStorage.getItem('rb-theme')).toBe('dark')
  })

  it('prefers the saved theme over the system setting', async () => {
    window.localStorage.setItem('rb-theme', 'light')
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    stubApi(onePage([entry]))
    render(<App />)

    await userEvent.click(await screen.findByRole('button', { name: 'Menu' }))
    expect(
      screen.getByRole('menuitem', { name: 'Switch to dark theme' }),
    ).toBeInTheDocument()
  })

  it('includes a tag clicked on a card, then flips it to exclude and removes it', async () => {
    const requests = stubApi(onePage([entry]))
    render(<App />)
    const card = await screen.findByTestId('recipe-card')

    await userEvent.click(
      within(card).getByRole('button', { name: 'Filter by Natural' }),
    )
    await vi.waitFor(() =>
      expect(requests).toContain('/api/catalog?tags=Natural'),
    )

    await userEvent.click(
      screen.getByRole('button', {
        name: 'Including Natural. Switch to exclude.',
      }),
    )
    await vi.waitFor(() =>
      expect(requests).toContain('/api/catalog?notTags=Natural'),
    )
    expect(screen.getByTestId('tag-exclude')).toHaveTextContent('Natural')

    await userEvent.click(
      screen.getByRole('button', { name: 'Remove Natural filter' }),
    )
    await vi.waitFor(() => expect(window.location.search).toBe(''))
    expect(screen.queryByRole('list', { name: 'Tag filters' })).toBeNull()
  })

  it('searches tags as you type and adds a clicked match as an include', async () => {
    const requests = stubApi(onePage([entry]))
    render(<App />)
    await screen.findByTestId('recipe-card')

    await userEvent.type(screen.getByLabelText('Tags'), 'ken')

    const matches = await screen.findByRole('list', { name: 'Matching tags' })
    // Typing is debounced: one search for the final text, not one per key.
    expect(requests.filter((path) => path.includes('/tags'))).toEqual([
      '/api/catalog/tags?q=ken',
    ])

    await userEvent.click(
      within(matches).getByRole('button', { name: 'Add Kenya filter' }),
    )

    await vi.waitFor(() =>
      expect(requests).toContain('/api/catalog?tags=Kenya'),
    )
    expect(screen.getByTestId('tag-include')).toHaveTextContent('Kenya')
    // A tag already in the filters is no longer offered.
    expect(
      screen.queryByRole('button', { name: 'Add Kenya filter' }),
    ).toBeNull()
    expect(
      screen.getByRole('button', { name: 'Add Kenyan SL28 filter' }),
    ).toBeInTheDocument()
  })

  it('adds region and roast from a card as namespaced tags', async () => {
    const requests = stubApi(onePage([entry]))
    render(<App />)
    const card = await screen.findByTestId('recipe-card')

    await userEvent.click(
      within(card).getByRole('button', { name: 'Filter by origin:Ethiopia' }),
    )
    await userEvent.click(
      within(card).getByRole('button', { name: 'Filter by roast:light' }),
    )

    await vi.waitFor(() =>
      expect(requests).toContain(
        '/api/catalog?tags=origin%3AEthiopia%2Croast%3Alight',
      ),
    )
  })

  it('sets the dropdowns when machine, brewer or published badges are clicked', async () => {
    const requests = stubApi(onePage([entry]))
    render(<App />)
    const card = await screen.findByTestId('recipe-card')

    await userEvent.click(
      within(card).getByRole('button', { name: 'Show only Studio recipes' }),
    )
    await userEvent.click(
      within(card).getByRole('button', {
        name: 'Show only Omni dripper recipes',
      }),
    )
    await userEvent.click(
      within(card).getByRole('button', {
        name: 'Show only official xBloom recipes',
      }),
    )

    await vi.waitFor(() =>
      expect(requests).toContain(
        '/api/catalog?machine=studio&cupType=omni&author=official',
      ),
    )
    expect(screen.getByLabelText('Machine')).toHaveValue('studio')
    expect(screen.getByLabelText('Brewer')).toHaveValue('omni')
    expect(screen.getByLabelText('Published by')).toHaveValue('official')
  })

  it('marks community recipes with a Community badge', async () => {
    stubApi(onePage([{ ...entry, official: false }]))
    render(<App />)
    const card = await screen.findByTestId('recipe-card')

    expect(
      within(card).getByRole('button', { name: 'Show only community recipes' }),
    ).toHaveTextContent('Community')
    expect(within(card).queryByText('Official')).toBeNull()
  })

  it('counts a recipe’s iterations, and links to them once it is stored', async () => {
    stubApi(
      onePage([
        entry,
        { ...entry, id: 2, title: 'Remixed', iterationId: 'I1', iterations: 4 },
      ]),
    )
    render(<App />)
    const cards = await screen.findAllByTestId('recipe-card')

    // Not stored here yet: the recipe itself counts as one, and the control
    // keeps its place but has nothing to open.
    expect(
      within(cards[0]!).queryByRole('link', { name: /iteration/ }),
    ).toBeNull()
    const none = within(cards[0]!).getByRole('button', {
      name: '1 iteration, not stored here yet',
    })
    expect(none).toBeDisabled()
    expect(none).toHaveTextContent('1')
    const link = within(cards[1]!).getByRole('link', {
      name: '4 iterations: view history and remixes',
    })
    expect(link).toHaveAttribute('href', '/recipes/I1')
    expect(link).toHaveTextContent('4')
  })
})
