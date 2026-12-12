import { useState } from 'react'
import type { AttachCoffee as AttachTarget } from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { attachCoffee } from '@/lib/api'
import { CoffeeSearch, CoffeeSummary } from './CoffeeSearch'

/**
 * Attach a recipe that has no coffee to one: pick an existing coffee, or
 * add what was typed as a new one.
 */
export function AttachCoffee({
  branchId,
  onChanged,
}: {
  branchId: string
  onChanged: () => void
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function attach(target: AttachTarget) {
    setBusy(true)
    setFailed(false)
    try {
      await attachCoffee(branchId, target)
      setOpen(false)
      onChanged()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="self-start">
          Attach to a coffee
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Which coffee is this recipe for?</DialogTitle>
          <DialogDescription>
            Attaching it keeps it with the other recipes for the same coffee.
          </DialogDescription>
        </DialogHeader>
        <CoffeeSearch
          label="Find the coffee"
          renderResult={(coffee) => (
            <button
              type="button"
              disabled={busy}
              className="hover:bg-accent w-full rounded-lg border p-3 text-left"
              onClick={() => attach({ coffeeId: coffee.id })}
            >
              <CoffeeSummary coffee={coffee} />
            </button>
          )}
        >
          {(text) =>
            text.length >= 2 && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => attach({ name: text, roaster: null })}
              >
                Add “{text}” as a new coffee
              </Button>
            )
          }
        </CoffeeSearch>
        {failed && (
          <p role="alert" className="text-destructive text-sm">
            That did not work. Please try again.
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}
