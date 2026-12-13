import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import type { AI_PROVIDERS } from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { saveAiKey } from '@/lib/api'

export type Provider = (typeof AI_PROVIDERS)[number]

const KEY_PROBLEMS = {
  'invalid-key': 'That key was not accepted. Check it and try again.',
  unavailable: 'The key could not be checked right now. Try again shortly.',
  failed: 'Saving failed. Please try again.',
} as const

/**
 * The two ways to connect an AI provider: approve it on the provider's
 * site (which leaves this page and comes back to `returnTo`), or paste an
 * existing key (which stays here and calls `onConnected`).
 */
export function ConnectProvider({
  provider,
  returnTo,
  onConnected,
}: {
  provider: Provider
  /** Where the provider's approval page sends the browser back to. */
  returnTo: string
  onConnected: () => void
}) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-3">
      {provider.oauth && (
        <div className="flex flex-col gap-1">
          <Button asChild size="sm" className="self-start">
            <a
              href={`/api/ai/connect/${provider.id}?return_to=${encodeURIComponent(returnTo)}`}
            >
              Connect with {provider.name}
            </a>
          </Button>
          <p className="text-muted-foreground text-xs">
            Takes you to {provider.name} to approve, then back here.
          </p>
        </div>
      )}
      <form
        className="flex flex-col gap-1.5"
        onSubmit={async (event) => {
          event.preventDefault()
          setBusy(true)
          setProblem(null)
          const outcome = await saveAiKey(provider.id, key)
          setBusy(false)
          if (outcome === 'saved') {
            setKey('')
            onConnected()
          } else {
            setProblem(KEY_PROBLEMS[outcome])
          }
        }}
      >
        <label
          htmlFor={`ai-key-${provider.id}`}
          className="text-sm font-medium"
        >
          Or paste an existing API key
        </label>
        <div className="flex flex-wrap gap-2">
          <Input
            id={`ai-key-${provider.id}`}
            type="password"
            autoComplete="off"
            className="min-w-0 flex-1"
            placeholder={provider.keyPlaceholder}
            value={key}
            onChange={(event) => setKey(event.target.value)}
          />
          <Button
            type="submit"
            variant="outline"
            disabled={busy || key.trim().length < 8}
          >
            {busy ? 'Checking…' : 'Save key'}
          </Button>
        </div>
        <p className="text-muted-foreground text-xs">
          The key is checked with {provider.name}, then stored encrypted.{' '}
          <a
            href={provider.keysUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 underline"
          >
            Get a key <ExternalLink aria-hidden="true" className="size-3" />
          </a>
        </p>
        {problem && (
          <p role="alert" className="text-destructive text-sm">
            {problem}
          </p>
        )}
      </form>
    </div>
  )
}
