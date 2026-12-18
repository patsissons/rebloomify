// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { STARTER_RECIPE, type DraftRecipeRequest } from '@rebloomify/core'
import type { SessionUser } from '../auth/sessions'
import { createIteration } from '../recipes/store'
import { logBrew } from '../brews/store'
import { testDatabase, testUser } from '../testing/d1'
import { devAiFetcher } from './devAiFetcher'
import {
  officialLines,
  pagePhotoUrl,
  pageText,
  rankCatalogEntries,
  readPage,
  readPagePhoto,
  recipeDetail,
  similarCatalogEntries,
  similarRecipes,
  type CatalogCandidate,
} from './context'

describe('pageText', () => {
  const html = `<html><head><title>Harvest Moon &ndash; Agro</title>
    <meta property="og:description" content="Dark &amp; sweet.">
    <script>var secret = "ignore me"</script><style>p { color: red }</style>
    </head><body><nav>${'Menu item. '.repeat(60)}</nav>
    <h1>Harvest Moon</h1><p>Dark roast.<br>Brew at 93&deg;C, 1:16.</p>
    <!-- hidden --></body></html>`

  it('keeps the title, the description and the readable text', () => {
    const page = pageText(html, null)
    expect(page.title).toBe('Harvest Moon – Agro'.replace('–', '&ndash;'))
    expect(page.text).toContain('Dark & sweet.')
    expect(page.text).toContain('Dark roast. Brew at 93°C, 1:16.')
    expect(page.text).not.toContain('ignore me')
    expect(page.text).not.toContain('color: red')
    expect(page.text).not.toContain('hidden')
  })

  it('starts near the coffee’s name, past the menus', () => {
    const page = pageText(html, 'harvest moon')
    expect(page.text.indexOf('Dark roast')).toBeLessThan(400)
  })

  it('never hands over more than a few thousand characters', () => {
    const page = pageText(`<p>${'word '.repeat(5000)}</p>`, null)
    expect(page.text.length).toBeLessThanOrEqual(5000)
  })
})

describe('readPage', () => {
  it('reads a page (through the stand-in, never the real web)', async () => {
    const page = await readPage(
      devAiFetcher,
      'https://roaster.test/la-esperanza',
      'La Esperanza Lot 12',
    )
    expect(page).toMatchObject({ url: 'https://roaster.test/la-esperanza' })
    expect('text' in page && page.text).toContain(
      'Brew guide: 16 g of coffee to 250 ml of water at 94°C.',
    )
  })

  it('says why a page could not be read', async () => {
    expect(
      await readPage(devAiFetcher, 'https://roaster.test/missing', null),
    ).toEqual({ problem: 'The page answered with an error (404).' })
    const down = (async () => {
      throw new Error('offline')
    }) as typeof fetch
    expect(await readPage(down, 'https://roaster.test/x', null)).toEqual({
      problem: 'The page could not be reached.',
    })
    const image = (async () =>
      new Response('x', {
        headers: { 'Content-Type': 'image/png' },
      })) as typeof fetch
    expect(await readPage(image, 'https://roaster.test/x', null)).toEqual({
      problem: 'The address is not a web page.',
    })
  })

  it('refuses addresses that are not public web pages, without fetching', async () => {
    let calls = 0
    const spy = (async () => {
      calls += 1
      return new Response('')
    }) as typeof fetch
    for (const url of [
      'http://roaster.test/x',
      'https://127.0.0.1/x',
      'https://localhost/x',
      'https://user:pass@roaster.test/x',
      'file:///etc/passwd',
    ]) {
      expect(await readPage(spy, url, null)).toEqual({
        problem: 'The address is not a web page.',
      })
    }
    expect(calls).toBe(0)
  })
})

describe('similarRecipes', () => {
  let db: D1Database
  let user: SessionUser

  const add = async (
    name: string,
    details: { process?: string; origin?: string; roast?: number },
    doseG = 15,
  ) => {
    const made = await createIteration(db, user, {
      name: `Recipe for ${name}`,
      recipe: { ...STARTER_RECIPE, doseG },
      message: '',
      coffee: {
        name,
        roaster: 'Some Roaster',
        roasterRegion: null,
        origin: details.origin ?? null,
        process: details.process ?? null,
        varietal: null,
        roast: details.roast ?? null,
      },
    })
    if (!made.ok) throw new Error(made.reason)
    return made
  }

  const wanted: DraftRecipeRequest = {
    kind: 'coffee',
    name: 'Harvest Moon',
    roaster: 'Agro Coffee',
    origin: 'Peru, Sumatra',
    process: 'Washed',
    varietal: null,
    roast: 5,
    url: null,
    doseG: null,
    evidence: [],
    givenNotes: null,
    base: null,
  }

  beforeEach(async () => {
    db = await testDatabase()
    user = {
      id: await testUser(db, 'Alex'),
      username: null,
      name: 'Alex',
      picture: null,
      provider: 'dev',
    }
  })

  it('prefers the same process and roast, then a shared growing region', async () => {
    const twin = await add('Dark Washed Peru', {
      process: 'washed',
      origin: 'Cajamarca, Peru',
      roast: 5,
    })
    await add('Light Natural Ethiopia', {
      process: 'Natural',
      origin: 'Guji, Ethiopia',
      roast: 1,
    })
    const near = await add('Medium-dark Washed', {
      process: 'Washed',
      roast: 4,
    })

    const similar = await similarRecipes(db, wanted)
    expect(similar.map((item) => item.brewableId)).toEqual([
      twin.brewableId,
      near.brewableId,
    ])
    expect(similar[0]!.label).toBe('Some Roaster · Dark Washed Peru')
    expect(similar[0]!.summary).toContain(
      '(washed, Cajamarca, Peru, Dark roast): 15 g, 1:16, grind',
    )
    expect(similar[0]!.summary).toContain('Pours: ')
  })

  it('leaves out the coffee itself and gives one recipe per coffee: the most brewed', async () => {
    await createIteration(db, user, {
      name: 'Mine',
      recipe: STARTER_RECIPE,
      message: '',
      coffee: {
        name: 'Harvest Moon',
        roaster: 'Agro Coffee',
        roasterRegion: null,
        origin: 'Peru',
        process: 'Washed',
        varietal: null,
      },
    })
    await add('Shared Coffee', { process: 'Washed', roast: 5 }, 14)
    const popular = await add('Shared Coffee', {}, 18)
    await logBrew(db, user, popular.iterationId, { rating: 5, notes: '' })

    const similar = await similarRecipes(db, wanted)
    expect(similar).toHaveLength(1)
    expect(similar[0]!.summary).toContain('18 g')
  })

  it('finds nothing when nothing is alike', async () => {
    await add('Unrelated', { process: 'Natural', roast: 1 })
    expect(await similarRecipes(db, wanted)).toEqual([])
  })
})

describe('rankCatalogEntries', () => {
  const entry = (
    id: number,
    details: Partial<CatalogCandidate>,
  ): CatalogCandidate => ({
    id,
    title: `Entry ${id}`,
    shareUrl: `https://share-h5.xbloom.com/?id=TEST${id}`,
    roast: null,
    regions: [],
    processes: [],
    varietals: [],
    likes: 0,
    ...details,
  })
  const coffee = {
    roast: 4,
    process: 'Washed, Wet Hulled',
    origin: 'Peru, Sumatra',
    varietal: null,
  }

  it('puts the same roast and process first, then shared regions, then likes', () => {
    const rows = [
      entry(1, { roast: 1, processes: ['Natural'] }),
      entry(2, { roast: 4, processes: ['Wet Hulled'], likes: 1 }),
      entry(3, { roast: 4, processes: ['wet hulled'], likes: 9 }),
      entry(4, {
        roast: 4,
        processes: ['Washed'],
        regions: ['Indonesia', 'Indonesia/Sumatra'],
      }),
      entry(5, { roast: 3 }),
    ]
    expect(rankCatalogEntries(rows, coffee, 3).map((row) => row.id)).toEqual([
      4, 3, 2,
    ])
  })

  it('returns nothing when nothing is alike', () => {
    expect(
      rankCatalogEntries(
        [entry(1, { roast: 1, processes: ['Natural'] })],
        coffee,
        5,
      ),
    ).toEqual([])
  })
})

describe('similarCatalogEntries', () => {
  it('looks only at xBloom’s own Studio coffee recipes', async () => {
    const db = await testDatabase()
    await db
      .prepare(
        `INSERT INTO sources (id, name, url) VALUES ('s', 'S', 'https://s.test')`,
      )
      .run()
    const add = (
      externalId: string,
      official: number,
      machine: string,
      recipeType: string,
    ) =>
      db
        .prepare(
          `INSERT INTO catalog_entries (source_id, external_id, title, author,
             official, recipe_type, machine, roast, regions, origins, varietals,
             processes, flavors, likes, share_url, source_url, first_seen_at,
             last_seen_at)
           VALUES ('s', ?1, ?1, 'xBloom', ?2, ?4, ?3, 4, '["Peru"]', '[]', '[]',
             '["Washed"]', '[]', 1, 'https://share-h5.xbloom.com/?id=TESTAAAA',
             'https://s.test', 0, 0)`,
        )
        .bind(externalId, official, machine, recipeType)
        .run()
    await add('official-studio', 1, 'studio', 'coffee')
    await add('community', 0, 'studio', 'coffee')
    await add('original', 1, 'original', 'coffee')
    await add('tea', 1, 'studio', 'tea')

    const wanted: DraftRecipeRequest = {
      kind: 'coffee',
      name: 'Harvest Moon',
      roaster: null,
      origin: 'Peru',
      process: 'Washed',
      varietal: null,
      roast: 4,
      url: null,
      doseG: null,
      evidence: [],
      givenNotes: null,
      base: null,
    }
    const found = await similarCatalogEntries(db, wanted, 5)
    expect(found.map((row) => row.title)).toEqual(['official-studio'])
    expect(
      await similarCatalogEntries(db, { ...wanted, kind: 'tea' }, 5),
    ).toEqual([])
  })
})

describe('recipeDetail', () => {
  it('gives every pour in full, and the bypass', () => {
    const lines = recipeDetail({
      ...STARTER_RECIPE,
      rpm: 80,
      bypass: { volumeMl: 30, temperatureC: 90 },
      pours: [
        {
          volumeMl: 45,
          temperatureC: 92,
          flowRateMlPerS: 3.4,
          pattern: 'spiral',
          pauseS: 30,
          agitateBefore: true,
          agitateAfter: true,
        },
        {
          volumeMl: 195,
          temperatureC: 90,
          flowRateMlPerS: 3,
          pattern: 'circular',
          pauseS: 0,
          agitateBefore: false,
          agitateAfter: false,
        },
      ],
    })
    expect(lines[0]).toContain('grinder speed 80 RPM')
    expect(lines.slice(1)).toEqual([
      '1. 45 ml at 92 C, 3.4 ml/s, spiral, agitated before and after, then 30 s',
      '2. 195 ml at 90 C, 3 ml/s, circular, then 0 s',
      'Bypass: 30 ml at 90 C added to the cup afterwards (kept as it is).',
    ])
    // Nothing is said of a bypass or a grinder the recipe does not use.
    expect(
      recipeDetail({ ...STARTER_RECIPE, rpm: null, bypass: null }),
    ).toHaveLength(1 + STARTER_RECIPE.pours.length)
  })
})

describe('officialLines', () => {
  it('describes each recipe in one line', () => {
    expect(
      officialLines([
        {
          entryId: 3,
          title: 'Sumatra Wet Hulled',
          recipe: STARTER_RECIPE,
          roast: 5,
          process: 'Wet Hulled',
          origin: null,
        },
      ]),
    ).toEqual([
      {
        entryId: 3,
        title: 'Sumatra Wet Hulled',
        summary: expect.stringMatching(
          /^Sumatra Wet Hulled \(Wet Hulled, Dark roast\): 15 g, 1:16, grind .* RPM\. Pours: .* ml at .* C, .*, then .* s\.$/,
        ) as string,
      },
    ])
  })
})

describe('pagePhotoUrl', () => {
  const page = 'https://roaster.test/products/harvest-moon'

  it('takes the picture a page puts forward, as an https address', () => {
    expect(
      pagePhotoUrl(
        `<meta property="og:image" content="http://roaster.test/cdn/a.png?v=1&amp;width=1200">
         <meta property="og:image:secure_url" content="https://roaster.test/cdn/b.png">`,
        page,
      ),
    ).toBe('https://roaster.test/cdn/b.png')
    expect(
      pagePhotoUrl(
        '<meta content="//cdn.roaster.test/a.png?v=1&amp;w=2" property="og:image">',
        page,
      ),
    ).toBe('https://cdn.roaster.test/a.png?v=1&w=2')
    expect(
      pagePhotoUrl('<meta name="twitter:image" content="/img/c.jpg">', page),
    ).toBe('https://roaster.test/img/c.jpg')
  })

  it('finds nothing where there is nothing usable', () => {
    expect(pagePhotoUrl('<p>No pictures</p>', page)).toBeNull()
    expect(
      pagePhotoUrl(
        '<meta property="og:image" content="data:image/png;base64,AA">',
        page,
      ),
    ).toBeNull()
    expect(
      pagePhotoUrl(
        '<meta property="og:image" content="https://127.0.0.1/a.png">',
        page,
      ),
    ).toBeNull()
  })
})

describe('readPagePhoto', () => {
  it('fetches the photo on a page (through the stand-in)', async () => {
    const photo = await readPagePhoto(
      devAiFetcher,
      'https://roaster.test/la-esperanza',
    )
    expect(photo).toMatchObject({ type: 'image/png' })
    expect('bytes' in photo && photo.bytes.byteLength).toBeGreaterThan(50)
  })

  it('says why there is no photo to use', async () => {
    expect(
      await readPagePhoto(devAiFetcher, 'https://roaster.test/no-photo'),
    ).toEqual({ problem: 'The page does not offer a photo.' })
    expect(
      await readPagePhoto(devAiFetcher, 'https://roaster.test/missing'),
    ).toEqual({ problem: 'The page answered with an error (404).' })
    expect(await readPagePhoto(devAiFetcher, 'http://roaster.test/x')).toEqual({
      problem: 'The address is not a web page.',
    })
    // A page whose "photo" is not an image.
    const html = (async (input: RequestInfo | URL) =>
      String(input).endsWith('.png')
        ? new Response('<html>', { headers: { 'Content-Type': 'text/html' } })
        : new Response(
            '<meta property="og:image" content="https://roaster.test/a.png">',
          )) as typeof fetch
    expect(await readPagePhoto(html, 'https://roaster.test/x')).toEqual({
      problem: 'The page’s photo could not be used.',
    })
  })
})
