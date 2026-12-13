import { describe, expect, it } from 'vitest'
import {
  coffeeDetailsSchema as detailsSchema,
  coffeeSchema as storedCoffeeSchema,
} from './iterations'

describe('the roaster’s page on coffee details', () => {
  const details = {
    name: 'Harvest Moon',
    roaster: 'Agro Coffee',
    roasterRegion: null,
    origin: null,
  }

  it('accepts a public https page, and treats empty as none', () => {
    expect(
      detailsSchema.parse({
        ...details,
        pageUrl: ' https://agrocoffee.com/products/harvest-moon-1 ',
      }).pageUrl,
    ).toBe('https://agrocoffee.com/products/harvest-moon-1')
    expect(detailsSchema.parse({ ...details, pageUrl: '' }).pageUrl).toBeNull()
    expect(
      detailsSchema.parse({ ...details, pageUrl: null }).pageUrl,
    ).toBeNull()
  })

  it('leaves the stored page alone when it is not mentioned', () => {
    expect('pageUrl' in detailsSchema.parse(details)).toBe(false)
  })

  it('refuses anything else', () => {
    for (const pageUrl of [
      'http://agrocoffee.com/x',
      'javascript:alert(1)',
      'agrocoffee.com',
    ]) {
      expect(detailsSchema.safeParse({ ...details, pageUrl }).success).toBe(
        false,
      )
    }
  })

  it('reads coffees stored before the page was kept', () => {
    expect(
      storedCoffeeSchema.parse({
        name: 'Old',
        origin: null,
        process: null,
        varietal: null,
        roast: null,
        flavor: null,
      }).pageUrl,
    ).toBeNull()
  })
})
