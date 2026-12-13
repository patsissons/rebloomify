import { CropPhoto } from '@/photos/CropPhoto'
import { CroppedPhoto } from '@/photos/CroppedPhoto'
import type { PhotoCrop } from '@rebloomify/core'
import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Sparkles, Trash2 } from 'lucide-react'
import type { Brewable, LabelScan } from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { fetchAiConnection, fetchPhotoUploads, scanBagLabel } from '@/lib/api'
import { photoToDataUrl } from '@/lib/image'
import { useLoad } from '@/lib/useLoad'

const PROBLEMS = {
  'not-connected': 'Your AI connection has ended. Set it up again in Settings.',
  'no-credit': 'Your AI account is out of credit.',
  failed: 'The photo could not be read. Try a clearer, closer photo.',
} as const

/** The first image among dropped or pasted files, if there is one. */
function firstImage(files: FileList | null | undefined): File | null {
  return (
    [...(files ?? [])].find((file) => file.type.startsWith('image/')) ?? null
  )
}

/**
 * A photo of the coffee bag for a recipe. Add one by clicking to choose a
 * file, dropping an image on the box, or pasting an image. Whatever comes
 * in is scaled down in the browser first; the original is never uploaded.
 *
 * The photo is saved with the recipe by whoever owns this control's state.
 * With an AI connection it can also fill in the coffee details.
 */
export function BagPhoto({
  photo,
  onPhoto,
  onScan,
  crop = null,
  onCrop,
}: {
  /** The current photo: a freshly chosen data URL, or a saved photo's URL. */
  photo: string | null
  /** Called with a new photo (data URL), or null when it is removed. */
  onPhoto: (photo: string | null) => void
  /** The part of the photo that is shown, when it has been cropped. */
  crop?: PhotoCrop | null
  /** Called with a new crop (null for the whole photo); offers cropping. */
  onCrop?: (crop: PhotoCrop | null) => void
  /**
   * The details read from the bag, and coffees here that it looks like.
   * Left out where there are no details to fill in, which hides scanning.
   */
  onScan?: (scan: LabelScan, matches: Brewable[]) => void
}) {
  const [version, setVersion] = useState(0)
  const connection = useLoad('ai-connection', fetchAiConnection, version)
  const uploads = useLoad('photo-uploads', fetchPhotoUploads)
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [state, setState] = useState<
    { kind: 'idle' | 'reading' | 'done' } | { kind: 'problem'; message: string }
  >({ kind: 'idle' })

  // Connecting AI happens in another tab; pick it up when this one is back.
  useEffect(() => {
    const recheck = () => setVersion((current) => current + 1)
    window.addEventListener('focus', recheck)
    return () => window.removeEventListener('focus', recheck)
  }, [])

  /** Process an incoming image (from any route) and hand it to the owner. */
  const accept = (file: File | null) => {
    if (!file) return
    photoToDataUrl(file)
      .then((dataUrl) => {
        onPhoto(dataUrl)
        setState({ kind: 'idle' })
      })
      .catch(() =>
        setState({
          kind: 'problem',
          message: 'That could not be opened as a photo.',
        }),
      )
  }

  // Pasting an image anywhere on the page adds it. Pastes without an image
  // (ordinary text into a field) are left alone. The listener is attached
  // once and always calls the latest `accept`.
  const latestAccept = useRef(accept)
  useEffect(() => {
    latestAccept.current = accept
  })
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const image = firstImage(event.clipboardData?.files)
      if (!image) return
      event.preventDefault()
      latestAccept.current(image)
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [])

  const canSave = uploads.status === 'ready' && uploads.data
  const ai = connection.status === 'ready' ? connection.data : null
  // Only a freshly chosen photo (a data URL) can be sent to be read.
  const scannable = photo?.startsWith('data:') ?? false

  async function scan() {
    if (!photo) return
    setState({ kind: 'reading' })
    const result = await scanBagLabel(photo).catch(
      () => ({ ok: false, reason: 'failed' }) as const,
    )
    if (result.ok) {
      onScan?.(result.scan, result.matches)
      setState({ kind: 'done' })
    } else {
      if (result.reason === 'not-connected')
        setVersion((current) => current + 1)
      setState({ kind: 'problem', message: PROBLEMS[result.reason] })
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={input}
        type="file"
        accept="image/*"
        aria-label="Photo of the coffee bag"
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          accept(firstImage(event.target.files))
          // Allow choosing the same photo again.
          event.target.value = ''
        }}
      />
      <button
        type="button"
        data-testid="photo-drop"
        aria-label={
          photo
            ? 'Change the photo: click to choose, drop or paste an image'
            : 'Add a photo of the bag: click to choose, drop or paste an image'
        }
        className={
          'flex min-h-28 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed p-3 text-center text-sm transition-colors ' +
          (dragging ? 'border-primary bg-accent' : 'hover:bg-accent')
        }
        onClick={() => input.current?.click()}
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          accept(firstImage(event.dataTransfer.files))
        }}
      >
        {photo ? (
          <CroppedPhoto
            src={photo}
            crop={crop}
            alt="The coffee bag"
            maxWidthRem={24}
            maxHeightRem={14}
            className="rounded-md"
            data-testid="photo-preview"
          />
        ) : (
          <>
            <ImagePlus
              aria-hidden="true"
              className="text-muted-foreground size-6"
            />
            <span className="font-medium">Add a photo of the bag</span>
          </>
        )}
        <span className="text-muted-foreground text-xs">
          Click to choose, drop an image here, or paste one
        </span>
      </button>
      {photo && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              onPhoto(null)
              setState({ kind: 'idle' })
            }}
          >
            <Trash2 aria-hidden="true" /> Remove photo
          </Button>
          {onCrop && <CropPhoto photo={photo} crop={crop} onCrop={onCrop} />}
          {onScan && scannable && ai?.connected && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={state.kind === 'reading'}
              onClick={scan}
            >
              <Sparkles aria-hidden="true" />
              {state.kind === 'reading'
                ? 'Reading the bag…'
                : 'Fill in details from the photo'}
            </Button>
          )}
        </div>
      )}
      {photo && uploads.status === 'ready' && !canSave && (
        <p className="text-muted-foreground text-xs">
          Photos cannot be saved on this server yet, so this one will not be
          kept with the recipe.
        </p>
      )}
      {onScan && ai && !ai.connected && (
        <p className="text-muted-foreground text-xs">
          {/* A new tab, so the recipe being edited here is not lost. */}
          <a
            href="/settings#ai"
            target="_blank"
            rel="noopener"
            className="text-foreground underline"
          >
            Set up an AI connection
          </a>{' '}
          to fill in the details below from the photo, and to draft a recipe
          from the roaster’s brewing advice (opens in a new tab).
        </p>
      )}
      {state.kind === 'done' && (
        <p role="status" className="text-sm">
          Filled in from the photo. Check it before saving.
        </p>
      )}
      {state.kind === 'problem' && (
        <p role="alert" className="text-destructive text-sm">
          {state.message}
        </p>
      )}
    </div>
  )
}
