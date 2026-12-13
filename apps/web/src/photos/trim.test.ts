import { describe, expect, it } from 'vitest'
import { findContent } from './trim'

/** A white picture with a dark box drawn from (x0, y0) to (x1, y1). */
function picture(
  width: number,
  height: number,
  box: [number, number, number, number] | null,
  background = 255,
) {
  const pixels = new Uint8ClampedArray(width * height * 4).fill(background)
  for (let index = 3; index < pixels.length; index += 4) pixels[index] = 255
  if (box) {
    for (let y = box[1]; y <= box[3]; y++) {
      for (let x = box[0]; x <= box[2]; x++) {
        pixels.set([40, 30, 20, 255], (y * width + x) * 4)
      }
    }
  }
  return pixels
}

describe('findContent', () => {
  it('finds the content inside a plain margin, with a little room', () => {
    const area = findContent(picture(100, 200, [30, 50, 69, 149]), 100, 200)!
    expect(area.x).toBeCloseTo(0.29)
    expect(area.y).toBeCloseTo(0.24)
    expect(area.width).toBeCloseTo(0.42)
    expect(area.height).toBeCloseTo(0.52)
  })

  it('ignores a stray speck in the margin', () => {
    const pixels = picture(100, 100, [40, 40, 59, 59])
    pixels.set([0, 0, 0, 255], (5 * 100 + 5) * 4)
    expect(findContent(pixels, 100, 100)!.x).toBeCloseTo(0.39)
  })

  it('has nothing to trim from a picture that fills its frame', () => {
    expect(findContent(picture(50, 50, [0, 0, 49, 49]), 50, 50)).toBeNull()
    expect(findContent(picture(50, 50, [1, 0, 49, 49]), 50, 50)).toBeNull()
  })

  it('has nothing to trim from a blank picture', () => {
    expect(findContent(picture(50, 50, null), 50, 50)).toBeNull()
  })

  it('works with a margin that is not white', () => {
    const area = findContent(picture(100, 100, [20, 20, 79, 79], 200), 100, 100)
    expect(area!.width).toBeCloseTo(0.62)
  })
})
