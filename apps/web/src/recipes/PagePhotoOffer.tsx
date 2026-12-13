import { useEffect, useState } from 'react'
import { isPageUrl } from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { fetchPagePhoto } from '@/lib/api'
import { photoToDataUrl } from '@/lib/image'
import { useDebounced } from '@/lib/useDebounced'

/**
 * When the roaster's page for the coffee is known, shows the photo on it
 * and offers to use that as the recipe's photo: roasters usually post a
 * cleaner picture of the label than a phone takes. Nothing changes unless
 * the offer is taken, and the photo goes through the same scaling as any
 * other.
 */
export function PagePhotoOffer({
  url,
  hasPhoto,
  onUse,
}: {
  /** The roaster's page, as typed so far. */
  url: string
  /** Whether the recipe has a photo already (the offer then replaces it). */
  hasPhoto: boolean
  onUse: (photo: string) => void
}) {
  const settled = useDebounced(url.trim())
  const [found, setFound] = useState<{
    url: string
    blob: Blob
    preview: string
  } | null>(null)
  const [state, setState] = useState<'idle' | 'using' | 'used' | 'failed'>(
    'idle',
  )

  useEffect(() => {
    if (!isPageUrl(settled)) return
    const controller = new AbortController()
    let preview: string | null = null
    void fetchPagePhoto(settled, controller.signal).then((blob) => {
      if (controller.signal.aborted || !blob) return
      preview = URL.createObjectURL(blob)
      setFound({ url: settled, blob, preview })
      setState('idle')
    })
    return () => {
      controller.abort()
      if (preview) URL.revokeObjectURL(preview)
    }
  }, [settled])

  // Only for the address it was found at: a changed address starts again.
  if (!found || found.url !== url.trim()) return null
  if (state === 'used') {
    return (
      <p role="status" className="text-sm">
        Using the photo from the roaster’s page.
      </p>
    )
  }
  return (
    <div
      data-testid="page-photo-offer"
      className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm"
    >
      <img
        src={found.preview}
        alt="The photo on the roaster’s page"
        className="size-20 rounded-md object-contain"
      />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
        <p>
          The roaster’s page has a photo of this coffee.{' '}
          {hasPhoto
            ? 'Use it instead of yours?'
            : 'Use it as the recipe’s photo?'}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={state === 'using'}
          onClick={async () => {
            setState('using')
            try {
              onUse(
                await photoToDataUrl(
                  new File([found.blob], 'roaster-photo', {
                    type: found.blob.type,
                  }),
                ),
              )
              setState('used')
            } catch {
              setState('failed')
            }
          }}
        >
          Use the roaster’s photo
        </Button>
        {state === 'failed' && (
          <p role="alert" className="text-destructive">
            That photo could not be used.
          </p>
        )}
      </div>
    </div>
  )
}
