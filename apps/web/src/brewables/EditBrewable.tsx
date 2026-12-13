import type { PhotoCrop } from '@rebloomify/core'
import { useState } from 'react'
import { Pencil } from 'lucide-react'
import {
  ROAST_LABELS,
  type Brewable,
  type EditBrewable as Details,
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
import { PageUrlField } from '@/recipes/DraftRecipe'
import { PagePhotoOffer } from '@/recipes/PagePhotoOffer'
import { BagPhoto } from '@/recipes/ScanBag'
import {
  ApiError,
  editBrewable,
  mergeBrewable,
  removeBrewablePhoto,
  setBrewablePhotoCrop,
  uploadBrewablePhoto,
} from '@/lib/api'

type TextField = Exclude<keyof Details, 'roast' | 'pageUrl'>

const FIELDS: { key: TextField; label: string; tea?: string }[] = [
  { key: 'name', label: 'Coffee', tea: 'Tea' },
  { key: 'roaster', label: 'Roaster', tea: 'Producer' },
  {
    key: 'roasterRegion',
    label: 'Roaster location',
    tea: 'Producer location',
  },
  { key: 'origin', label: 'Growing region' },
  { key: 'process', label: 'Process' },
  { key: 'varietal', label: 'Variety' },
]

/**
 * Correct a shared coffee's details. These belong to everyone, so anyone
 * signed in can fix them; the change is recorded on the coffee's page.
 */
export function EditBrewable({
  brewable,
  onChanged,
  onMerged,
  buttonLabel = 'Edit details',
}: {
  brewable: Brewable
  onChanged: () => void
  /** Called with the coffee this one was merged into. */
  onMerged: (intoId: string) => void
  /** The button's wording, where "details" alone would be unclear. */
  buttonLabel?: string
}) {
  const tea = brewable.kind === 'tea'
  const [open, setOpen] = useState(false)
  const [details, setDetails] = useState<Details>(brewable)
  // The coffee's photo: a saved URL, a newly chosen one (a data URL), or none.
  const [photo, setPhotoOnly] = useState<string | null>(brewable.photoUrl)
  // The part of the photo to show. A different photo starts uncropped.
  const [crop, setCrop] = useState<PhotoCrop | null>(brewable.photoCrop)
  const setPhoto = (next: string | null) => {
    setPhotoOnly(next)
    setCrop(null)
  }
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<
    | { kind: 'failed' }
    | { kind: 'forbidden' }
    | { kind: 'duplicate'; brewableId: string }
    | null
  >(null)

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setDetails({
            name: brewable.name,
            roaster: brewable.roaster,
            roasterRegion: brewable.roasterRegion,
            origin: brewable.origin,
            process: brewable.process,
            varietal: brewable.varietal,
            roast: brewable.roast,
            pageUrl: brewable.pageUrl,
          })
          setPhotoOnly(brewable.photoUrl)
          setCrop(brewable.photoCrop)
          setProblem(null)
        }
        setOpen(next)
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Pencil aria-hidden="true" /> {buttonLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit this {tea ? 'tea' : 'coffee'}</DialogTitle>
          <DialogDescription>
            These details and the photo are shared by every recipe for it.
            Changes to the details are recorded.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={async (event) => {
            event.preventDefault()
            setBusy(true)
            setProblem(null)
            const result = await editBrewable(brewable.id, details).catch(
              () => ({ ok: false, reason: 'failed' }) as const,
            )
            if (result.ok && photo !== brewable.photoUrl) {
              // The details are saved either way; a photo that fails to
              // upload can be tried again.
              await (
                photo
                  ? uploadBrewablePhoto(brewable.id, photo)
                  : removeBrewablePhoto(brewable.id)
              ).catch(() => {})
            }
            // A new photo arrives uncropped, so its crop is set after it;
            // a kept photo only needs telling when its crop changed.
            const cropChanged =
              photo !== brewable.photoUrl
                ? crop !== null
                : crop !== brewable.photoCrop
            if (result.ok && photo && cropChanged) {
              await setBrewablePhotoCrop(brewable.id, crop).catch(() => {})
            }
            setBusy(false)
            if (result.ok) {
              setOpen(false)
              onChanged()
            } else if (result.reason === 'duplicate') {
              setProblem({ kind: 'duplicate', brewableId: result.brewableId })
            } else {
              setProblem({ kind: 'failed' })
            }
          }}
        >
          {FIELDS.map(({ key, label, tea: teaLabel }) => (
            <label key={key} className="flex flex-col gap-1 text-sm">
              <span className="text-muted-foreground">
                {tea ? (teaLabel ?? label) : label}
              </span>
              <Input
                value={details[key] ?? ''}
                maxLength={120}
                required={key === 'name'}
                onChange={(event) =>
                  setDetails({ ...details, [key]: event.target.value })
                }
              />
            </label>
          ))}
          <BagPhoto
            photo={photo}
            onPhoto={setPhoto}
            crop={crop}
            onCrop={setCrop}
          />
          <PagePhotoOffer
            url={details.pageUrl ?? ''}
            hasPhoto={photo !== null}
            onUse={setPhoto}
          />
          <PageUrlField
            id="brewable-page-url"
            value={details.pageUrl ?? ''}
            onChange={(pageUrl) => setDetails({ ...details, pageUrl })}
            tea={tea}
          />
          {!tea && (
            <div className="flex flex-col gap-1 text-sm">
              <label htmlFor="brewable-roast" className="text-muted-foreground">
                Roast
              </label>
              <select
                id="brewable-roast"
                className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                value={details.roast ?? ''}
                onChange={(event) =>
                  setDetails({
                    ...details,
                    roast: event.target.value
                      ? Number(event.target.value)
                      : null,
                  })
                }
              >
                <option value="">Not known</option>
                {Object.entries(ROAST_LABELS).map(([level, name]) => (
                  <option key={level} value={level}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {problem?.kind === 'failed' && (
            <p role="alert" className="text-destructive text-sm">
              That could not be saved. Please try again.
            </p>
          )}
          {problem?.kind === 'forbidden' && (
            <p role="alert" className="text-destructive text-sm">
              Only the person who added one of the two can merge them.
            </p>
          )}
          {problem?.kind === 'duplicate' && (
            <div role="alert" className="flex flex-col gap-2 text-sm">
              <p>
                <a
                  href={`/reblooms/${problem.brewableId}`}
                  target="_blank"
                  rel="noopener"
                  className="underline"
                >
                  Another {tea ? 'tea' : 'coffee'}
                </a>{' '}
                already has this name and {tea ? 'producer' : 'roaster'}. If
                they are the same, merge this one into it: its recipes move
                there.
              </p>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  try {
                    await mergeBrewable(brewable.id, problem.brewableId)
                    setOpen(false)
                    onMerged(problem.brewableId)
                  } catch (error) {
                    setProblem({
                      kind:
                        error instanceof ApiError && error.status === 403
                          ? 'forbidden'
                          : 'failed',
                    })
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                Merge into it
              </Button>
            </div>
          )}
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save details'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
