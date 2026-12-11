import { describe, expect, it } from 'vitest'
import { mapShareRecord, parseShareLink } from './shareRecord'

// Shape of a real share record, with invented values.
const record = {
  result: 'success',
  shareMemberName: 'Sam',
  recipeVo: {
    tableId: 123456,
    theName: 'Guji  Natural dial-in',
    adaptedModel: 1,
    cupType: 2,
    dose: 15.0,
    grandWater: 14.0,
    grinderSize: 60.0,
    isSetGrinderSize: 1,
    rpm: 60,
    isEnableBypassWater: 2,
    pourCount: 2,
    pourList: [
      {
        theName: 'Bloom',
        volume: 55.0,
        temperature: 88.0,
        flowRate: 3.5,
        pattern: 2,
        pausing: 25,
        isEnableVibrationBefore: 2,
        isEnableVibrationAfter: 1,
      },
      {
        theName: 'Pour1',
        volume: 155.0,
        temperature: 93.33,
        flowRate: 3.0,
        pattern: 1,
        pausing: 6,
        isEnableVibrationBefore: 2,
        isEnableVibrationAfter: 2,
      },
    ],
    podsVo: {
      theName: 'Guji',
      origin: 'Ethiopia',
      process: 'Natural',
      varietal: ' ',
      roast: 1,
      flavor: 'Blueberry, Jasmine',
    },
  },
}

describe('mapShareRecord', () => {
  it('maps a share record to the canonical recipe', () => {
    const result = mapShareRecord(record)

    expect(result).toEqual({
      ok: true,
      shared: {
        externalId: '123456',
        title: 'Guji Natural dial-in',
        author: 'Sam',
        coffee: {
          name: 'Guji',
          origin: 'Ethiopia',
          process: 'Natural',
          varietal: null,
          roast: 1,
          flavor: 'Blueberry, Jasmine',
        },
        relatedOfficial: null,
        recipe: {
          machine: 'studio',
          cupType: 'omni',
          doseG: 15,
          ratio: 14,
          grindSize: 60,
          rpm: 60,
          bypass: null,
          pours: [
            {
              name: 'Bloom',
              volumeMl: 55,
              temperatureC: 88,
              flowRateMlPerS: 3.5,
              pattern: 'circular',
              pauseS: 25,
              agitateBefore: false,
              agitateAfter: true,
            },
            {
              name: 'Pour1',
              volumeMl: 155,
              temperatureC: 93.33,
              flowRateMlPerS: 3,
              pattern: 'centered',
              pauseS: 6,
              agitateBefore: false,
              agitateAfter: false,
            },
          ],
        },
      },
    })
  })

  it('reports the official recipe a community recipe relates to', () => {
    const result = mapShareRecord({
      ...record,
      relationSystemRecipeList: [
        {
          tableId: 85220,
          shareRecipeLink: 'https://share-h5.xbloom.com/?id=OFFICIAL',
        },
      ],
    })

    expect(result.ok && result.shared.relatedOfficial).toEqual({
      recipeId: '85220',
      shareUrl: 'https://share-h5.xbloom.com/?id=OFFICIAL',
    })
  })

  it('prefers the machine supplied by the caller over adaptedModel', () => {
    const result = mapShareRecord(record, 'original')

    expect(result.ok && result.shared.recipe.machine).toBe('original')
  })

  it('treats a disabled grinder as pre-ground and maps bypass water', () => {
    const result = mapShareRecord({
      ...record,
      recipeVo: {
        ...record.recipeVo,
        isSetGrinderSize: 2,
        isEnableBypassWater: 1,
        bypassVolume: 30,
        bypassTemp: 80,
      },
    })

    expect(result.ok && result.shared.recipe.grindSize).toBeNull()
    expect(result.ok && result.shared.recipe.bypass).toEqual({
      volumeMl: 30,
      temperatureC: 80,
    })
  })

  it.each([
    ['malformed', { nope: true }],
    ['tea-unsupported', { recipeVo: { ...record.recipeVo, cupType: 4 } }],
    ['no-pours', { recipeVo: { ...record.recipeVo, pourList: [] } }],
    [
      'invalid-recipe',
      {
        recipeVo: {
          ...record.recipeVo,
          pourList: [{ ...record.recipeVo.pourList[0], pattern: 9 }],
        },
      },
    ],
  ])('reports %s', (reason, raw) => {
    expect(mapShareRecord(raw)).toEqual({ ok: false, reason })
  })
})

describe('parseShareLink', () => {
  it('extracts the id from xBloom share links', () => {
    expect(
      parseShareLink('https://share-h5.xbloom.com/?id=UPpcEf17w0SNR5%3D%3D'),
    ).toBe('UPpcEf17w0SNR5==')
    expect(
      parseShareLink(' https://share-h5.xbloomcoffee.cn/?lang=en&id=abc '),
    ).toBe('abc')
  })

  it('rejects other hosts, plain http and links without an id', () => {
    expect(parseShareLink('https://evil.example/?id=abc')).toBeNull()
    expect(
      parseShareLink('https://share-h5.xbloom.com@evil.example/?id=abc'),
    ).toBeNull()
    expect(
      parseShareLink('https://share-h5.xbloom.com.evil.example/?id=abc'),
    ).toBeNull()
    expect(parseShareLink('http://share-h5.xbloom.com/?id=abc')).toBeNull()
    expect(parseShareLink('https://share-h5.xbloom.com/')).toBeNull()
    expect(parseShareLink('not a url')).toBeNull()
  })
})
