import { useEffect } from 'react'
import type { Brewable, PhotoCrop } from '@rebloomify/core'
import { uploadBrewablePhotoPreview } from '@/lib/api'
import { croppedPhotoDataUrl } from '@/lib/image'

/** Crops a copy has already been tried for, so each is tried once. */
const tried = new Set<string>()

/**
 * Keep a cropped photo's copy up to date. Link previews cannot crop a
 * photo themselves, so the cropped part is also stored as its own image;
 * only a browser can make it, so whenever someone who may change the
 * coffee is looking at a cropped photo that has no copy yet, theirs does,
 * quietly. It runs after cropping, and mends any crop left without one.
 */
export function useCropPreview(
  brewable: Pick<
    Brewable,
    'id' | 'photoUrl' | 'photoCrop' | 'photoPreviewUrl'
  > | null,
  canEdit: boolean,
) {
  const id = brewable?.id ?? ''
  const photoUrl = brewable?.photoUrl ?? null
  const photoPreviewUrl = brewable?.photoPreviewUrl ?? null
  // As text, so the effect runs again only when the crop itself changes.
  const cropJson = brewable?.photoCrop
    ? JSON.stringify(brewable.photoCrop)
    : null
  useEffect(() => {
    if (!canEdit || !photoUrl || !cropJson || photoPreviewUrl) return
    const key = `${photoUrl} ${cropJson}`
    if (tried.has(key)) return
    tried.add(key)
    void croppedPhotoDataUrl(photoUrl, JSON.parse(cropJson) as PhotoCrop)
      .then((dataUrl) => uploadBrewablePhotoPreview(id, dataUrl))
      .catch(() => {})
  }, [canEdit, id, photoUrl, cropJson, photoPreviewUrl])
}
