/**
 * Development and e2e only: a stand-in for xBloom's hub, so tests never
 * contact it. Compiled out of production builds.
 *
 * - A QR login is approved on the second status check (first: scanned).
 * - The session token is fixed; calls with any other token get the hub's
 *   "login timed out" reply.
 * - Submitted shares are remembered and can be read back at `/api/dev/hub-shares`.
 */
const DEV_TOKEN = 'dev-hub-session'
const polls = new Map<string, number>()
const shares: unknown[] = []

const reply = (data: unknown, code = 200, msg = 'ok') =>
  Response.json({ code, msg, data })

const criteria = {
  coffeeTypeList: [
    { name: 'Single Origin', value: '95' },
    { name: 'Blend', value: '96' },
  ],
  originList: [
    { name: 'Ethiopia', value: '5' },
    { name: 'Colombia', value: '4' },
    { name: 'Other', value: '0' },
  ],
  varietalList: [
    { name: 'Heirloom', value: '30' },
    { name: 'Bourbon', value: '23' },
  ],
  processingList: [
    { name: 'Natural', value: '86' },
    { name: 'Washed', value: '87' },
  ],
  roastList: [
    { name: 'Light Roast', value: '1' },
    { name: 'Medium Roast', value: '3' },
  ],
  flavorList: [
    { name: 'Blueberry', value: '70' },
    { name: 'Jasmine', value: '61' },
    { name: 'Honey', value: '60' },
  ],
}

export const devHubFetcher: typeof fetch = async (input, init) => {
  const path = new URL(String(input)).pathname
  const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
  const headers = new Headers(init?.headers)
  const signedIn = headers.get('Authorization') === `Bearer ${DEV_TOKEN}`

  switch (path) {
    case '/auth/qrLogin/create':
      return reply({ token: `dev-qr-${crypto.randomUUID()}` })
    case '/auth/qrLogin/status': {
      const code = String(body.token)
      if (code.includes('expired')) return reply({ status: 3 })
      const seen = (polls.get(code) ?? 0) + 1
      polls.set(code, seen)
      return seen < 2
        ? reply({ status: 1 })
        : reply({
            status: 2,
            loginUser: { token: DEV_TOKEN, userName: 'Hub Tester' },
          })
    }
    case '/communityRecipe/recipe/criteria':
      return reply(criteria)
    case '/share/analysis':
      if (!signedIn) return reply(null, 401, 'Login timed out')
      return String(body.shareLink).includes('TESTPUB1')
        ? reply({ recipeName: 'My Guji' })
        : reply(null, 500, 'The link could not be parsed')
    case '/share/safeShareCommunityRecipe':
      if (!signedIn) return reply(null, 401, 'Login timed out')
      shares.push(body)
      return reply('Shared')
    default:
      return reply(null, 404, 'Not found')
  }
}

/** What has been submitted to the stand-in hub, most recent last. */
export const devHubShares = (): unknown[] => shares
