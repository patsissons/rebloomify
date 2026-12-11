import type { CoffeeDetails } from '@rebloomify/core'
import { Input } from '@/components/ui/input'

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
