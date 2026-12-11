import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { recipeSchema, type Recipe } from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { addIteration, createBranch, fetchIteration } from '@/lib/api'
import { useLoad } from '@/lib/useLoad'
import { DiffView } from '@/recipes/DiffView'
import { RecipeEditor } from '@/recipes/RecipeEditor'
import { signInUrl, useSession } from '@/session/SessionContext'

/** Edit a copy of an iteration and save it as a new iteration. */
export function RemixPage() {
  const { iterationId = '' } = useParams()
  const base = useLoad(`iteration:${iterationId}`, (signal) =>
    fetchIteration(iterationId, signal),
  )
  if (base.status === 'loading') return <p>Loading recipe…</p>
  if (base.status === 'error') {
    return <p role="alert">That recipe could not be found.</p>
  }
  // Keyed so a different base recipe starts the editor afresh.
  return <RemixEditor key={base.data.iteration.id} {...base.data} />
}

function RemixEditor({
  iteration,
  branch,
}: Awaited<ReturnType<typeof fetchIteration>>) {
  const { user, ready } = useSession()
  const navigate = useNavigate()
  const [recipe, setRecipe] = useState<Recipe>(iteration.recipe)
  const [message, setMessage] = useState('')
  const [title, setTitle] = useState(`${branch.title} (remix)`)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Saving onto your own branch adds an iteration; anything else starts a
  // new branch forked from the recipe you opened.
  const ownBranch = user !== null && branch.ownerId === user.id
  const valid = recipeSchema.safeParse(recipe)
  const unchanged = JSON.stringify(recipe) === JSON.stringify(iteration.recipe)

  async function save() {
    if (!valid.success) return
    setSaving(true)
    setError(null)
    try {
      const branchId = ownBranch
        ? (await addIteration(branch.id, { recipe: valid.data, message }),
          branch.id)
        : await createBranch({
            fromIterationId: iteration.id,
            title,
            recipe: valid.data,
            message,
          })
      await navigate(`/branches/${branchId}`)
    } catch {
      setError('Saving failed. Please try again.')
      setSaving(false)
    }
  }

  return (
    <section aria-label="Remix recipe" className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h2 className="text-2xl font-semibold tracking-tight">
          {ownBranch ? 'New iteration' : 'Remix'}: {branch.title}
        </h2>
        <p className="text-muted-foreground text-sm">
          Starting from {iteration.authorName}’s recipe on{' '}
          <Link to={`/branches/${branch.id}`} className="underline">
            {branch.title}
          </Link>
          .
        </p>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <RecipeEditor recipe={recipe} onChange={setRecipe} />

        {/* Stays in view on wide screens so changes and Save are always at hand. */}
        <aside
          aria-label="Save"
          className="bg-card flex flex-col gap-4 rounded-xl border p-4 lg:sticky lg:top-4"
        >
          <div className="flex flex-col gap-2">
            <h3 className="text-lg font-semibold tracking-tight">
              Your changes
            </h3>
            <DiffView before={iteration.recipe} after={recipe} />
          </div>
          {!ownBranch && (
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted-foreground">
                Name for your version
              </span>
              <Input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
          )}
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">
              Notes on this iteration (optional)
            </span>
            <Textarea
              value={message}
              placeholder="What did you change, and why?"
              onChange={(event) => setMessage(event.target.value)}
            />
          </label>
          {!valid.success && (
            <p role="alert" className="text-destructive text-sm">
              Some values are missing or out of range.
            </p>
          )}
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          {ready && !user ? (
            <Button asChild>
              <a href={signInUrl()}>Sign in to save</a>
            </Button>
          ) : (
            <Button
              disabled={
                saving ||
                !valid.success ||
                unchanged ||
                (!ownBranch && !title.trim())
              }
              onClick={save}
            >
              {saving ? 'Saving…' : 'Save iteration'}
            </Button>
          )}
        </aside>
      </div>
    </section>
  )
}
