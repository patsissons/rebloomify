import { describe, expect, it } from 'vitest'
import type { BranchDetail, Recipe } from '@rebloomify/core'
import {
  branchPage,
  brewablePage,
  escapeHtml,
  notFoundPage,
  summarise,
} from './pages'

const recipe: Recipe = {
  machine: 'studio',
  cupType: 'omni',
  doseG: 15,
  ratio: 16,
  grindSize: 55,
  rpm: 100,
  bypass: null,
  pours: [
    {
      volumeMl: 45,
      temperatureC: 92,
      flowRateMlPerS: 3,
      pattern: 'circular',
      pauseS: 30,
      agitateBefore: false,
      agitateAfter: true,
    },
    {
      volumeMl: 195,
      temperatureC: 90,
      flowRateMlPerS: 3,
      pattern: 'spiral',
      pauseS: 0,
      agitateBefore: false,
      agitateAfter: false,
    },
  ],
}

const iteration = (id: string, message: string) => ({
  id,
  branchId: 'b1',
  parentId: null,
  authorId: 'u1',
  authorName: 'Ada <script>',
  message,
  recipe,
  createdAt: Date.UTC(2026, 10, 2),
  favourites: 0,
  brews: 0,
  rating: null,
  published: null,
})

const branch: BranchDetail = {
  id: 'b1',
  title: 'Juicy & <bright>',
  description: '',
  photoUrl: null,
  ownerId: 'u1',
  ownerName: 'Ada <script>',
  catalogEntryId: null,
  sourceUrl: null,
  coffee: {
    name: 'Yaye',
    roaster: 'Market Lane',
    roasterRegion: null,
    origin: 'Ethiopia',
    process: 'Washed',
    varietal: null,
    roast: null,
    flavor: null,
  },
  brewableId: 'c1',
  brews: 0,
  rating: null,
  iterationCount: 2,
  updatedAt: 0,
  iterations: [iteration('i1', ''), iteration('i2', 'Finer </li> grind')],
  forkedFrom: null,
  forks: [],
}

describe('escapeHtml and summarise', () => {
  it('escapes everything that could be read as markup', () => {
    expect(escapeHtml(`<a href="x">Tom & 'Jerry'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;',
    )
  })

  it('shortens long text at a word and flattens line breaks', () => {
    expect(summarise('one\n two')).toBe('one two')
    const long = summarise('word '.repeat(60))
    expect(long.length).toBeLessThanOrEqual(160)
    expect(long.endsWith('word…')).toBe(true)
  })
})

describe('branchPage', () => {
  const page = branchPage(branch)

  it('writes a summary from the recipe when the owner gave none', () => {
    expect(page.title).toBe('Juicy & <bright> — xBloom recipe | ReBloomify')
    expect(page.description).toBe(
      'Coffee recipe for the xBloom Studio, for Market Lane · Yaye. 15 g, 1:16, grind 55, 240 ml of water, 2 pours. By Ada <script>.',
    )
    expect(page.path).toBe('/branches/b1')
    expect(page.type).toBe('article')
  })

  it('escapes every piece of text it puts in the content', () => {
    expect(page.body).toContain('<h1>Juicy &amp; &lt;bright&gt;</h1>')
    expect(page.body).toContain('<a href="/users/u1">Ada &lt;script&gt;</a>')
    expect(page.body).toContain('Finer &lt;/li&gt; grind')
    expect(page.body).not.toContain('<script>')
    expect(page.body).not.toContain('<bright>')
  })

  it('shows the latest iteration, the history and the coffee', () => {
    expect(page.body).toContain('<h2>Recipe (iteration 2)</h2>')
    expect(page.body).toContain('<dt>Ratio</dt><dd>1:16</dd>')
    expect(page.body).toContain(
      '<li>Bloom: 45 ml at 92 °C, circular, 3 ml/s, pause 30 s, agitate after</li>',
    )
    expect(page.body).toContain('<h2>Iterations</h2>')
    expect(page.body).toContain('<a href="/reblooms/c1">Market Lane · Yaye</a>')
  })

  it('describes the recipe for search engines', () => {
    expect(page.jsonLd).toMatchObject({
      '@type': 'Recipe',
      name: 'Juicy & <bright>',
      author: { '@type': 'Person', name: 'Ada <script>' },
      recipeIngredient: ['15 g Market Lane · Yaye', '240 ml water'],
    })
  })

  it('words a tea recipe as tea, and uses the owner’s own description', () => {
    const tea = branchPage({
      ...branch,
      description: 'A gentle oolong.',
      iterations: [
        { ...iteration('i1', ''), recipe: { ...recipe, cupType: 'tea' } },
      ],
    })
    expect(tea.title).toBe('Juicy & <bright> — xBloom tea recipe | ReBloomify')
    expect(tea.description).toBe('A gentle oolong.')
    expect(tea.body).toContain('<li>Steep 1: ')
  })
})

describe('brewablePage and notFoundPage', () => {
  it('summarises a coffee with its counts', () => {
    const page = brewablePage(
      {
        id: 'c1',
        name: 'Yaye',
        roaster: 'Market Lane',
        roasterRegion: null,
        origin: 'Ethiopia',
        process: null,
        varietal: null,
        roast: null,
        kind: 'coffee',
        recipes: 2,
        brews: 1,
        rating: 4.25,
      },
      [],
    )
    expect(page.title).toBe('Market Lane · Yaye — xBloom recipes | ReBloomify')
    expect(page.description).toContain('2 recipes and 1 brew, rated 4.3 of 5')
    expect(page.body).toContain('<p>No recipes yet.</p>')
  })

  it('keeps a missing page out of search', () => {
    expect(notFoundPage('/branches/x', 'recipe')).toMatchObject({
      status: 404,
      noindex: true,
    })
  })
})
