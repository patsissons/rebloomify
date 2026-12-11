import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { AI_PROVIDERS, type AiConnection } from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { HubConnect } from '@/branches/HubSharePanel'
import { Input } from '@/components/ui/input'
import {
  disconnectAi,
  disconnectHub,
  fetchAiConnection,
  fetchHubConnection,
  saveAiKey,
} from '@/lib/api'
import { useLoad } from '@/lib/useLoad'
import { signInUrl, useSession } from '@/session/SessionContext'

type Provider = (typeof AI_PROVIDERS)[number]

const KEY_PROBLEMS = {
  'invalid-key': 'That key was not accepted. Check it and try again.',
  unavailable: 'The key could not be checked right now. Try again shortly.',
  failed: 'Saving failed. Please try again.',
} as const

/** One AI connector: connect by approval, or by pasting a key. */
function ProviderCard({
  provider,
  connection,
  onChanged,
}: {
  provider: Provider
  connection: AiConnection
  onChanged: () => void
}) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const connected = connection.provider === provider.id

  return (
    <li
      aria-label={provider.name}
      className="bg-card flex flex-col gap-3 rounded-xl border p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-base font-semibold">{provider.name}</h4>
        <span
          data-testid="ai-status"
          className={
            'rounded-full border px-2 py-0.5 text-xs ' +
            (connected
              ? 'border-emerald-600/50 text-emerald-700 dark:text-emerald-400'
              : 'text-muted-foreground')
          }
        >
          {connected ? 'Connected' : 'Not connected'}
        </span>
      </div>
      <p className="text-muted-foreground text-sm">{provider.description}</p>

      {connected ? (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            await disconnectAi().catch(() => {})
            setBusy(false)
            onChanged()
          }}
        >
          Disconnect {provider.name}
        </Button>
      ) : (
        <div className="flex flex-col gap-3">
          {provider.oauth && (
            <div className="flex flex-col gap-1">
              <Button asChild size="sm" className="self-start">
                <a href={`/api/ai/connect/${provider.id}?return_to=/settings`}>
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
                onChanged()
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
      )}
    </li>
  )
}

function AiSection() {
  const [version, setVersion] = useState(0)
  const connection = useLoad('settings-ai', fetchAiConnection, version)
  const outcome = new URLSearchParams(window.location.search).get('ai')

  return (
    <section
      id="ai"
      aria-label="AI connections"
      className="flex flex-col gap-3"
    >
      <h3 className="text-xl font-semibold tracking-tight">AI connections</h3>
      <p className="text-muted-foreground max-w-prose text-sm">
        AI features, such as filling in a recipe from a photo of the bag, run on
        your own AI account. Connect one provider; you pay it directly for what
        you use.
      </p>
      {outcome === 'connected' && (
        <p role="status" className="text-sm">
          Connected. If you came from a recipe, go back to that tab.
        </p>
      )}
      {outcome === 'failed' && (
        <p role="alert" className="text-destructive text-sm">
          Connecting did not complete. Please try again.
        </p>
      )}
      {connection.status === 'ready' &&
        (connection.data === null ? (
          <p>AI features are not available on this server.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {AI_PROVIDERS.map((provider) => (
              <ProviderCard
                key={provider.id}
                provider={provider}
                connection={connection.data!}
                onChanged={() => setVersion((current) => current + 1)}
              />
            ))}
          </ul>
        ))}
    </section>
  )
}

function HubSection() {
  const [version, setVersion] = useState(0)
  const connection = useLoad('settings-hub', fetchHubConnection, version)
  if (connection.status !== 'ready' || connection.data === null) return null

  return (
    <section aria-label="xBloom account" className="flex flex-col gap-3">
      <h3 className="text-xl font-semibold tracking-tight">xBloom account</h3>
      <p className="text-muted-foreground max-w-prose text-sm">
        Used only to share your recipes on xBloom’s Recipe Hub when you ask.
        Connect it here ahead of time, or from a recipe’s Publish to xBloom
        dialog, by scanning a code in the xBloom app. No password is needed.
      </p>
      {connection.data.connected ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span>
            Connected
            {connection.data.userName ? ` as ${connection.data.userName}` : ''}.
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              await disconnectHub().catch(() => {})
              setVersion((current) => current + 1)
            }}
          >
            Disconnect xBloom
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2 text-sm">
          <p data-testid="hub-status">Not connected.</p>
          <HubConnect
            onConnected={() => setVersion((current) => current + 1)}
          />
        </div>
      )}
    </section>
  )
}

/** Account settings: connections to outside services. */
export function SettingsPage() {
  const { user, ready } = useSession()
  if (!ready) return <p>Loading…</p>
  if (!user) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p>Sign in to manage your settings.</p>
        <Button asChild>
          <a href={signInUrl()}>Sign in</a>
        </Button>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-10">
      <h2 className="text-2xl font-semibold tracking-tight">Settings</h2>
      <AiSection />
      <HubSection />
    </div>
  )
}
