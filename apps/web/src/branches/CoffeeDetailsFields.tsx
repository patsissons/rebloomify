import type { CoffeeDetails } from '@rebloomify/core'
import { Input } from '@/components/ui/input'
import { ScanBag } from './ScanBag'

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

/** The coffee details a recipe's owner can fill in. All optional. */
export function CoffeeDetailsFields({
  value,
  onChange,
}: {
  value: CoffeeDetails
  onChange: (value: CoffeeDetails) => void
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">About the coffee</legend>
      <ScanBag
        onScan={(scan) => {
          // Only what the label showed is filled in; the rest is kept.
          const found = Object.fromEntries(
            Object.entries(scan).filter(([, text]) => text !== null),
          )
          onChange({ ...value, ...found })
        }}
      />
      {FIELDS.map(({ key, label, placeholder }) => (
        <label key={key} className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground">{label}</span>
          <Input
            value={value[key] ?? ''}
            placeholder={placeholder}
            maxLength={120}
            onChange={(event) =>
              onChange({ ...value, [key]: event.target.value })
            }
          />
        </label>
      ))}
    </fieldset>
  )
}
