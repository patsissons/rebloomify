import type { CSSProperties } from 'react'
import type { PhotoCrop } from '@rebloomify/core'

/**
 * A photo, showing only its cropped part when it has a crop. The whole
 * photo is what is stored and loaded; the crop is applied here, by sizing
 * the photo up inside a frame the shape of the crop and sliding the
 * unwanted edges out of sight. Fits within `maxWidthRem` × `maxHeightRem`.
 */
export function CroppedPhoto({
  src,
  crop,
  alt,
  maxWidthRem = 24,
  maxHeightRem = 18,
  className = '',
  ...rest
}: {
  src: string
  crop: PhotoCrop | null
  alt: string
  maxWidthRem?: number
  maxHeightRem?: number
  className?: string
  'data-testid'?: string
}) {
  if (!crop) {
    return (
      <img
        src={src}
        alt={alt}
        className={`object-contain ${className}`}
        style={{
          maxWidth: `min(100%, ${maxWidthRem}rem)`,
          maxHeight: `${maxHeightRem}rem`,
        }}
        {...rest}
      />
    )
  }
  const frame: CSSProperties = {
    aspectRatio: crop.aspect,
    // As wide as the height limit allows for this shape, within the rest.
    width: `min(100%, ${maxWidthRem}rem, ${maxHeightRem * crop.aspect}rem)`,
  }
  const photo: CSSProperties = {
    width: `${100 / crop.width}%`,
    height: `${100 / crop.height}%`,
    left: `${(-crop.x / crop.width) * 100}%`,
    top: `${(-crop.y / crop.height) * 100}%`,
  }
  return (
    <div
      className={`relative overflow-hidden ${className}`}
      style={frame}
      data-cropped="true"
      {...rest}
    >
      <img
        src={src}
        alt={alt}
        className="absolute max-w-none"
        style={photo}
        draggable={false}
      />
    </div>
  )
}
