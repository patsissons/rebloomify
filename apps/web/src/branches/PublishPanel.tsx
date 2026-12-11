import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import {
  XBLOOM_HUB_SHARE_URL,
  type Iteration,
  type Recipe,
} from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { publishIteration, unpublishIteration } from '@/lib/api'
import { DiffView } from '@/recipes/DiffView'
import { RecipeView } from '@/recipes/RecipeView'
import { HubSharePanel } from './HubSharePanel'

const PROBLEMS = {
  'not-a-share-link':
    'That is not an xBloom share link. In the xBloom app, open the recipe, choose Share and copy the link.',
  'source-unavailable': 'xBloom did not respond. Please try again in a moment.',
  failed: 'Linking failed. Please try again.',
} as const

/** Where an iteration lives on xBloom, for anyone viewing it. */
export function PublishedLinks({ iteration }: { iteration: Iteration }) {
  if (!iteration.published) return null
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <a
        href={iteration.published.shareUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 underline"
      >
        Open in the xBloom app{' '}
        <ExternalLink aria-hidden="true" className="size-3.5" />
      </a>
      {iteration.published.hubUrl && (
        <a
          href={iteration.published.hubUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 underline"
        >
          On the xBloom Recipe Hub{' '}
          <ExternalLink aria-hidden="true" className="size-3.5" />
        </a>
      )}
    </p>
  )
}

/**
 * Guided hand-off for getting an iteration onto xBloom. xBloom's hub only
 * accepts recipes that already exist in an xBloom account, so the author
 * recreates the recipe in the xBloom app, links its share link here (which
 * checks the two match), then shares that link on the hub themselves.
 */
export function PublishPanel({
  iteration,
  defaultName,
  defaultDescription,
  onChanged,
}: {
  iteration: Iteration
  /** The recipe's name here, offered as its name on the hub. */
  defaultName: string
  /** The recipe's description here, offered as the hub description. */
  defaultDescription: string
  /** Called after linking or unlinking, to reload the branch. */
  onChanged: () => void
}) {
  const [shareUrl, setShareUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [mismatch, setMismatch] = useState<Recipe | null>(null)

  async function link(force: boolean) {
    setBusy(true)
    setProblem(null)
    const result = await publishIteration(iteration.id, shareUrl, force)
    setBusy(false)
    if (result.ok) {
      setMismatch(null)
      onChanged()
    } else if (result.reason === 'mismatch') {
      setMismatch(result.xbloomRecipe)
    } else {
      setMismatch(null)
      setProblem(PROBLEMS[result.reason])
    }
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          {iteration.published ? 'Publishing details' : 'Publish to xBloom'}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Publish to xBloom</DialogTitle>
          <DialogDescription>
            xBloom’s Recipe Hub only accepts recipes that are already in your
            xBloom account, so this takes three short steps. You do each one;
            ReBloomify never signs in to xBloom for you.
          </DialogDescription>
        </DialogHeader>

        <ol className="flex flex-col gap-5 text-sm">
          <li className="flex flex-col gap-2">
            <h4 className="font-semibold">
              1. Create this recipe in the xBloom app
            </h4>
            <RecipeView recipe={iteration.recipe} />
          </li>

          <li className="flex flex-col gap-2">
            <h4 className="font-semibold">
              2. Share it from the app and paste the link here
            </h4>
            {iteration.published ? (
              <div className="flex flex-wrap items-center gap-3">
                <span>Linked. The xBloom recipe matches this iteration.</span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true)
                    await unpublishIteration(iteration.id).catch(() => {})
                    setBusy(false)
                    onChanged()
                  }}
                >
                  Unlink
                </Button>
              </div>
            ) : (
              <form
                className="flex flex-wrap gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  void link(false)
                }}
              >
                <Input
                  aria-label="xBloom share link"
                  className="min-w-0 flex-1"
                  placeholder="https://share-h5.xbloom.com/?id=…"
                  value={shareUrl}
                  onChange={(event) => {
                    setShareUrl(event.target.value)
                    setMismatch(null)
                  }}
                />
                <Button type="submit" disabled={busy || !shareUrl.trim()}>
                  {busy ? 'Checking…' : 'Check and link'}
                </Button>
              </form>
            )}
            {problem && (
              <p role="alert" className="text-destructive">
                {problem}
              </p>
            )}
            {mismatch && (
              <div
                role="alert"
                className="flex flex-col gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3"
              >
                <p>
                  The xBloom recipe is not the same as this iteration. Fix these
                  in the xBloom app and check again:
                </p>
                <DiffView before={iteration.recipe} after={mismatch} />
                <Button
                  variant="ghost"
                  size="sm"
                  className="self-start"
                  disabled={busy}
                  onClick={() => void link(true)}
                >
                  Link it anyway
                </Button>
              </div>
            )}
          </li>

          <li className="flex flex-col gap-2">
            <h4 className="font-semibold">
              3. Share the same link on the xBloom Recipe Hub
            </h4>
            <p>
              Open the hub’s Share Recipe page, paste the link, add the coffee
              details and submit. Once the hub lists it, this iteration links to
              it automatically (within a day).
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <a
                  href={XBLOOM_HUB_SHARE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open the hub’s Share Recipe page{' '}
                  <ExternalLink aria-hidden="true" />
                </a>
              </Button>
              {iteration.published && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    void navigator.clipboard?.writeText(
                      iteration.published!.shareUrl,
                    )
                  }
                >
                  Copy the link
                </Button>
              )}
            </div>
            {iteration.published && !iteration.published.hubUrl && (
              <HubSharePanel
                iterationId={iteration.id}
                defaultName={defaultName}
                defaultDescription={defaultDescription}
              />
            )}
          </li>
        </ol>
      </DialogContent>
    </Dialog>
  )
}
