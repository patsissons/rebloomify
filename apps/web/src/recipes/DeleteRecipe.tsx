import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { useNavigate } from 'react-router'
import {
  brewableLabel,
  iterationLabel,
  MUTATION_BLOCK_MESSAGES,
  type RecipeDetail,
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
import { deleteIteration, type MutationRefusal } from '@/lib/api'

/** What a refused deletion says. */
export const refusalMessage = (reason: MutationRefusal) =>
  reason === 'failed'
    ? 'That did not work. Please try again.'
    : MUTATION_BLOCK_MESSAGES[reason]

/**
 * Delete your own recipe, after confirming. Possible while nobody else
 * has brewed it or based a recipe on it. Recipes of your own that are
 * based on it go too, and deleting a coffee's first recipe deletes the
 * coffee.
 */
export function DeleteRecipe({ detail }: { detail: RecipeDetail }) {
  const { iteration, brewable, children } = detail
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<MutationRefusal | null>(null)
  const root = iteration.baseId === null
  const what = brewable.kind === 'tea' ? 'tea' : 'coffee'

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setRefusal(null)
        setOpen(next)
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Trash2 aria-hidden="true" /> Delete
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete this recipe?</DialogTitle>
          <DialogDescription>
            “{iterationLabel(iteration)}” for {brewableLabel(brewable)} will be
            removed for good, with your brews of it.
            {children.length > 0 &&
              ' Your recipes based on it, and their brews, go with it.'}
            {root &&
              ` It is the first recipe for this ${what}, so the ${what} itself, its photo and every recipe for it are deleted too.`}
          </DialogDescription>
        </DialogHeader>
        {refusal && (
          <p role="alert" className="text-destructive text-sm">
            It cannot be deleted. {refusalMessage(refusal)}
          </p>
        )}
        <div className="flex gap-2">
          <Button
            variant="destructive"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setRefusal(null)
              const result = await deleteIteration(iteration.id)
              setBusy(false)
              if (!result.ok) {
                setRefusal(result.reason)
                return
              }
              setOpen(false)
              // Back to its coffee if that is still there, or your recipes.
              await navigate(
                result.brewableId ? `/reblooms/${result.brewableId}` : '/me',
              )
            }}
          >
            {busy ? 'Deleting…' : 'Delete recipe'}
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => setOpen(false)}
          >
            Keep it
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
