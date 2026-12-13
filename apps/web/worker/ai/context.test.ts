// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { STARTER_RECIPE, type DraftRecipeRequest } from '@rebloomify/core'
import type { SessionUser } from '../auth/sessions'
import { createBranch } from '../branches/store'
import { logBrew } from '../brews/store'
import { testDatabase, testUser } from '../testing/d1'
import { devAiFetcher } from './devAiFetcher'
import { pageText, readPage, similarRecipes } from './context'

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
    const made = await createBranch(db, user, {
      title: `Recipe for ${name}`,
      recipe: { ...STARTER_RECIPE, doseG },
      message: '',
      description: '',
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
    const row = await db
      .prepare('SELECT brewable_id FROM branches WHERE id = ?1')
      .bind(made!.branchId)
      .first<{ brewable_id: string }>()
    return { ...made!, brewableId: row!.brewable_id }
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
    await createBranch(db, user, {
      title: 'Mine',
      recipe: STARTER_RECIPE,
      message: '',
      description: '',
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
