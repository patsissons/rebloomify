import { Star } from 'lucide-react'

const SCORES = [1, 2, 3, 4, 5] as const

/** A rating out of five, shown as stars. Rounds to the nearest whole star. */
export function Stars({ rating }: { rating: number }) {
  const filled = Math.round(rating)
  return (
    <span
      role="img"
      aria-label={`${filled} out of 5`}
      className="inline-flex items-center gap-0.5 align-middle"
    >
      {SCORES.map((score) => (
        <Star
          key={score}
          aria-hidden="true"
          className={
            'size-3.5 ' +
            (score <= filled
              ? 'fill-amber-500 text-amber-500'
              : 'text-muted-foreground')
          }
        />
      ))}
    </span>
  )
}

/** Choose a rating from one to five; choosing the same one again clears it. */
export function StarInput({
  value,
  onChange,
}: {
  value: number | null
  onChange: (value: number | null) => void
}) {
  return (
    <div role="radiogroup" aria-label="Rating" className="flex gap-1">
      {SCORES.map((score) => (
        <button
          key={score}
          type="button"
          role="radio"
          aria-checked={value === score}
          aria-label={`${score} out of 5`}
          className="hover:bg-accent rounded-md p-1.5"
          onClick={() => onChange(value === score ? null : score)}
        >
          <Star
            aria-hidden="true"
            className={
              'size-6 ' +
              (value !== null && score <= value
                ? 'fill-amber-500 text-amber-500'
                : 'text-muted-foreground')
            }
          />
        </button>
      ))}
    </div>
  )
}
