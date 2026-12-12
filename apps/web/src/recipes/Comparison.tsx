import { useState } from 'react'
import type { Recipe } from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { DiffView } from './DiffView'
import { SideBySideView } from './SideBySideView'

type View = 'changes' | 'side-by-side'

/**
 * Two recipes compared, with a choice of view: a short list of what
 * changed going from `before` to `after`, or both recipes in full next to
 * each other.
 */
export function Comparison({
  before,
  after,
  beforeLabel,
  afterLabel,
  defaultView = 'changes',
}: {
  before: Recipe
  after: Recipe
  beforeLabel: string
  afterLabel: string
  defaultView?: View
}) {
  const [view, setView] = useState<View>(defaultView)
  return (
    <div className="flex flex-col gap-2">
      <div role="group" aria-label="How to compare" className="flex gap-1">
        {(
          [
            ['changes', 'Changes only'],
            ['side-by-side', 'Side by side'],
          ] as const
        ).map(([value, name]) => (
          <Button
            key={value}
            type="button"
            size="sm"
            variant={view === value ? 'secondary' : 'ghost'}
            aria-pressed={view === value}
            onClick={() => setView(value)}
          >
            {name}
          </Button>
        ))}
      </div>
      {view === 'changes' ? (
        <DiffView before={before} after={after} />
      ) : (
        <SideBySideView
          left={before}
          right={after}
          leftLabel={beforeLabel}
          rightLabel={afterLabel}
        />
      )}
    </div>
  )
}
