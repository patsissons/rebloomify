import { describe, expect, it } from 'vitest'
import { diffRecipes, type Recipe } from '@rebloomify/core'
import { describeDiff } from './describe'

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
