// @vitest-environment node
import { describe, expect, it } from 'vitest'
import fixtures from '../../e2e/fixtures/hub-items.json'
import { fetchHubPage, mapHubItem } from './hub'

describe('mapHubItem', () => {
  it('maps hub metadata to a catalogue entry', () => {
    expect(mapHubItem(fixtures[0], 'coffee')).toEqual({
      sourceId: 'xbloom-hub',
      externalId: '900001',
      recipeId: '123456',
      title: 'Test Roasters Guji Natural',
      author: 'Testbed Roasters',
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
      flavors: ['Blueberry', 'Jasmine', 'Honey'],
      likes: 420,
      shareUrl: 'https://share-h5.xbloom.com/?id=TESTAAAA%3D%3D',
      sourceUrl: 'https://collective.xbloom.com/recipe/900001',
    })
  })

  it('never carries brew parameters into the catalogue', () => {
    const entry = mapHubItem(fixtures[0], 'coffee')

    for (const key of [
      'dose',
      'grinderSize',
      'rpm',
      'pourCount',
      'grandWater',
    ]) {
      expect(entry).not.toHaveProperty(key)
    }
  })

  it('unwraps tags that the hub double-encodes as JSON', () => {
    expect(mapHubItem(fixtures[1], 'coffee')?.processes).toEqual(['Washed'])
  })

  it('normalises growing regions from the origin, else from the title', () => {
    expect(
      mapHubItem({ ...fixtures[0], origin: ['埃塞 古吉', 'Huila'] }, 'coffee')
        ?.regions,
    ).toEqual(['Colombia', 'Colombia/Huila', 'Ethiopia', 'Ethiopia/Guji'])
    expect(
      mapHubItem(
        { ...fixtures[0], origin: [], recipeName: 'Kenya AA washed' },
        'coffee',
      )?.regions,
    ).toEqual(['Kenya'])
  })

  it('tolerates missing optional fields', () => {
    const entry = mapHubItem(
      {
        communityRecipeId: 1,
        recipeName: 'Bare',
        shareRecipeLink: 'https://share-h5.xbloom.com/?id=x',
      },
      'tea',
    )

    expect(entry).toMatchObject({
      author: 'Unknown',
      recipeId: null,
      official: false,
      machine: null,
      cupType: null,
      roast: null,
      origins: [],
      likes: 0,
      recipeType: 'tea',
    })
  })

  it('rejects items without a usable title or https share link', () => {
    expect(mapHubItem({ ...fixtures[0], recipeName: ' ' }, 'coffee')).toBeNull()
    expect(
      mapHubItem(
        { ...fixtures[0], shareRecipeLink: 'javascript:alert(1)' },
        'coffee',
      ),
    ).toBeNull()
  })
})

describe('fetchHubPage', () => {
  it('requests a page and returns its items and totals', async () => {
    const calls: { url: string; body: unknown }[] = []
    const fetcher = (async (url: string, init?: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init?.body)) })
      return Response.json({
        code: 200,
        data: { totalPage: 3, total: 9, list: fixtures },
      })
    }) as typeof fetch

    const page = await fetchHubPage(fetcher, 'tea', 2, 4)

    expect(page).toEqual({ totalPages: 3, total: 9, items: fixtures })
    expect(calls[0]?.url).toBe(
      'https://collective-api.xbloom.com/communityRecipe/index/page',
    )
    expect(calls[0]?.body).toMatchObject({
      pageIndex: 2,
      pageSize: 4,
      recipeType: 2,
    })
  })

  it('throws when the hub responds with an error', async () => {
    const fetcher = (async () =>
      new Response('nope', { status: 503 })) as unknown as typeof fetch

    await expect(fetchHubPage(fetcher, 'coffee', 1, 10)).rejects.toThrow('503')
  })
})
