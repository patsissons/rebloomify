import { LABEL_PHOTO_MAX_EDGE, LABEL_PHOTO_QUALITY } from '@rebloomify/core'

/**
 * Prepare a photo for upload: scale it down so its longest edge is at most
 * `maxEdge` and re-encode it as a JPEG data URL. Whatever the source (a
 * phone photo, a pasted screenshot, a dropped PNG), what leaves the browser
 * is one modest JPEG; the original is never uploaded, and re-encoding also
 * drops embedded metadata such as the location a photo was taken.
 */
export async function photoToDataUrl(
  file: Blob,
  maxEdge: number = LABEL_PHOTO_MAX_EDGE,
): Promise<string> {
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas is not available')
    // JPEG has no transparency: put transparent images on white, not black.
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', LABEL_PHOTO_QUALITY)
  } finally {
    bitmap.close()
  }
}

/**
 * The cropped part of a photo as its own JPEG data URL, at most `maxEdge`
 * along its longest edge. `src` is the photo's address (or a data URL);
 * the crop is in fractions of the photo, as `photoCropSchema` describes.
 */
export async function croppedPhotoDataUrl(
  src: string,
  crop: { x: number; y: number; width: number; height: number },
  maxEdge = 1200,
): Promise<string> {
  const bitmap = await createImageBitmap(await (await fetch(src)).blob())
  try {
    const width = crop.width * bitmap.width
    const height = crop.height * bitmap.height
    const scale = Math.min(1, maxEdge / Math.max(width, height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas is not available')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(
      bitmap,
      crop.x * bitmap.width,
      crop.y * bitmap.height,
      width,
      height,
      0,
      0,
      canvas.width,
      canvas.height,
    )
    return canvas.toDataURL('image/jpeg', LABEL_PHOTO_QUALITY)
  } finally {
    bitmap.close()
  }
}
