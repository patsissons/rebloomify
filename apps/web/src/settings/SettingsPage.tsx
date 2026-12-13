import { useState } from 'react'
import { AI_PROVIDERS, type AiConnection } from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { HubConnect } from '@/branches/HubSharePanel'
import {
  disconnectAi,
  disconnectHub,
  fetchAiConnection,
  fetchHubConnection,
} from '@/lib/api'
import { ConnectProvider, type Provider } from './ConnectProvider'
import { useLoad } from '@/lib/useLoad'
import { signInUrl, useSession } from '@/session/SessionContext'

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
  const [busy, setBusy] = useState(false)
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
        <ConnectProvider
          provider={provider}
          returnTo="/settings"
          onConnected={onChanged}
        />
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
