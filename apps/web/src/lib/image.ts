import { LABEL_PHOTO_MAX_EDGE } from '@rebloomify/core'

/**
 * Scale a photo down so its longest edge is at most `maxEdge` and return
 * it as a JPEG data URL. Phone photos are far larger than a model needs to
 * read a label, and smaller uploads are faster and cheaper.
 */
export async function photoToDataUrl(
  file: File,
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
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.85)
  } finally {
    bitmap.close()
  }
}
