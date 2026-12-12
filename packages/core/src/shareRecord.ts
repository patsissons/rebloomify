import { z } from 'zod'
import {
  recipeSchema,
  type CupType,
  type Machine,
  type PourPattern,
  type Recipe,
} from './recipe'

/**
 * Maps an xBloom share record (the JSON behind a share-h5.xbloom.com link)
 * to the canonical recipe.
 *
 * Two numeric codes are still to be confirmed on real hardware:
 * - `pattern`: 1 centered, 2 circular, 3 spiral (community sources disagree).
 * - `adaptedModel`: 1 Studio, 2 Original. Pass `machine` when it is known
 *   from elsewhere (e.g. the catalogue entry) to avoid relying on this.
 */

const flag = z.number().nullish() // xBloom booleans: 1 = on, 2 = off

const sharePourSchema = z.object({
  theName: z.string().nullish(),
  volume: z.number(),
  temperature: z.number(),
  flowRate: z.number(),
  pattern: z.number(),
  pausing: z.number().nullish(),
  isEnableVibrationBefore: flag,
  isEnableVibrationAfter: flag,
})

const shareRecordSchema = z.object({
  shareMemberName: z.string().nullish(),
  relationSystemRecipeList: z
    .array(
      z.object({
        tableId: z.number(),
        shareRecipeLink: z.string().nullish(),
      }),
    )
    .nullish()
    .catch(null),
  recipeVo: z.object({
    tableId: z.number(),
    theName: z.string().nullish(),
    adaptedModel: z.number().nullish(),
    cupType: z.number().nullish(),
    dose: z.number(),
    grandWater: z.number(),
    grinderSize: z.number().nullish(),
    isSetGrinderSize: flag,
    rpm: z.number().nullish(),
    isEnableBypassWater: flag,
    bypassVolume: z.number().nullish(),
    bypassTemp: z.number().nullish(),
    pourList: z.array(sharePourSchema).nullish(),
    podsVo: z
      .object({
        theName: z.string().nullish(),
        origin: z.string().nullish(),
        process: z.string().nullish(),
        varietal: z.string().nullish(),
        roast: z.number().nullish(),
        flavor: z.string().nullish(),
        /** The roaster's or tea producer's name, on xBloom's own pods. */
        subtitle: z.string().nullish(),
      })
      .nullish(),
  }),
})

const PATTERNS: Record<number, PourPattern> = {
  1: 'centered',
  2: 'circular',
  3: 'spiral',
}
const CUP_TYPES: Record<number, CupType> = {
  1: 'xpod',
  2: 'omni',
  3: 'other',
  4: 'tea',
}

export interface SharedRecipe {
  /** xBloom's id for the recipe; stable across share links. */
  externalId: string
  title: string
  author: string | null
  coffee: {
    name: string | null
    origin: string | null
    process: string | null
    varietal: string | null
    roast: number | null
    flavor: string | null
    /** Who roasted (or, for tea, produced) it, when the record says. */
    roaster: string | null
  }
  /**
   * The official xBloom recipe this one relates to (present on community
   * recipes made for a specific xPod coffee), if the record names one.
   */
  relatedOfficial: { recipeId: string; shareUrl: string | null } | null
  recipe: Recipe
}

export type ShareRecordFailure =
  /** The JSON is not a share record. */
  | 'malformed'
  /** xBloom returned the recipe without its pours (seen on some links). */
  | 'no-pours'
  /** The values do not form a valid recipe. */
  | 'invalid-recipe'

export type ShareRecordResult =
  { ok: true; shared: SharedRecipe } | { ok: false; reason: ShareRecordFailure }

const text = (value: string | null | undefined) => value?.trim() || null

export function mapShareRecord(
  raw: unknown,
  machine?: Machine | null,
): ShareRecordResult {
  const parsed = shareRecordSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, reason: 'malformed' }
  const vo = parsed.data.recipeVo

  const cupType = CUP_TYPES[vo.cupType ?? 0] ?? 'other'
  const pours = vo.pourList ?? []
  if (pours.length === 0) return { ok: false, reason: 'no-pours' }

  const grinderOn = vo.isSetGrinderSize !== 2 && vo.grinderSize != null
  const bypassOn =
    vo.isEnableBypassWater === 1 && !!vo.bypassVolume && vo.bypassTemp != null

  const recipe = recipeSchema.safeParse({
    machine: machine ?? (vo.adaptedModel === 2 ? 'original' : 'studio'),
    cupType,
    doseG: vo.dose,
    ratio: vo.grandWater,
    grindSize: grinderOn ? Math.round(vo.grinderSize!) : null,
    rpm: vo.rpm ? Math.round(vo.rpm) : null,
    bypass: bypassOn
      ? { volumeMl: vo.bypassVolume!, temperatureC: vo.bypassTemp! }
      : null,
    pours: pours.map((pour) => ({
      name: text(pour.theName) ?? undefined,
      volumeMl: pour.volume,
      temperatureC: pour.temperature,
      flowRateMlPerS: pour.flowRate,
      pattern: PATTERNS[pour.pattern],
      pauseS: Math.max(0, Math.round(pour.pausing ?? 0)),
      agitateBefore: pour.isEnableVibrationBefore === 1,
      agitateAfter: pour.isEnableVibrationAfter === 1,
    })),
  })
  if (!recipe.success) return { ok: false, reason: 'invalid-recipe' }

  const pod = vo.podsVo
  const related = parsed.data.relationSystemRecipeList?.find(
    (item) => item.tableId !== vo.tableId,
  )
  return {
    ok: true,
    shared: {
      externalId: String(vo.tableId),
      title: text(vo.theName)?.replace(/\s+/g, ' ') ?? 'Untitled recipe',
      author: text(parsed.data.shareMemberName),
      coffee: {
        name: text(pod?.theName),
        origin: text(pod?.origin),
        process: text(pod?.process),
        varietal: text(pod?.varietal),
        roast: pod?.roast ?? null,
        flavor: text(pod?.flavor),
        roaster: text(pod?.subtitle),
      },
      relatedOfficial: related
        ? {
            recipeId: String(related.tableId),
            shareUrl: text(related.shareRecipeLink),
          }
        : null,
      recipe: recipe.data,
    },
  }
}

/**
 * Extract the share id from an xBloom share link, or null if the URL is not
 * one. Only xBloom's own share hosts are accepted.
 */
export function parseShareLink(url: string): string | null {
  // Anchored pattern rather than `new URL`: this package avoids DOM/Node
  // globals. The host must follow `https://` directly (no userinfo), then an
  // optional `/`, then the query string.
  const match =
    /^https:\/\/(?:share-h5\.xbloom\.com|share-h5\.xbloomcoffee\.cn)\/?\?(?:[^#]*&)?id=([^&#]+)/.exec(
      url.trim(),
    )
  if (!match?.[1]) return null
  try {
    return decodeURIComponent(match[1]) || null
  } catch {
    return null
  }
}
