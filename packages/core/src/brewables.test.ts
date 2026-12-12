import { describe, expect, it } from 'vitest'
import { createBranchSchema, STARTER_RECIPE } from './branches'
import {
  brewSchema,
  feedScopeSchema,
  formatRating,
  logBrewSchema,
  postCommentSchema,
  profileSchema,
} from './brews'
import {
  attachBrewableSchema,
  brewableKey,
  brewableLabel,
  describeBrewableChange,
  editBrewableSchema,
} from './brewables'

describe('brewableKey', () => {
  it('treats spellings that differ only in case, accents and punctuation as the same', () => {
    expect(brewableKey('Café  Granja – La Esperanza')).toBe(
      brewableKey('cafe granja la esperanza'),
    )
    expect(brewableKey(' Guji #3 (Natural) ')).toBe('guji 3 natural')
  })

  it('keeps letters from other scripts', () => {
    expect(brewableKey('エチオピア ナチュラル')).toBe('エチオピア ナチュラル')
  })

  it('is empty for nothing', () => {
    expect(brewableKey(null)).toBe('')
    expect(brewableKey(' — ')).toBe('')
  })
})

describe('brewableLabel', () => {
  it('puts the roaster first when it is known', () => {
    expect(brewableLabel({ name: 'Geometry', roaster: 'Onyx' })).toBe(
      'Onyx · Geometry',
    )
    expect(brewableLabel({ name: 'Geometry', roaster: null })).toBe('Geometry')
  })
})

describe('attachBrewableSchema', () => {
  it('accepts an existing coffee or a new name', () => {
    expect(
      attachBrewableSchema.safeParse({ brewableId: '01ABC' }).success,
    ).toBe(true)
    expect(attachBrewableSchema.parse({ name: ' Geometry ' })).toEqual({
      name: 'Geometry',
      roaster: null,
    })
    expect(attachBrewableSchema.safeParse({ name: '' }).success).toBe(false)
  })
})

describe('logBrewSchema', () => {
  it('defaults to an unrated brew with no notes', () => {
    expect(logBrewSchema.parse({})).toEqual({ rating: null, notes: '' })
  })

  it('only accepts whole ratings from 1 to 5', () => {
    expect(logBrewSchema.safeParse({ rating: 5 }).success).toBe(true)
    expect(logBrewSchema.safeParse({ rating: 0 }).success).toBe(false)
    expect(logBrewSchema.safeParse({ rating: 6 }).success).toBe(false)
    expect(logBrewSchema.safeParse({ rating: 3.5 }).success).toBe(false)
  })
})

describe('formatRating', () => {
  it('shows one decimal place, or nothing when unrated', () => {
    expect(formatRating(4)).toBe('4.0')
    expect(formatRating(4.26)).toBe('4.3')
    expect(formatRating(null)).toBeNull()
  })
})

describe('createBranchSchema', () => {
  const body = { title: 'Mine', recipe: STARTER_RECIPE }

  it('accepts one origin at most', () => {
    expect(createBranchSchema.safeParse(body).success).toBe(true)
    expect(
      createBranchSchema.safeParse({
        ...body,
        fromShareUrl: 'https://share-h5.xbloom.com/?id=abc',
      }).success,
    ).toBe(true)
    expect(
      createBranchSchema.safeParse({
        ...body,
        fromEntryId: 3,
        fromShareUrl: 'https://share-h5.xbloom.com/?id=abc',
      }).success,
    ).toBe(false)
  })
})

describe('editBrewableSchema', () => {
  it('trims text, clears blanks and needs a name', () => {
    const details = {
      name: ' Guji Natural ',
      roaster: '  ',
      roasterRegion: null,
      origin: 'Guji, Ethiopia',
      process: null,
      varietal: null,
      roast: 2,
    }
    expect(editBrewableSchema.parse(details)).toMatchObject({
      name: 'Guji Natural',
      roaster: null,
      origin: 'Guji, Ethiopia',
      roast: 2,
    })
    expect(
      editBrewableSchema.safeParse({ ...details, name: ' ' }).success,
    ).toBe(false)
    expect(editBrewableSchema.safeParse({ ...details, roast: 6 }).success).toBe(
      false,
    )
  })
})

describe('describeBrewableChange', () => {
  const change = {
    id: '1',
    userId: 'u',
    userName: 'Alex',
    createdAt: 0,
    mergedName: null,
  }

  it('names what an edit changed', () => {
    expect(
      describeBrewableChange({ ...change, kind: 'edit', fields: ['roaster'] }),
    ).toBe('Alex changed the roaster')
    expect(
      describeBrewableChange({
        ...change,
        kind: 'edit',
        fields: ['name', 'roasterRegion', 'origin'],
      }),
    ).toBe('Alex changed the name, roaster location and growing region')
    expect(
      describeBrewableChange({ ...change, kind: 'edit', fields: [] }),
    ).toBe('Alex edited the details')
  })

  it('names what was merged in', () => {
    expect(
      describeBrewableChange({
        ...change,
        kind: 'merge',
        fields: [],
        mergedName: 'Kenya AA',
      }),
    ).toBe('Alex merged “Kenya AA” into this')
  })
})

describe('feed schemas', () => {
  it('needs a comment to say something, within a limit', () => {
    expect(postCommentSchema.parse({ body: '  Nice one  ' }).body).toBe(
      'Nice one',
    )
    expect(postCommentSchema.safeParse({ body: '   ' }).success).toBe(false)
    expect(
      postCommentSchema.safeParse({ body: 'x'.repeat(1001) }).success,
    ).toBe(false)
  })

  it('knows two feeds', () => {
    expect(feedScopeSchema.safeParse('following').success).toBe(true)
    expect(feedScopeSchema.safeParse('mine').success).toBe(false)
  })

  it('reads brews and profiles sent without the newer details', () => {
    const brew = brewSchema.parse({
      id: 'w',
      iterationId: 'i',
      branchId: 'b',
      branchTitle: 'Recipe',
      number: 1,
      userId: 'u',
      userName: 'Alex',
      userPicture: null,
      rating: null,
      notes: '',
      brewedAt: 0,
    })
    expect(brew).toMatchObject({
      photoUrl: null,
      likes: 0,
      comments: 0,
      liked: false,
      headline: '',
    })
    const profile = profileSchema.parse({
      user: { id: 'u', name: 'Alex', picture: null, joinedAt: 0 },
      branches: [],
      brews: [],
    })
    expect(profile.followerCount).toBe(0)
    expect(profile.stats.top).toEqual([])
  })
})
