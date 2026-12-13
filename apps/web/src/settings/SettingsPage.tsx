import { useState } from 'react'
import {
  AI_MODELS,
  AI_PROVIDERS,
  DEFAULT_AI_MODELS,
  type AiConnection,
  type AiModelChoice,
  type AiModelId,
} from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { HubConnect } from '@/recipes/HubSharePanel'
import {
  disconnectAi,
  disconnectHub,
  fetchAiConnection,
  fetchHubConnection,
  saveAiModels,
} from '@/lib/api'
import { LockKeyhole } from 'lucide-react'
import { ConnectProvider, type Provider } from './ConnectProvider'
import { useLoad } from '@/lib/useLoad'
import { signInUrl, useSession } from '@/session/SessionContext'

const cents = (value: number) =>
  value < 1 ? `under 1¢` : `about ${Math.round(value)}¢`

const JOBS = [
  {
    key: 'scan',
    label: 'Reading a bag photo',
    cost: (model: (typeof AI_MODELS)[number]) => cents(model.scanCents),
  },
  {
    key: 'draft',
    label: 'Drafting a recipe',
    cost: (model: (typeof AI_MODELS)[number]) => cents(model.draftCents),
  },
] as const

/** Which model does each job. Saved as soon as it is changed. */
function ModelChoice({
  models,
  onChanged,
}: {
  models: AiModelChoice
  onChanged: () => void
}) {
  const [chosen, setChosen] = useState(models)
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>(
    'idle',
  )
  return (
    <fieldset className="flex flex-col gap-2 text-sm">
      <legend className="mb-1 font-medium">Models</legend>
      {JOBS.map((job) => (
        <div key={job.key} className="flex flex-col gap-1">
          <label
            htmlFor={`ai-model-${job.key}`}
            className="text-muted-foreground"
          >
            {job.label}
          </label>
          <select
            id={`ai-model-${job.key}`}
            className="border-input bg-background h-9 max-w-full rounded-md border px-2 text-sm"
            value={chosen[job.key]}
            disabled={state === 'saving'}
            onChange={async (event) => {
              const next = {
                ...chosen,
                [job.key]: event.target.value as AiModelId,
              }
              setChosen(next)
              setState('saving')
              try {
                await saveAiModels(next)
                setState('saved')
                onChanged()
              } catch {
                setChosen(chosen)
                setState('failed')
              }
            }}
          >
            {AI_MODELS.map((model) => (
              <option key={model.id} value={model.id}>
                {model.name} ({job.cost(model)} each)
                {DEFAULT_AI_MODELS[job.key] === model.id ? ' · default' : ''}
              </option>
            ))}
          </select>
        </div>
      ))}
      <p className="text-muted-foreground text-xs">
        Costs are rough, measured on one real bag, and are charged by OpenRouter
        to your account. Every model here reads photos and searches the web;
        they differ in price and in how carefully they reason.
      </p>
      {state === 'saved' && (
        <p role="status" className="text-xs">
          Saved.
        </p>
      )}
      {state === 'failed' && (
        <p role="alert" className="text-destructive text-xs">
          That could not be saved. Please try again.
        </p>
      )}
    </fieldset>
  )
}

/** How a stored credential is kept, said plainly beside each connection. */
function StoredSafely({ what, name }: { what: string; name: string }) {
  return (
    <p
      data-testid="stored-safely"
      className="text-muted-foreground flex max-w-prose items-start gap-1.5 text-xs"
    >
      <LockKeyhole aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <span>
        {what} is never stored in plain text. It is encrypted before it is
        saved, is never sent back to your browser, and is deleted when you
        disconnect {name}.
      </span>
    </p>
  )
}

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

      {connected && (
        <ModelChoice models={connection.models} onChanged={onChanged} />
      )}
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
      <StoredSafely what={`Your ${provider.name} key`} name={provider.name} />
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
      <StoredSafely what="Your xBloom sign-in token" name="xBloom" />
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
