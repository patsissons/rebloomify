import {
  brewableKey,
  brewableLabel,
  type CoffeeDetails,
  type Brewable,
} from '@rebloomify/core'
import { Input } from '@/components/ui/input'
import { searchBrewables } from '@/lib/api'
import { useDebounced } from '@/lib/useDebounced'
import { useLoad } from '@/lib/useLoad'
import { BagPhoto } from './ScanBag'

const FIELDS: {
  key: keyof CoffeeDetails
  label: string
  placeholder: string
}[] = [
  { key: 'name', label: 'Coffee', placeholder: 'Name on the bag' },
  { key: 'roaster', label: 'Roaster', placeholder: 'Who roasted it' },
  {
    key: 'roasterRegion',
    label: 'Roaster location',
    placeholder: 'City, Country',
  },
  {
    key: 'origin',
    label: 'Growing region',
    placeholder: 'e.g. Guji, Ethiopia',
  },
  { key: 'process', label: 'Process', placeholder: 'e.g. Washed' },
  { key: 'varietal', label: 'Variety', placeholder: 'e.g. Caturra' },
]

/** What the same fields are called for a tea. */
const TEA_LABELS: Partial<Record<keyof CoffeeDetails, string>> = {
  name: 'Tea',
  roaster: 'Producer',
  roasterRegion: 'Producer location',
}

/**
 * Coffees already on ReBloomify that look like the one being typed.
 * Picking one keeps the recipe with the others for that coffee, even when
 * the name or roaster is spelled differently here.
 */
function SameBrewable({
  name,
  onPick,
}: {
  name: string
  onPick: (coffee: Brewable) => void
}) {
  const settled = useDebounced(name.trim())
  const found = useLoad(`same-coffee:${settled}`, (signal) =>
    settled.length >= 3
      ? searchBrewables(settled, signal)
      : Promise.resolve([]),
  )
  const matches = found.status === 'ready' ? found.data.slice(0, 4) : []
  if (matches.length === 0) return null
  return (
    <div className="flex flex-col gap-1 text-xs">
      <span className="text-muted-foreground">
        Already on ReBloomify? Pick it to keep your recipe with the others:
      </span>
      <ul aria-label="Matching coffees" className="flex flex-wrap gap-1.5">
        {matches.map((coffee) => (
          <li key={coffee.id}>
            <button
              type="button"
              className="hover:bg-accent rounded-md border px-1.5 py-0.5"
              onClick={() => onPick(coffee)}
            >
              {brewableLabel(coffee)} ({coffee.recipes})
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The coffee details a recipe's owner can fill in. All optional. */
export function CoffeeDetailsFields({
  value,
  onChange,
  photo,
  onPhoto,
  brewableId = null,
  onBrewableId,
  tea = false,
}: {
  value: CoffeeDetails
  onChange: (value: CoffeeDetails) => void
  /** The recipe's photo: a newly chosen data URL, a saved URL, or none. */
  photo: string | null
  onPhoto: (photo: string | null) => void
  /**
   * The shared coffee the recipe is kept with, when one has been chosen.
   * Without one, the coffee is matched by its name and roaster on saving.
   */
  brewableId?: string | null
  onBrewableId?: (brewableId: string | null) => void
  /** Word the fields for a tea recipe. */
  tea?: boolean
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">
        {tea ? 'About the tea' : 'About the coffee'}
      </legend>
      <BagPhoto
        photo={photo}
        onPhoto={onPhoto}
        onScan={(scan) => {
          // Only what the label showed is filled in; the rest is kept.
          const found = Object.fromEntries(
            Object.entries(scan).filter(([, text]) => text !== null),
          )
          onChange({ ...value, ...found })
        }}
      />
      {FIELDS.map(({ key, label, placeholder }) => (
        <div key={key} className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">
              {tea ? (TEA_LABELS[key] ?? label) : label}
            </span>
            <Input
              value={value[key] ?? ''}
              placeholder={placeholder}
              maxLength={120}
              onChange={(event) => {
                // A different name means a different coffee, so a coffee
                // chosen earlier no longer applies.
                if (
                  key === 'name' &&
                  brewableId &&
                  brewableKey(event.target.value) !== brewableKey(value.name)
                ) {
                  onBrewableId?.(null)
                }
                onChange({ ...value, [key]: event.target.value })
              }}
            />
          </label>
          {key === 'name' &&
            onBrewableId &&
            (brewableId ? (
              <p data-testid="linked-coffee" className="text-xs">
                Kept with the other recipes for{' '}
                <a
                  href={`/reblooms/${brewableId}`}
                  target="_blank"
                  rel="noopener"
                  className="underline"
                >
                  this coffee
                </a>
                .{' '}
                <button
                  type="button"
                  className="underline"
                  onClick={() => onBrewableId(null)}
                >
                  Choose another
                </button>
              </p>
            ) : (
              <SameBrewable
                name={value.name ?? ''}
                onPick={(coffee) => {
                  // Take the shared spelling, and fill in what is blank.
                  onChange({
                    name: coffee.name,
                    roaster: value.roaster || coffee.roaster,
                    roasterRegion: value.roasterRegion || coffee.roasterRegion,
                    origin: value.origin || coffee.origin,
                    process: value.process || coffee.process,
                    varietal: value.varietal || coffee.varietal,
                  })
                  onBrewableId(coffee.id)
                }}
              />
            ))}
        </div>
      ))}
    </fieldset>
  )
}
