import { CUP_TYPE_LABELS, MACHINE_LABELS } from './catalog'
import type { FieldChange, RecipeDiff } from './diff'
import {
  isTea,
  temperatureKind,
  totalPourVolumeMl,
  type Pour,
  type RangeIssue,
  type Recipe,
} from './recipe'

// How recipes, their differences and their range problems are worded.
// Shared by the web app and by the pages the Worker renders for search
// engines, so both say the same thing.

export const PATTERN_LABELS = {
  centered: 'Centered',
  circular: 'Circular',
  spiral: 'Spiral',
} as const

const FIELD_LABELS: Record<string, string> = {
  machine: 'Machine',
  cupType: 'Brewer',
  doseG: 'Dose',
  ratio: 'Ratio',
  grindSize: 'Grind',
  rpm: 'Grinder speed',
  bypass: 'Bypass',
  'bypass.volumeMl': 'Bypass volume',
  'bypass.temperatureC': 'Bypass temperature',
  name: 'name',
  volumeMl: 'volume',
  temperatureC: 'temperature',
  flowRateMlPerS: 'flow rate',
  pattern: 'pattern',
  pauseS: 'pause',
  steepS: 'steep time',
  agitateBefore: 'agitate before',
  agitateAfter: 'agitate after',
}

const UNITS: Record<string, string> = {
  doseG: ' g',
  rpm: ' RPM',
  volumeMl: ' ml',
  'bypass.volumeMl': ' ml',
  temperatureC: ' °C',
  'bypass.temperatureC': ' °C',
  flowRateMlPerS: ' ml/s',
  pauseS: ' s',
}

/** A temperature as xBloom shows it: degrees, or one of its two specials. */
export function formatTemperature(temperatureC: number): string {
  const kind = temperatureKind(temperatureC)
  if (kind === 'room') return 'room temperature'
  if (kind === 'boiling') return 'boiling'
  return `${temperatureC} °C`
}

function formatValue(field: string, value: unknown): string {
  if (value === null || value === undefined) {
    return field === 'grindSize' ? 'off (pre-ground)' : 'none'
  }
  if (typeof value === 'boolean') return value ? 'on' : 'off'
  if (field === 'ratio') return `1:${String(value)}`
  if (field === 'machine') return MACHINE_LABELS[value as Recipe['machine']]
  if (field === 'cupType') return CUP_TYPE_LABELS[value as Recipe['cupType']]
  if (field === 'pattern') return PATTERN_LABELS[value as Pour['pattern']]
  if (
    (field === 'temperatureC' || field === 'bypass.temperatureC') &&
    typeof value === 'number'
  ) {
    return formatTemperature(value)
  }
  if (field === 'bypass') {
    const bypass = value as NonNullable<Recipe['bypass']>
    return `${bypass.volumeMl} ml at ${formatTemperature(bypass.temperatureC)}`
  }
  return `${String(value)}${UNITS[field] ?? ''}`
}

/**
 * "Bloom" for the first pour, then "Pour 2", "Pour 3"… A tea recipe's pours
 * are its steeps: "Steep 1", "Steep 2"…
 */
export function pourName(index: number, tea = false): string {
  if (tea) return `Steep ${index + 1}`
  return index === 0 ? 'Bloom' : `Pour ${index + 1}`
}

export interface DiffLine {
  kind: 'changed' | 'added' | 'removed'
  label: string
  before?: string
  after?: string
}

/** The pause after a tea steep is its steeping time. */
const fieldName = (field: string, tea: boolean) =>
  FIELD_LABELS[tea && field === 'pauseS' ? 'steepS' : field] ?? field

function describeChange(change: FieldChange, tea: boolean): DiffLine {
  const pour = /^pours\.(\d+)\.(.+)$/.exec(change.path)
  const field = pour ? pour[2]! : change.path
  const name = fieldName(field, tea)
  return {
    kind: 'changed',
    label: pour ? `${pourName(Number(pour[1]), tea)} ${name}` : name,
    before: formatValue(field, change.before),
    after: formatValue(field, change.after),
  }
}

export function describePour(pour: Pour, tea = false): string {
  const agitation = [
    pour.agitateBefore && 'agitate before',
    pour.agitateAfter && 'agitate after',
  ].filter(Boolean)
  return [
    `${pour.volumeMl} ml at ${formatTemperature(pour.temperatureC)}`,
    PATTERN_LABELS[pour.pattern].toLowerCase(),
    `${pour.flowRateMlPerS} ml/s`,
    `${tea ? 'steep' : 'pause'} ${pour.pauseS} s`,
    ...agitation,
  ].join(', ')
}

/**
 * A recipe diff as readable lines, in recipe order. `tea` words it for a
 * tea recipe (steeps and steep times).
 */
export function describeDiff(diff: RecipeDiff, tea = false): DiffLine[] {
  return [
    ...diff.changes.map((change) => describeChange(change, tea)),
    ...diff.addedPours.map(({ index, pour }): DiffLine => ({
      kind: 'added',
      label: pourName(index, tea),
      after: describePour(pour, tea),
    })),
    ...diff.removedPours.map(({ index, pour }): DiffLine => ({
      kind: 'removed',
      label: pourName(index, tea),
      before: describePour(pour, tea),
    })),
  ]
}

/** A range issue as a sentence, e.g. "Pour 2 temperature 99 °C (40–95 °C)". */
export function describeRangeIssue(issue: RangeIssue, tea = false): string {
  if (issue.path === 'pours') {
    return `${issue.value} ${tea ? 'steeps' : 'pours'} (official recipes use at most ${issue.max})`
  }
  const pour = /^pours\.(\d+)\.(.+)$/.exec(issue.path)
  const field = pour ? pour[2]! : issue.path
  const name = fieldName(field, tea)
  const label = pour ? `${pourName(Number(pour[1]), tea)} ${name}` : name
  const unit = UNITS[field] ?? ''
  const range = issue.step
    ? `steps of ${issue.step}`
    : `${issue.min}–${issue.max}${unit}`
  return `${label} ${formatValue(field, issue.value)} (${range})`
}

/** One setting of two recipes laid next to each other. */
export interface CompareRow {
  /** The pour (or steep) the row belongs to; null for recipe-wide settings. */
  group: string | null
  label: string
  /** Null when that recipe has no such pour. */
  left: string | null
  right: string | null
  changed: boolean
}

const agitation = (pour: Pour) =>
  [pour.agitateBefore && 'before', pour.agitateAfter && 'after']
    .filter(Boolean)
    .join(' + ') || 'none'

/**
 * Two recipes as rows of matching settings, in recipe order, for a
 * side-by-side view. Every setting is listed, not only the ones that
 * differ; `changed` marks those that do. Pours are matched by position.
 * `tea` words it for tea recipes (steeps and steep times).
 */
export function compareRecipes(
  left: Recipe,
  right: Recipe,
  tea = false,
): CompareRow[] {
  const top = (
    label: string,
    value: (recipe: Recipe) => string,
  ): CompareRow => {
    const [a, b] = [value(left), value(right)]
    return { group: null, label, left: a, right: b, changed: a !== b }
  }
  const rows: CompareRow[] = [
    top('Machine', (recipe) => MACHINE_LABELS[recipe.machine]),
    top('Brewer', (recipe) => CUP_TYPE_LABELS[recipe.cupType]),
    top(tea ? 'Tea' : 'Dose', (recipe) => `${recipe.doseG} g`),
    top('Ratio', (recipe) => `1:${recipe.ratio}`),
    top('Grind', (recipe) => formatValue('grindSize', recipe.grindSize)),
    top('Grinder speed', (recipe) => formatValue('rpm', recipe.rpm)),
    top('Water', (recipe) => `${totalPourVolumeMl(recipe)} ml`),
    top('Bypass', (recipe) => formatValue('bypass', recipe.bypass)),
  ]
  const count = Math.max(left.pours.length, right.pours.length)
  for (let index = 0; index < count; index++) {
    const [a, b] = [left.pours[index], right.pours[index]]
    const field = (label: string, value: (pour: Pour) => string) => {
      const [x, y] = [a ? value(a) : null, b ? value(b) : null]
      rows.push({
        group: pourName(index, tea),
        label,
        left: x,
        right: y,
        changed: x !== y,
      })
    }
    field('Volume', (pour) => `${pour.volumeMl} ml`)
    field('Temperature', (pour) => formatTemperature(pour.temperatureC))
    field('Flow rate', (pour) => `${pour.flowRateMlPerS} ml/s`)
    field('Pattern', (pour) => PATTERN_LABELS[pour.pattern])
    field(tea ? 'Steep time' : 'Pause', (pour) => `${pour.pauseS} s`)
    field('Agitate', agitation)
  }
  return rows
}

/** A recipe's headline numbers in one line: "15 g, 1:16, grind 55, …". */
export function recipeHeadline(recipe: Recipe): string {
  const steps = recipe.pours.length
  const step = isTea(recipe) ? 'steep' : 'pour'
  return [
    `${recipe.doseG} g`,
    `1:${recipe.ratio}`,
    recipe.grindSize === null ? null : `grind ${recipe.grindSize}`,
    `${totalPourVolumeMl(recipe)} ml of water`,
    `${steps} ${step}${steps === 1 ? '' : 's'}`,
  ]
    .filter(Boolean)
    .join(', ')
}
