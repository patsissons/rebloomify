import { useState } from 'react'
import { Merge } from 'lucide-react'
import { brewableLabel, type Brewable } from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { mergeBrewable } from '@/lib/api'
import { BrewableSearch, BrewableSummary } from './BrewableSearch'

/**
 * Merge this coffee into another when both are the same coffee under two
 * names. The other one is found by searching, then confirmed.
 */
export function MergeBrewable({
  brewable,
  viewerId,
  onMerged,
}: {
  brewable: Brewable
  /** The signed-in person: they can only merge a coffee they added. */
  viewerId: string
  /** Called with the coffee this one was merged into. */
  onMerged: (intoId: string) => void
}) {
  const what = brewable.kind === 'tea' ? 'tea' : 'coffee'
  const mine = brewable.createdBy === viewerId
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState<Brewable | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setTarget(null)
          setFailed(false)
        }
        setOpen(next)
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Merge aria-hidden="true" /> Merge into another
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Merge into another {what}</DialogTitle>
          <DialogDescription>
            For when the same {what} is listed twice. Its recipes move to the
            one you pick, and this page will lead there.
            {!mine &&
              ` You did not add this ${what}, so you can only merge it into one you added.`}
          </DialogDescription>
        </DialogHeader>
        {target ? (
          <div className="flex flex-col gap-3 text-sm">
            <p data-testid="merge-confirm">
              Merge <strong>{brewableLabel(brewable)}</strong> into{' '}
              <strong>{brewableLabel(target)}</strong>?{' '}
              {brewable.recipes === 1
                ? 'Its 1 recipe moves'
                : `Its ${brewable.recipes} recipes move`}{' '}
              there.
            </p>
            {failed && (
              <p role="alert" className="text-destructive">
                That did not work. Please try again.
              </p>
            )}
            <div className="flex gap-2">
              <Button
                disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  setFailed(false)
                  try {
                    await mergeBrewable(brewable.id, target.id)
                    setOpen(false)
                    onMerged(target.id)
                  } catch {
                    setFailed(true)
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                {busy ? 'Merging…' : 'Merge'}
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => setTarget(null)}
              >
                Pick another
              </Button>
            </div>
          </div>
        ) : (
          <BrewableSearch
            label={`Find the ${what} to merge into`}
            renderResult={(found) =>
              // Not itself, a tea is never merged with a coffee, and one
              // of the two must have been added by the person merging.
              found.id === brewable.id ||
              found.kind !== brewable.kind ||
              (!mine && found.createdBy !== viewerId) ? null : (
                <button
                  type="button"
                  className="hover:bg-accent w-full rounded-lg border p-3 text-left"
                  onClick={() => setTarget(found)}
                >
                  <BrewableSummary brewable={found} />
                </button>
              )
            }
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
