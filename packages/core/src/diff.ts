import type { Pour, Recipe } from './recipe'

export interface FieldChange {
  /** Dotted path, e.g. `doseG`, `bypass.volumeMl` or `pours.1.temperatureC`. */
  path: string
  before: unknown
  after: unknown
}

export interface RecipeDiff {
  /** Changes to recipe-level fields and to pours present on both sides. */
  changes: FieldChange[]
  /** Pours only in `after`, with their index there. */
  addedPours: { index: number; pour: Pour }[]
  /** Pours only in `before`, with their index there. */
  removedPours: { index: number; pour: Pour }[]
}

function diffObject(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  prefix: string,
  changes: FieldChange[],
): void {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  for (const key of keys) {
    const a = before[key]
    const b = after[key]
    if (a !== b) changes.push({ path: `${prefix}${key}`, before: a, after: b })
  }
}

/**
 * Compare two iterations of a recipe. Pours are aligned by position: a pour
 * inserted mid-recipe shows as changes to the following pours plus one added
 * pour at the end.
 */
export function diffRecipes(before: Recipe, after: Recipe): RecipeDiff {
  const changes: FieldChange[] = []

  const { pours: beforePours, bypass: beforeBypass, ...beforeTop } = before
  const { pours: afterPours, bypass: afterBypass, ...afterTop } = after
  diffObject(beforeTop, afterTop, '', changes)

  if (beforeBypass && afterBypass) {
    diffObject(beforeBypass, afterBypass, 'bypass.', changes)
  } else if (beforeBypass !== afterBypass) {
    changes.push({ path: 'bypass', before: beforeBypass, after: afterBypass })
  }

  const shared = Math.min(beforePours.length, afterPours.length)
  for (let i = 0; i < shared; i++) {
    diffObject(
      beforePours[i] as unknown as Record<string, unknown>,
      afterPours[i] as unknown as Record<string, unknown>,
      `pours.${i}.`,
      changes,
    )
  }

  return {
    changes,
    addedPours: afterPours
      .slice(shared)
      .map((pour, offset) => ({ index: shared + offset, pour })),
    removedPours: beforePours
      .slice(shared)
      .map((pour, offset) => ({ index: shared + offset, pour })),
  }
}

export function isEmptyDiff(diff: RecipeDiff): boolean {
  return (
    diff.changes.length === 0 &&
    diff.addedPours.length === 0 &&
    diff.removedPours.length === 0
  )
}
