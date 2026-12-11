import { useEffect, useRef, useState } from 'react'
import { Camera } from 'lucide-react'
import type { LabelScan } from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { fetchAiConnection, scanBagLabel } from '@/lib/api'
import { photoToDataUrl } from '@/lib/image'
import { useLoad } from '@/lib/useLoad'

const PROBLEMS = {
  'not-connected': 'Your OpenRouter connection has ended. Connect again.',
  'no-credit': 'Your OpenRouter account is out of credit.',
  failed: 'The photo could not be read. Try a clearer, closer photo.',
} as const

/**
 * Fill in the coffee details from a photo of the bag, using the user's own
 * OpenRouter account. The photo is read once and not kept.
 *
 * Renders nothing when AI features are not available on this server.
 */
export function ScanBag({ onScan }: { onScan: (scan: LabelScan) => void }) {
  const [version, setVersion] = useState(0)
  const connection = useLoad('ai-connection', fetchAiConnection, version)
  const input = useRef<HTMLInputElement>(null)
  const [state, setState] = useState<
    { kind: 'idle' | 'reading' | 'done' } | { kind: 'problem'; message: string }
  >({ kind: 'idle' })

  // Connecting happens in another tab; pick it up when this one is back.
  useEffect(() => {
    const recheck = () => setVersion((current) => current + 1)
    window.addEventListener('focus', recheck)
    return () => window.removeEventListener('focus', recheck)
  }, [])

  if (connection.status !== 'ready' || connection.data === null) return null

  if (!connection.data) {
    return (
      <p className="text-muted-foreground text-sm">
        <a
          href={`/api/ai/connect?return_to=${encodeURIComponent('/?ai=done')}`}
          target="_blank"
          rel="noopener"
          className="text-foreground underline"
        >
          Connect OpenRouter
        </a>{' '}
        to fill these in from a photo of the bag. It uses your own OpenRouter
        credit (a fraction of a cent per photo).
      </p>
    )
  }

  async function read(file: File | undefined) {
    if (!file) return
    setState({ kind: 'reading' })
    try {
      const result = await scanBagLabel(await photoToDataUrl(file))
      if (result.ok) {
        onScan(result.scan)
        setState({ kind: 'done' })
      } else {
        if (result.reason === 'not-connected') {
          setVersion((current) => current + 1)
        }
        setState({ kind: 'problem', message: PROBLEMS[result.reason] })
      }
    } catch {
      setState({ kind: 'problem', message: PROBLEMS.failed })
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="Photo of the coffee bag"
        className="sr-only"
        onChange={(event) => {
          void read(event.target.files?.[0])
          // Allow choosing the same photo again.
          event.target.value = ''
        }}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        disabled={state.kind === 'reading'}
        onClick={() => input.current?.click()}
      >
        <Camera aria-hidden="true" />
        {state.kind === 'reading' ? 'Reading the bag…' : 'Scan the bag'}
      </Button>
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
