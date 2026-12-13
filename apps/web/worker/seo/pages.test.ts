import { describe, expect, it } from 'vitest'
import type {
  Brewable,
  Iteration,
  Recipe,
  RecipeDetail,
} from '@rebloomify/core'
import {
  brewPage,
  brewablePage,
  feedPage,
  escapeHtml,
  notFoundPage,
  profilePage,
  recipePage,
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

const brewable: Brewable = {
  id: 'c1',
  name: 'Yaye <b>',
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
  pageUrl: null,
  flavor: null,
  photoUrl: '/api/media/reblooms/c1/bag.jpg',
  photoCrop: null,
  photoPreviewUrl: null,
  imported: false,
  rootIterationId: 'i1',
  createdBy: 'u1',
  createdByName: 'Ada <script>',
}

const iteration = (id: string, more: Partial<Iteration> = {}): Iteration => ({
  id,
  code: 'K7M29QXA',
  brewableId: 'c1',
  baseId: null,
  ownerId: 'u1',
  authorName: 'Ada <script>',
  name: '',
  message: '',
  recipe,
  createdAt: Date.UTC(2026, 10, 2),
  updatedAt: Date.UTC(2026, 10, 2),
  imported: false,
  sourceUrl: null,
  catalogEntryId: null,
  favourites: 0,
  brews: 0,
  rating: null,
  published: null,
  coffee: {
    id: 'c1',
    name: 'Yaye <b>',
    roaster: 'Market Lane',
    kind: 'coffee',
    photoUrl: null,
  },
  ...more,
})

const root = iteration('i1')
const second = iteration('i2', {
  baseId: 'i1',
  name: 'Juicy & <bright>',
  message: '',
})
const detail: RecipeDetail = {
  iteration: second,
  brewable,
  brewableEditBlock: 'forbidden',
  lineage: [root, second],
  children: [
    iteration('i3', {
      baseId: 'i2',
      name: 'Finer </li> grind',
      ownerId: 'u2',
      authorName: 'Bo',
      brews: 2,
      rating: 4,
    }),
  ],
  editBlock: 'forbidden',
  deleteBlock: 'forbidden',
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

describe('recipePage', () => {
  const page = recipePage(detail)

  it('writes a summary from the recipe when its author gave no notes', () => {
    expect(page.title).toBe(
      'Juicy & <bright> for Market Lane · Yaye <b> — xBloom recipe | ReBloomify',
    )
    expect(page.description).toBe(
      'Coffee recipe for the xBloom Studio, for Market Lane · Yaye <b>. 15 g, 1:16, grind 55, 240 ml of water, 2 pours. By Ada <script>.',
    )
    expect(page.path).toBe('/recipes/i2')
    expect(page.type).toBe('article')
    expect(page.image).toBe('/api/media/reblooms/c1/bag.jpg')
    // A cropped photo's copy is the picture, when it has one.
    expect(
      recipePage({
        ...detail,
        brewable: {
          ...detail.brewable,
          photoPreviewUrl: '/api/media/reblooms/c1/cut.jpg',
        },
      }).image,
    ).toBe('/api/media/reblooms/c1/cut.jpg')
  })

  it('escapes every piece of text it puts in the content', () => {
    expect(page.body).toContain(
      '<h1>Juicy &amp; &lt;bright&gt; for Market Lane · Yaye &lt;b&gt;</h1>',
    )
    expect(page.body).toContain('<a href="/users/u1">Ada &lt;script&gt;</a>')
    expect(page.body).toContain('Finer &lt;/li&gt; grind')
    expect(page.body).not.toContain('<script>')
    expect(page.body).not.toContain('<bright>')
    expect(page.body).not.toContain('<b>')
  })

  it('shows the recipe, what it is based on, what follows and the coffee', () => {
    expect(page.body).toContain('<h2>Recipe</h2>')
    expect(page.body).toContain('<dt>Ratio</dt><dd>1:16</dd>')
    expect(page.body).toContain(
      '<li>Bloom: 45 ml at 92 °C, circular, 3 ml/s, pause 30 s, agitate after</li>',
    )
    expect(page.body).toContain(
      'Based on <a href="/recipes/i1">Original recipe by Ada &lt;script&gt;</a>',
    )
    expect(page.body).toContain('<h2>Recipes based on this one</h2>')
    expect(page.body).toContain('<a href="/recipes/i3">')
    expect(page.body).toContain(
      '<a href="/reblooms/c1">Market Lane · Yaye &lt;b&gt;</a>',
    )
  })

  it('describes the recipe for search engines', () => {
    expect(page.jsonLd).toMatchObject({
      '@type': 'Recipe',
      name: 'Juicy & <bright> for Market Lane · Yaye <b>',
      author: { '@type': 'Person', name: 'Ada <script>' },
      recipeIngredient: ['15 g Market Lane · Yaye <b>', '240 ml water'],
    })
  })

  it('words a tea recipe as tea, uses the author’s notes, and credits xBloom’s own', () => {
    const tea = recipePage({
      ...detail,
      lineage: [root],
      children: [],
      iteration: iteration('i1', {
        message: 'A gentle oolong.',
        recipe: { ...recipe, cupType: 'tea' },
        imported: true,
        sourceUrl: 'https://collective.xbloom.com/recipe/1',
      }),
    })
    expect(tea.title).toBe(
      'Original recipe for Market Lane · Yaye <b> — xBloom tea recipe | ReBloomify',
    )
    expect(tea.description).toBe('A gentle oolong.')
    expect(tea.body).toContain('<li>Steep 1: ')
    expect(tea.body).toContain('As published on xBloom by Ada &lt;script&gt;')
    expect(tea.body).toContain('View the original on xBloom')
    expect(tea.body).not.toContain('Based on')
  })
})

describe('brewablePage and notFoundPage', () => {
  it('summarises a coffee with its counts', () => {
    const page = brewablePage({ ...brewable, name: 'Yaye' }, [])
    expect(page.title).toBe('Market Lane · Yaye — xBloom recipes | ReBloomify')
    expect(page.description).toContain('2 recipes and 1 brew, rated 4.3 of 5')
    expect(page.body).toContain('<p>No recipes yet.</p>')
  })

  it('keeps a missing page out of search', () => {
    expect(notFoundPage('/recipes/x', 'recipe')).toMatchObject({
      status: 404,
      noindex: true,
    })
  })
})

describe('brewPage and feedPage', () => {
  const brew = {
    id: 'w1',
    iterationId: 'i1',
    recipeLabel: 'Juicy & <bright>',
    userId: 'u1',
    userName: 'Ada <script>',
    userPicture: null,
    rating: 4,
    notes: 'Peach & "cream"',
    brewedAt: 0,
    photoUrl: '/api/media/brews/w1/p.jpg',
    headline: '15 g, 1:16, grind 55, 240 ml of water, 2 pours',
    brewableId: 'c1',
    brewableLabel: 'Roaster · Guji <b>',
    likes: 0,
    comments: 1,
    liked: false,
  }
  const comment = {
    id: 'm1',
    brewId: 'w1',
    userId: 'u2',
    userName: 'Bo',
    userPicture: null,
    body: '<img onerror=x>',
    createdAt: 0,
  }

  it('describes a brew with every piece of text escaped', () => {
    const page = brewPage(brew, [comment])
    expect(page.title).toBe(
      'Ada <script> brewed Roaster · Guji <b> | ReBloomify',
    )
    expect(page.path).toBe('/brews/w1')
    expect(page.image).toBe('/api/media/brews/w1/p.jpg')
    expect(page.description).toContain('rated 4 of 5')
    expect(page.body).toContain('Ada &lt;script&gt;')
    expect(page.body).toContain('Peach &amp; &quot;cream&quot;')
    expect(page.body).toContain('Roaster · Guji &lt;b&gt;')
    expect(page.body).toContain('Bo: &lt;img onerror=x&gt;')
    expect(page.body).not.toContain('<script>')
    expect(page.body).not.toContain('<img')
  })

  it('lists the latest brews on the feed, or says there are none', () => {
    expect(feedPage([brew]).body).toContain(
      '<a href="/recipes/i1">Juicy &amp; &lt;bright&gt; for Roaster · Guji &lt;b&gt;</a>',
    )
    expect(feedPage([]).body).toContain('Nobody has logged a brew yet.')
  })
})

describe('profilePage', () => {
  const person = { id: 'u1', name: 'Ada <script>', picture: null, joinedAt: 0 }

  it('is indexed at the username address when the person has one', () => {
    expect(profilePage({ ...person, username: 'ada' }, []).path).toBe('/u/ada')
    expect(profilePage({ ...person, username: null }, []).path).toBe(
      '/users/u1',
    )
  })

  it('escapes the name', () => {
    const page = profilePage({ ...person, username: null }, [])
    expect(page.body).toContain('<h1>Ada &lt;script&gt;</h1>')
  })
})
