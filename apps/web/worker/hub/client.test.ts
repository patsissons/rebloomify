// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  createQrLogin,
  fetchHubCriteria,
  HubError,
  qrLoginStatus,
  shareOnHub,
} from './client'
import { devHubFetcher, devHubShares } from './devHubFetcher'

const details = {
  recipeName: 'My Guji',
  coffeeTypeId: '95',
  originIds: ['5'],
  varietalIds: ['30'],
  processIds: ['86'],
  flavorIds: ['70', '61'],
  roast: 1,
  description: 'Bright and sweet.',
}
const link = 'https://share-h5.xbloom.com/?id=TESTPUB1%3D%3D'

describe('hub client (against the stand-in hub)', () => {
  it('walks a QR login from scanned to approved', async () => {
    const code = await createQrLogin(devHubFetcher)

    expect(await qrLoginStatus(devHubFetcher, code)).toEqual({
      status: 'scanned',
    })
    expect(await qrLoginStatus(devHubFetcher, code)).toEqual({
      status: 'approved',
      token: 'dev-hub-session',
      userName: 'Hub Tester',
    })
  })

  it('reports an expired code', async () => {
    expect(await qrLoginStatus(devHubFetcher, 'dev-qr-expired')).toEqual({
      status: 'expired',
    })
  })

  it('loads the form choices without the hub’s free-text "other" option', async () => {
    const criteria = await fetchHubCriteria(devHubFetcher)

    expect(criteria.origins).toEqual([
      { name: 'Ethiopia', value: '5' },
      { name: 'Colombia', value: '4' },
    ])
    expect(criteria.flavors.map((flavor) => flavor.name)).toContain('Blueberry')
  })

  it('submits the share link with the bean details, in the hub’s field names', async () => {
    await shareOnHub(devHubFetcher, 'dev-hub-session', link, details)

    expect(devHubShares().at(-1)).toEqual({
      shareLink: link,
      recipeName: 'My Guji',
      coffeeTypeId: '95',
      originIdList: ['5'],
      varietalIdList: ['30'],
      processIdList: ['86'],
      flavorIdList: ['70', '61'],
      roast: 1,
      introduce: 'Bright and sweet.',
      imageUrl: null,
      reviewId: null,
    })
  })

  it('reports an ended session as code 401 and submits nothing', async () => {
    const before = devHubShares().length

    const error = await shareOnHub(devHubFetcher, 'stale', link, details).catch(
      (caught: unknown) => caught,
    )

    expect(error).toBeInstanceOf(HubError)
    expect((error as HubError).code).toBe(401)
    expect(devHubShares()).toHaveLength(before)
  })

  it('stops before submitting when the hub cannot read the link', async () => {
    const before = devHubShares().length

    await expect(
      shareOnHub(
        devHubFetcher,
        'dev-hub-session',
        'https://share-h5.xbloom.com/?id=UNKNOWN',
        details,
      ),
    ).rejects.toThrow('could not be parsed')
    expect(devHubShares()).toHaveLength(before)
  })

  it('treats an unreachable hub as an error, not a crash', async () => {
    const offline = (async () => {
      throw new Error('offline')
    }) as unknown as typeof fetch

    await expect(createQrLogin(offline)).rejects.toBeInstanceOf(HubError)
  })
})
