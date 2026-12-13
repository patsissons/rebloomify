import { useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { Link } from 'react-router'
import {
  isPageUrl,
  type CoffeeDetails,
  type Recipe,
  type RecipeDraft,
} from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { draftRecipe, fetchAiConnection } from '@/lib/api'
import { useLoad } from '@/lib/useLoad'

const PROBLEMS = {
  'not-connected': 'Your AI connection has ended. Set it up again in Settings.',
  'no-credit': 'Your AI account is out of credit.',
  failed: 'A recipe could not be drafted. Please try again.',
} as const

/** What is sent to draft a recipe for the coffee in the form. */
export const draftRequest = (
  coffee: Partial<CoffeeDetails>,
  tea: boolean,
  /** The dose in the editor, which the draft keeps. */
  doseG: number | null = null,
) => ({
  kind: tea ? ('tea' as const) : ('coffee' as const),
  name: coffee.name ?? null,
  roaster: coffee.roaster ?? null,
  origin: coffee.origin ?? null,
  process: coffee.process ?? null,
  varietal: coffee.varietal ?? null,
  roast: coffee.roast ?? null,
  url: coffee.pageUrl?.trim() || null,
  doseG,
})

/** An optional address of the roaster's own page for the coffee. */
export function PageUrlField({
  id,
  value,
  onChange,
  tea,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  tea: boolean
}) {
  const invalid = value.trim() !== '' && !isPageUrl(value.trim())
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-muted-foreground text-xs">
        The {tea ? 'producer' : 'roaster'}’s page for this{' '}
        {tea ? 'tea' : 'coffee'} (optional)
      </label>
      <Input
        id={id}
        type="url"
        inputMode="url"
        value={value}
        maxLength={500}
        placeholder="https://…"
        aria-invalid={invalid}
        onChange={(event) => onChange(event.target.value)}
      />
      <p className="text-muted-foreground text-xs">
        {invalid
          ? 'Give the full address, starting with https://'
          : 'If you have it, the page is read for its brewing advice and its photo, and is saved with the recipe.'}
      </p>
    </div>
  )
}

/** Why a draft failed, with whatever the AI provider or the model said. */
export function DraftProblem({
  message,
  detail,
}: {
  message: string
  detail?: string | null
}) {
  return (
    <div role="alert" className="text-destructive flex flex-col gap-1">
      <p>{message}</p>
      {detail && (
        <p data-testid="draft-problem-detail" className="text-xs break-words">
          What went wrong: {detail}
        </p>
      )}
    </div>
  )
}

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
      {draft.pageProblem && (
        <p data-testid="draft-page-problem">
          The page you gave was not used: {draft.pageProblem}
        </p>
      )}
      {!draft.searched && (
        <p>
          The web search did not work this time, so this was drafted without
          one.
        </p>
      )}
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
      {draft.official.length > 0 && (
        <p data-testid="draft-official">
          Built like xBloom’s own recipes for similar {what}s:{' '}
          {draft.official.map((item, index) => (
            <span key={item.entryId}>
              {index > 0 && ', '}
              <Link
                to={`/recipes/entry/${item.entryId}`}
                target="_blank"
                className="underline"
              >
                {item.title}
              </Link>
            </span>
          ))}
          .
        </p>
      )}
      {draft.basedOn.length > 0 && (
        <p data-testid="draft-based-on">
          Also shaped by recipes here for similar {what}s:{' '}
          {draft.basedOn.map((item, index) => (
            <span key={item.brewableId}>
              {index > 0 && ', '}
              <Link
                to={`/reblooms/${item.brewableId}`}
                target="_blank"
                className="underline"
              >
                {item.label}
              </Link>
            </span>
          ))}
          .
        </p>
      )}
    </div>
  )
}

/**
 * Draft a recipe for the coffee named in the details, from the roaster's
 * brewing advice (their page, if its address is given, and what a web
 * search finds) and from recipes here for similar coffees. It runs on the
 * user's own AI account. The draft replaces the recipe in the editor,
 * where it can be changed, or undone; nothing is saved by this.
 */
export function DraftRecipe({
  coffee,
  tea,
  doseG,
  onPageUrl,
  onDraft,
}: {
  coffee: Partial<CoffeeDetails>
  /**
   * Given where the coffee details are not on the same form (a new
   * iteration of your own recipe), so the page can be set here.
   */
  onPageUrl?: (pageUrl: string) => void
  tea: boolean
  /** The dose in the editor: the draft is made for it. */
  doseG: number
  onDraft: (recipe: Recipe) => void
}) {
  const [version, setVersion] = useState(0)
  const connection = useLoad('ai-connection', fetchAiConnection, version)
  const [state, setState] = useState<
    | { kind: 'idle' | 'working' }
    | { kind: 'done'; draft: RecipeDraft }
    | { kind: 'problem'; message: string; detail: string | null }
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
  const url = coffee.pageUrl?.trim() ?? ''
  const badUrl = url !== '' && !isPageUrl(url)

  async function draft() {
    setState({ kind: 'working' })
    const result = await draftRecipe(draftRequest(coffee, tea, doseG)).catch(
      () => ({ ok: false, reason: 'failed', detail: null }) as const,
    )
    if (result.ok) {
      onDraft(result.draft.recipe)
      setState({ kind: 'done', draft: result.draft })
    } else {
      if (result.reason === 'not-connected') {
        setVersion((current) => current + 1)
      }
      setState({
        kind: 'problem',
        message: PROBLEMS[result.reason],
        detail: result.detail,
      })
    }
  }

  return (
    <div
      data-testid="draft-recipe"
      className="flex flex-col gap-2 rounded-lg border p-3 text-sm"
    >
      {onPageUrl && (
        <PageUrlField
          id="draft-page-url"
          value={coffee.pageUrl ?? ''}
          onChange={onPageUrl}
          tea={tea}
        />
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        disabled={!named || badUrl || state.kind === 'working'}
        onClick={draft}
      >
        <Sparkles aria-hidden="true" />
        {state.kind === 'working'
          ? 'Looking up brewing advice…'
          : `Draft a recipe for this ${what}`}
      </Button>
      <p className="text-muted-foreground text-xs">
        {named
          ? `Looks up the ${tea ? 'producer' : 'roaster'}’s brewing advice, compares ${tea ? '' : 'xBloom’s own recipes and '}recipes here for similar ${what}s, and turns them into a recipe for the Studio at the dose set above (${doseG} g). It replaces the recipe in the editor, and costs about a cent on your AI account with the default model.`
          : `Fill in the ${what}’s name or ${tea ? 'producer' : 'roaster'} first.`}
      </p>
      {state.kind === 'done' && <DraftResult draft={state.draft} tea={tea} />}
      {state.kind === 'problem' && (
        <DraftProblem message={state.message} detail={state.detail} />
      )}
    </div>
  )
}
