import { z } from 'zod'
import type { HubCriteria, HubShare } from '@rebloomify/core'

/**
 * Calls to xBloom's Recipe Hub (collective.xbloom.com) made on behalf of a
 * user who has connected their account, at their request. These are the
 * same calls the hub's own website makes; they are undocumented and may
 * change, in which case sharing falls back to the user doing it by hand.
 */
const HUB_API = 'https://collective-api.xbloom.com'

const envelope = z.object({
  code: z.number(),
  msg: z.string().nullish(),
  data: z.unknown().optional(),
})

export class HubError extends Error {
  constructor(
    /** The hub's own code; 401 means the session has ended. */
    readonly code: number,
    message: string,
  ) {
    super(message)
  }
}

async function call(
  fetcher: typeof fetch,
  path: string,
  body: unknown,
  token?: string,
): Promise<unknown> {
  let response: Response
  try {
    response = await fetcher(`${HUB_API}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        LanguageType: '0',
        'User-Agent': 'rebloomify/1.0 (+https://rebloomify.com)',
        ...(token ? { Token: token, Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    })
  } catch {
    throw new HubError(0, 'The xBloom hub could not be reached')
  }
  const parsed = envelope.safeParse(await response.json().catch(() => null))
  if (!parsed.success) {
    throw new HubError(response.status, 'Unexpected reply from the xBloom hub')
  }
  if (parsed.data.code !== 200) {
    throw new HubError(
      parsed.data.code,
      parsed.data.msg || 'The xBloom hub refused',
    )
  }
  return parsed.data.data
}

/** Start a "scan this in the xBloom app" login; returns the code to show. */
export async function createQrLogin(fetcher: typeof fetch): Promise<string> {
  const data = z
    .object({ token: z.string().min(1) })
    .parse(await call(fetcher, '/auth/qrLogin/create', {}))
  return data.token
}

export type QrLoginStatus =
  | { status: 'waiting' | 'scanned' | 'expired' }
  | { status: 'approved'; token: string; userName: string | null }

export async function qrLoginStatus(
  fetcher: typeof fetch,
  code: string,
): Promise<QrLoginStatus> {
  const data = z
    .object({
      status: z.number(),
      loginUser: z
        .object({ token: z.string().min(1), userName: z.string().nullish() })
        .nullish(),
    })
    .parse(await call(fetcher, '/auth/qrLogin/status', { token: code }))
  if (data.status === 0) return { status: 'waiting' }
  if (data.status === 1) return { status: 'scanned' }
  if (data.status === 2 && data.loginUser) {
    return {
      status: 'approved',
      token: data.loginUser.token,
      userName: data.loginUser.userName ?? null,
    }
  }
  return { status: 'expired' }
}

const options = z
  .array(z.object({ name: z.string(), value: z.coerce.string() }))
  .default([])

/** The choices the hub offers in its share form. No account needed. */
export async function fetchHubCriteria(
  fetcher: typeof fetch,
): Promise<HubCriteria> {
  const data = z
    .object({
      coffeeTypeList: options,
      originList: options,
      varietalList: options,
      processingList: options,
      roastList: options,
      flavorList: options,
    })
    .parse(await call(fetcher, '/communityRecipe/recipe/criteria', {}))
  // "0" is the hub's "other, typed by hand" choice, which this form does
  // not offer.
  const known = (list: z.infer<typeof options>) =>
    list.filter((option) => option.value !== '0')
  return {
    coffeeTypes: known(data.coffeeTypeList),
    origins: known(data.originList),
    varietals: known(data.varietalList),
    processes: known(data.processingList),
    roasts: known(data.roastList),
    flavors: known(data.flavorList),
  }
}

/**
 * Share a recipe on the hub from its xBloom share link, exactly as the
 * hub's own form does: the hub reads the brew parameters from the link
 * itself; only the bean details come from here.
 */
export async function shareOnHub(
  fetcher: typeof fetch,
  token: string,
  shareLink: string,
  details: HubShare,
): Promise<void> {
  // The hub's form parses the link first; do the same so a link the hub
  // cannot read fails here with its message, before anything is submitted.
  await call(fetcher, '/share/analysis', { shareLink }, token)
  await call(
    fetcher,
    '/share/safeShareCommunityRecipe',
    {
      shareLink,
      recipeName: details.recipeName,
      coffeeTypeId: details.coffeeTypeId,
      originIdList: details.originIds,
      varietalIdList: details.varietalIds,
      processIdList: details.processIds,
      flavorIdList: details.flavorIds,
      roast: details.roast,
      introduce: details.description,
      imageUrl: null,
      reviewId: null,
    },
    token,
  )
}
