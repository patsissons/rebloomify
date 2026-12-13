/** A rectangle as fractions of a photo, measured from its top left. */
export interface Area {
  x: number
  y: number
  width: number
  height: number
}

export const WHOLE: Area = { x: 0, y: 0, width: 1, height: 1 }

/**
 * Find the part of a picture that is not plain margin. The margin colour
 * is taken from the corners; a row or column counts as content once a
 * small share of it differs from that colour. Returns null when the
 * corners disagree (no plain margin) or there is nothing to trim.
 *
 * `pixels` is RGBA, row by row, `width` × `height`.
 */
export function findContent(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): Area | null {
  const at = (x: number, y: number) => {
    const offset = (y * width + x) * 4
    // Transparent counts as white, as it shows on the page.
    const alpha = pixels[offset + 3]! / 255
    return [0, 1, 2].map(
      (channel) => pixels[offset + channel]! * alpha + 255 * (1 - alpha),
    )
  }
  const corners = [
    at(0, 0),
    at(width - 1, 0),
    at(0, height - 1),
    at(width - 1, height - 1),
  ]
  const margin = [0, 1, 2].map(
    (channel) => corners.reduce((sum, corner) => sum + corner[channel]!, 0) / 4,
  )
  const differs = (colour: number[]) =>
    Math.max(
      ...colour.map((value, channel) => Math.abs(value - margin[channel]!)),
    ) > 28
  if (corners.some(differs)) return null

  const columns = new Array<number>(width).fill(0)
  const rows = new Array<number>(height).fill(0)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (differs(at(x, y))) {
        columns[x]!++
        rows[y]!++
      }
    }
  }
  // Specks and compression noise do not make a row or column content.
  const first = (counts: number[], across: number) =>
    counts.findIndex((count) => count > Math.max(1, across * 0.01))
  const last = (counts: number[], across: number) =>
    counts.length - 1 - first([...counts].reverse(), across)
  const left = first(columns, height)
  const top = first(rows, width)
  if (left < 0 || top < 0) return null
  const right = last(columns, height)
  const bottom = last(rows, width)

  // A little breathing room, kept inside the picture.
  const pad = 0.01
  const x = Math.max(0, left / width - pad)
  const y = Math.max(0, top / height - pad)
  const area = {
    x,
    y,
    width: Math.min(1, (right + 1) / width + pad) - x,
    height: Math.min(1, (bottom + 1) / height + pad) - y,
  }
  return area.width > 0.98 && area.height > 0.98 ? null : area
}
