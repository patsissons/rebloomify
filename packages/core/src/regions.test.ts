import { describe, expect, it } from 'vitest'
import { growingRegions, regionLabel } from './regions'

describe('growingRegions', () => {
  it('recognises countries in any case, spelling or language', () => {
    expect(growingRegions(['COLOMBIA'])).toEqual(['Colombia'])
    expect(growingRegions(['Eucador'])).toEqual(['Ecuador'])
    expect(growingRegions(['埃塞俄比亚'])).toEqual(['Ethiopia'])
    expect(growingRegions(['ホンジュラス-Don Andres'])).toEqual(['Honduras'])
    expect(growingRegions(['البرازيل'])).toEqual(['Brazil'])
  })

  it('adds the country when only an area is named', () => {
    expect(growingRegions(['Huila'])).toEqual(['Colombia', 'Colombia/Huila'])
    expect(growingRegions(['云南保山'])).toEqual(['China', 'China/Yunnan'])
    expect(growingRegions(['North Sumatra (Single Origin)'])).toEqual([
      'Indonesia',
      'Indonesia/Sumatra',
    ])
    expect(growingRegions(['Narino'])).toEqual(['Colombia', 'Colombia/Nariño'])
  })

  it('finds every country in a blend, and both country and area', () => {
    expect(growingRegions(['Uganda ・Costa Rica ・Colombia'])).toEqual([
      'Colombia',
      'Costa Rica',
      'Uganda',
    ])
    expect(
      growingRegions(['Acevedo • San Adolfo • Huila • Colombia', '埃塞 古吉']),
    ).toEqual(['Colombia', 'Colombia/Huila', 'Ethiopia', 'Ethiopia/Guji'])
  })

  it('does not match names inside other words', () => {
    expect(growingRegions(['Indonesia'])).toEqual(['Indonesia'])
    expect(growingRegions(['Thailand'])).toEqual(['Thailand'])
    expect(growingRegions(['Javascript blend', 'Perugia'])).toEqual([])
  })

  it('returns nothing for values that name no place', () => {
    expect(growingRegions(['Various', 'Single Origin', 'N', '???'])).toEqual([])
    expect(growingRegions([])).toEqual([])
  })
})

describe('regionLabel', () => {
  it('is the most specific part of the region', () => {
    expect(regionLabel('Ethiopia/Guji')).toBe('Guji')
    expect(regionLabel('Ethiopia')).toBe('Ethiopia')
  })
})
