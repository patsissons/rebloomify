import { describe, expect, it } from 'vitest'
import { diffRecipes, type Recipe } from '@rebloomify/core'
import { describeDiff, describeRangeIssue } from './describe'

const pour = (volumeMl: number, temperatureC: number) => ({
  volumeMl,
  temperatureC,
  flowRateMlPerS: 3,
  pattern: 'circular' as const,
  pauseS: 10,
  agitateBefore: false,
  agitateAfter: false,
})

const base: Recipe = {
  machine: 'studio',
  cupType: 'omni',
  doseG: 15,
  ratio: 16,
  grindSize: 55,
  rpm: 100,
  bypass: null,
  pours: [pour(45, 92), pour(95, 92), pour(100, 90)],
}

describe('describeDiff', () => {
  it('describes field changes with labels and units', () => {
    const next: Recipe = {
      ...base,
      grindSize: null,
      ratio: 15,
      pours: [
        pour(45, 92),
        { ...pour(95, 94), agitateAfter: true },
        pour(100, 90),
      ],
    }

    expect(describeDiff(diffRecipes(base, next))).toEqual([
      { kind: 'changed', label: 'Ratio', before: '1:16', after: '1:15' },
      {
        kind: 'changed',
        label: 'Grind',
        before: '55',
        after: 'off (pre-ground)',
      },
      {
        kind: 'changed',
        label: 'Pour 2 temperature',
        before: '92 °C',
        after: '94 °C',
      },
      {
        kind: 'changed',
        label: 'Pour 2 agitate after',
        before: 'off',
        after: 'on',
      },
    ])
  })

  it('describes added and removed pours and bypass', () => {
    const shorter: Recipe = {
      ...base,
      bypass: { volumeMl: 30, temperatureC: 80 },
      pours: base.pours.slice(0, 2),
    }

    expect(describeDiff(diffRecipes(base, shorter))).toEqual([
      {
        kind: 'changed',
        label: 'Bypass',
        before: 'none',
        after: '30 ml at 80 °C',
      },
      {
        kind: 'removed',
        label: 'Pour 3',
        before: '100 ml at 90 °C, circular, 3 ml/s, pause 10 s',
      },
    ])
    expect(describeDiff(diffRecipes(shorter, base)).at(-1)).toEqual({
      kind: 'added',
      label: 'Pour 3',
      after: '100 ml at 90 °C, circular, 3 ml/s, pause 10 s',
    })
  })
})

describe('special temperatures', () => {
  it('shows room temperature and boiling by name in a diff', () => {
    const cold = { ...base, pours: [{ ...pour(45, 20) }, pour(95, 99)] }

    expect(describeDiff(diffRecipes(base, cold)).slice(0, 2)).toEqual([
      {
        kind: 'changed',
        label: 'Bloom temperature',
        before: '92 °C',
        after: 'room temperature',
      },
      {
        kind: 'changed',
        label: 'Pour 2 temperature',
        before: '92 °C',
        after: 'boiling',
      },
    ])
  })
})

describe('describeRangeIssue', () => {
  it('names the field, its value and the allowed range', () => {
    expect(
      describeRangeIssue({ path: 'doseG', value: 26, min: 1, max: 25 }),
    ).toBe('Dose 26 g (1–25 g)')
    expect(
      describeRangeIssue({
        path: 'pours.1.pauseS',
        value: 75,
        min: 0,
        max: 59,
      }),
    ).toBe('Pour 2 pause 75 s (0–59 s)')
    expect(
      describeRangeIssue({ path: 'pours', value: 10, min: 1, max: 9 }),
    ).toBe('10 pours (official recipes use at most 9)')
  })

  it('explains values that are off the allowed steps', () => {
    expect(
      describeRangeIssue({
        path: 'rpm',
        value: 85,
        min: 60,
        max: 120,
        step: 10,
      }),
    ).toBe('Grinder speed 85 RPM (steps of 10)')
  })
})
