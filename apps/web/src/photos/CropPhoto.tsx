import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Crop, Scissors } from 'lucide-react'
import type { PhotoCrop } from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { findContent, WHOLE, type Area } from './trim'

/** The smallest crop, as a share of the photo's width or height. */
const SMALLEST = 0.05

type Corner = 'nw' | 'ne' | 'sw' | 'se'
const CORNERS: { corner: Corner; label: string; place: string }[] = [
  { corner: 'nw', label: 'Top left corner', place: '-top-2 -left-2' },
  { corner: 'ne', label: 'Top right corner', place: '-top-2 -right-2' },
  { corner: 'sw', label: 'Bottom left corner', place: '-bottom-2 -left-2' },
  { corner: 'se', label: 'Bottom right corner', place: '-right-2 -bottom-2' },
]

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value))

/** Move one corner (or, with none, the whole area) by a share of the photo. */
function adjust(area: Area, corner: Corner | null, dx: number, dy: number) {
  if (!corner) {
    return {
      ...area,
      x: clamp(area.x + dx, 0, 1 - area.width),
      y: clamp(area.y + dy, 0, 1 - area.height),
    }
  }
  let left = area.x
  let top = area.y
  let right = area.x + area.width
  let bottom = area.y + area.height
  if (corner.includes('w')) left = clamp(left + dx, 0, right - SMALLEST)
  else right = clamp(right + dx, left + SMALLEST, 1)
  if (corner.startsWith('n')) top = clamp(top + dy, 0, bottom - SMALLEST)
  else bottom = clamp(bottom + dy, top + SMALLEST, 1)
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** The plain margin around what the photo shows, found from its pixels. */
function trimMargins(image: HTMLImageElement): Area | null {
  // Small is plenty for finding edges, and quick.
  const scale = Math.min(
    1,
    400 / Math.max(image.naturalWidth, image.naturalHeight),
  )
  const width = Math.max(1, Math.round(image.naturalWidth * scale))
  const height = Math.max(1, Math.round(image.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return null
  context.drawImage(image, 0, 0, width, height)
  return findContent(
    context.getImageData(0, 0, width, height).data,
    width,
    height,
  )
}

/**
 * A button that opens the photo for cropping: drag the corners or the
 * area, or trim plain margins in one go. The photo itself is never
 * changed; what comes back is the part of it to show (null for all of it).
 */
export function CropPhoto({
  photo,
  crop,
  onCrop,
}: {
  /** The photo: a data URL, or the address of a saved one. */
  photo: string
  crop: PhotoCrop | null
  onCrop: (crop: PhotoCrop | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [area, setArea] = useState<Area>(WHOLE)
  const [note, setNote] = useState<string | null>(null)
  const image = useRef<HTMLImageElement>(null)
  const drag = useRef<{ corner: Corner | null; x: number; y: number } | null>(
    null,
  )

  const start = (corner: Corner | null) => (event: ReactPointerEvent) => {
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { corner, x: event.clientX, y: event.clientY }
  }
  const move = (event: ReactPointerEvent) => {
    const from = drag.current
    const box = image.current?.getBoundingClientRect()
    if (!from || !box) return
    const dx = (event.clientX - from.x) / box.width
    const dy = (event.clientY - from.y) / box.height
    drag.current = { ...from, x: event.clientX, y: event.clientY }
    setArea((current) => adjust(current, from.corner, dx, dy))
  }
  const stop = () => {
    drag.current = null
  }
  /** Arrow keys nudge a corner (or the area) by 1%, or 5% with Shift. */
  const nudge = (corner: Corner | null) => (event: React.KeyboardEvent) => {
    const step = event.shiftKey ? 0.05 : 0.01
    const by = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }[event.key]
    if (!by) return
    event.preventDefault()
    setArea((current) => adjust(current, corner, by[0]!, by[1]!))
  }

  const whole =
    area.width > 0.995 &&
    area.height > 0.995 &&
    area.x < 0.005 &&
    area.y < 0.005

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setArea(crop ?? WHOLE)
          setNote(null)
        }
        setOpen(next)
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" size="sm">
          <Crop aria-hidden="true" /> Crop photo
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Crop the photo</DialogTitle>
          <DialogDescription>
            Drag the corners or the bright area to choose what is shown. The
            photo itself is kept whole, so this can be changed again later.
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-center">
          {/* The frame is exactly the photo, so shares of it are shares of
              the photo. Everything outside the chosen area is dimmed. */}
          <div className="relative inline-block touch-none overflow-hidden rounded-md select-none">
            <img
              ref={image}
              src={photo}
              alt="The photo being cropped"
              draggable={false}
              className="block max-h-[55vh] max-w-full"
            />
            <div
              role="group"
              aria-label="Area to keep"
              data-testid="crop-area"
              data-area={[area.x, area.y, area.width, area.height]
                .map((value) => value.toFixed(3))
                .join(' ')}
              tabIndex={0}
              className="absolute cursor-move border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.55)] outline-offset-2"
              style={{
                left: `${area.x * 100}%`,
                top: `${area.y * 100}%`,
                width: `${area.width * 100}%`,
                height: `${area.height * 100}%`,
              }}
              onPointerDown={start(null)}
              onPointerMove={move}
              onPointerUp={stop}
              onPointerCancel={stop}
              onKeyDown={(event) => {
                // Keys pressed on a corner are that corner's.
                if (event.target === event.currentTarget) nudge(null)(event)
              }}
            >
              {CORNERS.map(({ corner, label, place }) => (
                <button
                  key={corner}
                  type="button"
                  aria-label={`${label}: drag, or use the arrow keys`}
                  className={`absolute size-5 rounded-full border-2 border-white bg-black/60 ${place} ${
                    corner === 'nw' || corner === 'se'
                      ? 'cursor-nwse-resize'
                      : 'cursor-nesw-resize'
                  }`}
                  onPointerDown={start(corner)}
                  onPointerMove={move}
                  onPointerUp={stop}
                  onPointerCancel={stop}
                  onKeyDown={nudge(corner)}
                />
              ))}
            </div>
          </div>
        </div>
        {note && (
          <p role="status" className="text-muted-foreground text-sm">
            {note}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const found = image.current?.complete
                ? trimMargins(image.current)
                : null
              if (found) {
                setArea(found)
                setNote(null)
              } else {
                setNote(
                  'No plain margin was found to trim. Drag the corners instead.',
                )
              }
            }}
          >
            <Scissors aria-hidden="true" /> Trim the margins
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={whole}
            onClick={() => {
              setArea(WHOLE)
              setNote(null)
            }}
          >
            Show the whole photo
          </Button>
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            onClick={() => {
              const shown = image.current
              if (whole || !shown?.naturalWidth) {
                onCrop(null)
              } else {
                onCrop({
                  ...area,
                  aspect:
                    (shown.naturalWidth * area.width) /
                    (shown.naturalHeight * area.height),
                })
              }
              setOpen(false)
            }}
          >
            Use this crop
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
          >
            Cancel
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
