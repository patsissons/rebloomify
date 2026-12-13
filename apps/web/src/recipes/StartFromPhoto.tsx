import { useEffect, useRef, useState } from 'react'
import { Camera } from 'lucide-react'
import {
  AI_PROVIDERS,
  isPageUrl,
  type Brewable,
  type LabelScan,
  type Recipe,
  type RecipeDraft,
} from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { draftRecipe, fetchAiConnection, scanBagLabel } from '@/lib/api'
import { photoToDataUrl } from '@/lib/image'
import { useLoad } from '@/lib/useLoad'
import { signInUrl, useSession } from '@/session/SessionContext'
import { ConnectProvider } from '@/settings/ConnectProvider'
import {
  DraftProblem,
  DraftResult,
  draftRequest,
  PageUrlField,
} from './DraftRecipe'

const PROBLEMS = {
  'not-connected': 'Your AI connection has ended. Set it up again in Settings.',
  'no-credit': 'Your AI account is out of credit.',
} as const

/** The provider these features run on. */
const PROVIDER = AI_PROVIDERS[0]

type State =
  | { kind: 'idle' | 'reading' | 'drafting' }
  | { kind: 'done'; draft: RecipeDraft }
  | { kind: 'problem'; message: string; detail?: string | null }

/**
 * Start a new recipe from one photo of the bag: the label is read into the
 * coffee details, then a recipe is drafted from the roaster's brewing
 * advice, and both are left in the editor to check and save. The same two
 * steps can be done separately further down the form. Runs on the user's
 * own AI account.
 */
export function StartFromPhoto({
  tea,
  doseG,
  pageUrl,
  onPageUrl,
  onPhoto,
  onScan,
  onDraft,
}: {
  /** The roaster's page for the coffee, kept with the coffee details. */
  pageUrl: string
  onPageUrl: (pageUrl: string) => void
  tea: boolean
  /** The dose in the editor: the draft is made for it. */
  doseG: number
  /** The photo, scaled down, to keep with the recipe. */
  onPhoto: (photo: string) => void
  /** The details read from the bag, and coffees here that it looks like. */
  onScan: (scan: LabelScan, matches: Brewable[]) => void
  onDraft: (recipe: Recipe) => void
}) {
  const { user, ready } = useSession()
  const [version, setVersion] = useState(0)
  const connection = useLoad('ai-connection', fetchAiConnection, version)
  const input = useRef<HTMLInputElement>(null)
  const [state, setState] = useState<State>({ kind: 'idle' })
  const url = pageUrl
  // Seen without a connection on this visit, so one that appears is new.
  const [wasDisconnected, setWasDisconnected] = useState(false)

  // Connecting AI happens in another tab; pick it up when this one is back.
  useEffect(() => {
    const recheck = () => setVersion((current) => current + 1)
    window.addEventListener('focus', recheck)
    return () => window.removeEventListener('focus', recheck)
  }, [])

  const what = tea ? 'tea' : 'coffee'
  const maker = tea ? 'producer' : 'roaster'
  const ai = connection.status === 'ready' ? connection.data : null
  // Nothing to offer where AI is switched off on this server.
  if (ready && user && connection.status === 'ready' && !ai) return null
  const connected = Boolean(user && ai?.connected)
  const busy = state.kind === 'reading' || state.kind === 'drafting'
  const badUrl = url.trim() !== '' && !isPageUrl(url.trim())
  if (user && ai && !ai.connected && !wasDisconnected) {
    setWasDisconnected(true)
  }
  // A key was just pasted, or the provider's approval page sent us back.
  const justConnected =
    wasDisconnected ||
    new URLSearchParams(window.location.search).get('ai') === 'connected'

  async function start(file: File | null) {
    if (!file) return
    let photo: string
    try {
      photo = await photoToDataUrl(file)
    } catch {
      setState({
        kind: 'problem',
        message: 'That could not be opened as a photo.',
      })
      return
    }
    onPhoto(photo)
    setState({ kind: 'reading' })
    const read = await scanBagLabel(photo).catch(
      () => ({ ok: false, reason: 'failed' }) as const,
    )
    if (!read.ok) {
      if (read.reason === 'not-connected') setVersion((current) => current + 1)
      setState({
        kind: 'problem',
        message:
          read.reason === 'failed'
            ? 'The photo could not be read. Try a clearer, closer photo, or fill in the details below yourself.'
            : PROBLEMS[read.reason],
      })
      return
    }
    onScan(read.scan, read.matches)
    if (!read.scan.name?.trim() && !read.scan.roaster?.trim()) {
      setState({
        kind: 'problem',
        message: `The photo did not show the ${what}’s name or ${maker}, so no recipe was drafted. Fill them in below, then use “Draft a recipe for this ${what}”.`,
      })
      return
    }
    setState({ kind: 'drafting' })
    const drafted = await draftRecipe(
      draftRequest({ ...read.scan, pageUrl: url }, tea, doseG),
    ).catch(() => ({ ok: false, reason: 'failed', detail: null }) as const)
    if (!drafted.ok) {
      setState({
        kind: 'problem',
        message:
          drafted.reason === 'failed'
            ? `The details below are filled in from the photo, but a recipe could not be drafted. Try “Draft a recipe for this ${what}” below.`
            : PROBLEMS[drafted.reason],
        detail: drafted.detail,
      })
      return
    }
    onDraft(drafted.draft.recipe)
    setState({ kind: 'done', draft: drafted.draft })
  }

  return (
    <section
      aria-label="Start from a photo of the bag"
      data-testid="start-from-photo"
      className="bg-card flex flex-col gap-2 rounded-xl border p-4 text-sm"
    >
      <p className="font-medium">Have the bag in front of you?</p>
      <p className="text-muted-foreground">
        Take or choose a photo of it. The label is read into the {what} details,
        and a recipe is drafted from the {maker}’s brewing advice, for you to
        check and save. It runs on your own AI account and costs a few cents.
      </p>
      {connected && (
        <PageUrlField
          id="start-page-url"
          value={url}
          onChange={onPageUrl}
          tea={tea}
        />
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        aria-label="Photo of the bag to start from"
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const file =
            [...(event.target.files ?? [])].find((item) =>
              item.type.startsWith('image/'),
            ) ?? null
          // Allow choosing the same photo again.
          event.target.value = ''
          void start(file)
        }}
      />
      <Button
        type="button"
        className="self-start"
        disabled={!connected || busy || badUrl}
        onClick={() => input.current?.click()}
      >
        <Camera aria-hidden="true" />
        {state.kind === 'reading'
          ? 'Reading the bag…'
          : state.kind === 'drafting'
            ? 'Looking up brewing advice…'
            : 'Start from a photo of the bag'}
      </Button>
      {busy && (
        <p role="status" className="text-muted-foreground">
          {state.kind === 'reading'
            ? 'Step 1 of 2: reading the label.'
            : `Step 2 of 2: the details are filled in; now searching for the ${maker}’s brewing advice. This can take up to a minute.`}
        </p>
      )}
      {ready && !user && (
        <p>
          <a href={signInUrl()} className="underline">
            Sign in
          </a>{' '}
          to use this.
        </p>
      )}
      {user && ai && !ai.connected && (
        <div
          data-testid="start-from-photo-connect"
          className="flex flex-col gap-3 rounded-lg border p-3"
        >
          <div className="flex flex-col gap-1">
            <p className="font-medium">First, connect an AI account (once)</p>
            <p className="text-muted-foreground">
              Reading the bag and looking up brewing advice run on your own{' '}
              {PROVIDER.name} account, which you pay directly. If you do not
              have one, connecting takes you through creating it; it needs a
              little credit before it will work.
            </p>
          </div>
          <ConnectProvider
            provider={PROVIDER}
            returnTo={window.location.pathname + window.location.search}
            onConnected={() => setVersion((current) => current + 1)}
          />
        </div>
      )}
      {connected && state.kind === 'idle' && justConnected && (
        <p role="status">
          Your AI account is connected. Now take or choose a photo of the bag.
        </p>
      )}
      {state.kind === 'done' && (
        <DraftResult
          draft={state.draft}
          tea={tea}
          lead="The details and the recipe below are filled in from the photo."
        />
      )}
      {new URLSearchParams(window.location.search).get('ai') === 'failed' &&
        !connected && (
          <p role="alert" className="text-destructive">
            Connecting did not complete. Please try again.
          </p>
        )}
      {state.kind === 'problem' && (
        <DraftProblem message={state.message} detail={state.detail} />
      )}
    </section>
  )
}
