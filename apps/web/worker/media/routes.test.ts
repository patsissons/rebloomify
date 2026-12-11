// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { sniffImageType } from './routes'

const bytes = (...values: number[]) => new Uint8Array(values)
const text = (value: string) => [...value].map((char) => char.charCodeAt(0))

describe('sniffImageType', () => {
  it('recognises JPEG, PNG and WebP from their signatures', () => {
    expect(sniffImageType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg')
    expect(
      sniffImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)),
    ).toBe('image/png')
    expect(
      sniffImageType(bytes(...text('RIFF'), 1, 2, 3, 4, ...text('WEBP'))),
    ).toBe('image/webp')
  })

  it('rejects anything else, whatever it claims to be', () => {
    expect(sniffImageType(bytes(...text('<svg onload="x">')))).toBeNull()
    expect(sniffImageType(bytes(...text('<!doctype html>')))).toBeNull()
    expect(
      sniffImageType(bytes(...text('RIFF'), 1, 2, 3, 4, ...text('WAVE'))),
    ).toBeNull()
    expect(sniffImageType(bytes())).toBeNull()
  })
})
