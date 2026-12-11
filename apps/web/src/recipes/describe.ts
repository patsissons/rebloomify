import {
  CUP_TYPE_LABELS,
  MACHINE_LABELS,
  temperatureKind,
  type FieldChange,
  type Pour,
  type RangeIssue,
  type Recipe,
  type RecipeDiff,
} from '@rebloomify/core'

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

/** "Bloom" for the first pour, then "Pour 2", "Pour 3"… */
export function pourName(index: number): string {
  return index === 0 ? 'Bloom' : `Pour ${index + 1}`
}

export interface DiffLine {
  kind: 'changed' | 'added' | 'removed'
  label: string
  before?: string
  after?: string
}

function describeChange(change: FieldChange): DiffLine {
  const pour = /^pours\.(\d+)\.(.+)$/.exec(change.path)
  const field = pour ? pour[2]! : change.path
  const name = FIELD_LABELS[field] ?? field
  return {
    kind: 'changed',
    label: pour ? `${pourName(Number(pour[1]))} ${name}` : name,
    before: formatValue(field, change.before),
    after: formatValue(field, change.after),
  }
}

export function describePour(pour: Pour): string {
  const agitation = [
    pour.agitateBefore && 'agitate before',
    pour.agitateAfter && 'agitate after',
  ].filter(Boolean)
  return [
    `${pour.volumeMl} ml at ${formatTemperature(pour.temperatureC)}`,
    PATTERN_LABELS[pour.pattern].toLowerCase(),
    `${pour.flowRateMlPerS} ml/s`,
    `pause ${pour.pauseS} s`,
    ...agitation,
  ].join(', ')
}

/** A recipe diff as readable lines, in recipe order. */
export function describeDiff(diff: RecipeDiff): DiffLine[] {
  return [
    ...diff.changes.map(describeChange),
    ...diff.addedPours.map(({ index, pour }): DiffLine => ({
      kind: 'added',
      label: pourName(index),
      after: describePour(pour),
    })),
    ...diff.removedPours.map(({ index, pour }): DiffLine => ({
      kind: 'removed',
      label: pourName(index),
      before: describePour(pour),
    })),
  ]
}

/** A range issue as a sentence, e.g. "Pour 2 temperature 99 °C (40–95 °C)". */
export function describeRangeIssue(issue: RangeIssue): string {
  if (issue.path === 'pours') {
    return `${issue.value} pours (official recipes use at most ${issue.max})`
  }
  const pour = /^pours\.(\d+)\.(.+)$/.exec(issue.path)
  const field = pour ? pour[2]! : issue.path
  const name = FIELD_LABELS[field] ?? field
  const label = pour ? `${pourName(Number(pour[1]))} ${name}` : name
  const unit = UNITS[field] ?? ''
  const range = issue.step
    ? `steps of ${issue.step}`
    : `${issue.min}–${issue.max}${unit}`
  return `${label} ${formatValue(field, issue.value)} (${range})`
}
