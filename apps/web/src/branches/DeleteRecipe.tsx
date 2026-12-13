import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { deleteBranch, type DeleteBranchOutcome } from '@/lib/api'

type Refusal = Exclude<DeleteBranchOutcome, { ok: true }>['reason']

const REFUSALS: Record<Refusal, string> = {
  'has-iterations':
    'This recipe has been changed since it was made, so it has a history to keep.',
  'has-brews': 'Brews have been logged of this recipe. Remove them first.',
  'has-remixes': 'Someone has made a recipe from this one.',
  'has-favourites': 'Someone else keeps this recipe as a favourite.',
  failed: 'That did not work. Please try again.',
}

/**
 * Delete your own recipe, after confirming. Possible while nothing else
 * depends on it; otherwise the reason is given. A coffee whose only recipe
 * this was is removed with it.
 */
export function DeleteRecipe({
  branchId,
  title,
}: {
  branchId: string
  title: string
}) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<Refusal | null>(null)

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
          <Trash2 aria-hidden="true" /> Delete recipe
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete this recipe?</DialogTitle>
          <DialogDescription>
            “{title}” and its photo will be removed for good. If it is the only
            recipe for its coffee, the coffee’s page goes too. A recipe can be
            deleted while it is as it was first saved, with no brews, remixes or
            other people’s favourites.
          </DialogDescription>
        </DialogHeader>
        {refusal && (
          <p role="alert" className="text-destructive text-sm">
            It cannot be deleted: {REFUSALS[refusal]}
          </p>
        )}
        <div className="flex gap-2">
          <Button
            variant="destructive"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setRefusal(null)
              const result = await deleteBranch(branchId)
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
