import { useState, type ReactNode } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import type { LogBrew } from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { fetchPhotoUploads } from '@/lib/api'
import { photoToDataUrl } from '@/lib/image'
import { useLoad } from '@/lib/useLoad'
import { signInUrl, useSession } from '@/session/SessionContext'
import { StarInput } from './Stars'

/**
 * Log a brew of a recipe: an optional rating, tasting notes and a photo of
 * the cup. `onLog` saves it and resolves to a message when it could not be
 * saved. The photo is scaled down in the browser before it goes anywhere.
 */
export function BrewDialog({
  recipeName,
  trigger,
  onLog,
}: {
  recipeName: string
  /** The button that opens the dialog. */
  trigger: ReactNode
  onLog: (brew: LogBrew, photo: string | null) => Promise<string | null>
}) {
  const { user } = useSession()
  const [open, setOpen] = useState(false)
  const [rating, setRating] = useState<number | null>(null)
  const [notes, setNotes] = useState('')
  const [photo, setPhoto] = useState<string | null>(null)
  const uploads = useLoad('photo-uploads', fetchPhotoUploads)
  const canAddPhoto = uploads.status === 'ready' && uploads.data
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Logging needs an account: sign in, then come back here.
        if (next && !user) {
          window.location.assign(signInUrl())
          return
        }
        setOpen(next)
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Log a brew</DialogTitle>
          <DialogDescription>
            Record that you brewed {recipeName}, and how it went.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={async (event) => {
            event.preventDefault()
            setBusy(true)
            setProblem(null)
            const failure = await onLog({ rating, notes }, photo).catch(
              () => 'The brew could not be saved. Please try again.',
            )
            setBusy(false)
            if (failure) {
              setProblem(failure)
              return
            }
            setOpen(false)
            setRating(null)
            setNotes('')
            setPhoto(null)
          }}
        >
          <div className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">
              How was it? (optional)
            </span>
            <StarInput value={rating} onChange={setRating} />
          </div>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">
              Tasting notes (optional)
            </span>
            <Textarea
              value={notes}
              maxLength={1000}
              placeholder="What did you taste? What would you change?"
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
          {canAddPhoto &&
            (photo ? (
              <div className="flex items-start gap-2">
                <img
                  src={photo}
                  alt="Your photo of this brew"
                  className="max-h-40 rounded-md object-contain"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setPhoto(null)}
                >
                  <Trash2 aria-hidden="true" /> Remove photo
                </Button>
              </div>
            ) : (
              <label className="hover:bg-accent flex cursor-pointer items-center gap-2 self-start rounded-md border border-dashed px-3 py-2 text-sm">
                <ImagePlus aria-hidden="true" className="size-4" />
                Add a photo (optional)
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (!file) return
                    photoToDataUrl(file)
                      .then(setPhoto)
                      .catch(() =>
                        setProblem('That could not be opened as a photo.'),
                      )
                  }}
                />
              </label>
            ))}
          {problem && (
            <p role="alert" className="text-destructive text-sm">
              {problem}
            </p>
          )}
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Log brew'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
