import { useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'
import type { CoffeeDetails, Recipe, RecipeDraft } from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { draftRecipe, fetchAiConnection } from '@/lib/api'
import { useLoad } from '@/lib/useLoad'

const PROBLEMS = {
  'not-connected': 'Your AI connection has ended. Set it up again in Settings.',
  'no-credit': 'Your AI account is out of credit.',
  failed: 'A recipe could not be drafted. Please try again.',
} as const

/** What a draft was based on: whether advice was found, notes, sources. */
export function DraftResult({
  draft,
  tea,
  lead,
}: {
  draft: RecipeDraft
  tea: boolean
  /** Said first, when more than the recipe was filled in. */
  lead?: string
}) {
  const what = tea ? 'tea' : 'coffee'
  return (
    <div role="status" className="flex flex-col gap-1">
      <p className="font-medium">
        {lead && `${lead} `}
        {draft.foundGuidance
          ? `Drafted from the ${tea ? 'producer' : 'roaster'}’s advice.`
          : `No advice for this exact ${what} was found, so this is drafted from similar ones.`}{' '}
        Check it before saving; Undo brings back the recipe it replaced.
      </p>
      {draft.notes && <p>{draft.notes}</p>}
      {draft.sources.length > 0 && (
        <ul aria-label="Sources" className="list-disc pl-5">
          {draft.sources.map((source) => (
            <li key={source.url}>
              <a
                href={source.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="underline"
              >
                {source.title}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * Draft a recipe for the coffee named in the details, from what a web
 * search finds about it (the roaster's own brewing advice above all). It
 * runs on the user's own AI account. The draft replaces the recipe in the
 * editor, where it can be changed, or undone; nothing is saved by this.
 */
export function DraftRecipe({
  coffee,
  tea,
  onDraft,
}: {
  coffee: CoffeeDetails
  tea: boolean
  onDraft: (recipe: Recipe) => void
}) {
  const [version, setVersion] = useState(0)
  const connection = useLoad('ai-connection', fetchAiConnection, version)
  const [state, setState] = useState<
    | { kind: 'idle' | 'working' }
    | { kind: 'done'; draft: RecipeDraft }
    | { kind: 'problem'; message: string }
  >({ kind: 'idle' })

  // Connecting AI happens in another tab; pick it up when this one is back.
  useEffect(() => {
    const recheck = () => setVersion((current) => current + 1)
    window.addEventListener('focus', recheck)
    return () => window.removeEventListener('focus', recheck)
  }, [])

  // Hidden where AI is switched off and until the user has connected an
  // account (the photo box above says how to).
  const ai = connection.status === 'ready' ? connection.data : null
  if (!ai?.connected) return null
  const what = tea ? 'tea' : 'coffee'
  const named = Boolean(coffee.name?.trim() || coffee.roaster?.trim())

  async function draft() {
    setState({ kind: 'working' })
    const result = await draftRecipe({
      kind: tea ? 'tea' : 'coffee',
      name: coffee.name,
      roaster: coffee.roaster,
      origin: coffee.origin,
      process: coffee.process,
      varietal: coffee.varietal,
    }).catch(() => ({ ok: false, reason: 'failed' }) as const)
    if (result.ok) {
      onDraft(result.draft.recipe)
      setState({ kind: 'done', draft: result.draft })
    } else {
      if (result.reason === 'not-connected') {
        setVersion((current) => current + 1)
      }
      setState({ kind: 'problem', message: PROBLEMS[result.reason] })
    }
  }

  return (
    <div
      data-testid="draft-recipe"
      className="flex flex-col gap-2 rounded-lg border p-3 text-sm"
    >
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        disabled={!named || state.kind === 'working'}
        onClick={draft}
      >
        <Sparkles aria-hidden="true" />
        {state.kind === 'working'
          ? 'Looking up brewing advice…'
          : `Draft a recipe for this ${what}`}
      </Button>
      <p className="text-muted-foreground text-xs">
        {named
          ? `Searches the web for the ${tea ? 'producer' : 'roaster'}’s brewing advice and turns it into a recipe for the Studio. It replaces the recipe in the editor, and costs a few cents on your AI account.`
          : `Fill in the ${what}’s name or ${tea ? 'producer' : 'roaster'} first.`}
      </p>
      {state.kind === 'done' && <DraftResult draft={state.draft} tea={tea} />}
      {state.kind === 'problem' && (
        <p role="alert" className="text-destructive">
          {state.message}
        </p>
      )}
    </div>
  )
}
