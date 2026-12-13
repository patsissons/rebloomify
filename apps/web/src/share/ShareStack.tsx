import { useState } from 'react'
import { Check, Link2, QrCode, Share2 } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'

/**
 * Three small buttons for one address: share it (the device's share sheet,
 * or copying where there is none), show it as a QR code, and copy it.
 */
export function ShareStack({
  url,
  label,
  title,
}: {
  url: string
  /** What the address is, for button names and the QR heading. */
  label: string
  /** The title handed to the share sheet. */
  title: string
}) {
  // Which button last copied, so that one shows a tick for a moment.
  const [copied, setCopied] = useState<'share' | 'copy' | null>(null)
  const copy = async (from: 'share' | 'copy') => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(from)
      window.setTimeout(() => setCopied(null), 1200)
    } catch {
      // Nothing to copy with: the address is still in the QR dialog.
    }
  }
  const share = async () => {
    if (typeof navigator.share !== 'function') return copy('share')
    try {
      await navigator.share({ title, url })
    } catch (error) {
      // Closing the sheet is an answer; anything else falls back to copying.
      if ((error as { name?: string } | null)?.name !== 'AbortError') {
        await copy('share')
      }
    }
  }
  return (
    <span data-testid="share-stack" className="inline-flex items-center">
      <Button
        variant="ghost"
        size="icon"
        className="size-8"
        aria-label={`Share ${label}`}
        title="Share"
        onClick={() => void share()}
      >
        {copied === 'share' ? (
          <Check aria-hidden="true" />
        ) : (
          <Share2 aria-hidden="true" />
        )}
      </Button>
      <Dialog>
        <DialogTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label={`QR code for ${label}`}
            title="QR code"
          >
            <QrCode aria-hidden="true" />
          </Button>
        </DialogTrigger>
        <DialogContent className="text-center sm:max-w-sm">
          <DialogHeader className="sm:text-center">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              Scan with a phone camera to open {label}.
            </DialogDescription>
          </DialogHeader>
          <div className="mx-auto rounded-lg bg-white p-3">
            <QRCodeSVG
              value={url}
              size={220}
              level="M"
              title={`QR code for ${url}`}
            />
          </div>
          <p data-testid="share-url" className="text-sm break-all">
            {url}
          </p>
        </DialogContent>
      </Dialog>
      <Button
        variant="ghost"
        size="icon"
        className="size-8"
        aria-label={`Copy link to ${label}`}
        title="Copy link"
        onClick={() => void copy('copy')}
      >
        {copied === 'copy' ? (
          <Check aria-hidden="true" />
        ) : (
          <Link2 aria-hidden="true" />
        )}
      </Button>
      <span role="status" className="sr-only">
        {copied ? 'Link copied' : ''}
      </span>
    </span>
  )
}
