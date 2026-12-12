import { diffRecipes, isTea, type Recipe } from '@rebloomify/core'
import { describeDiff } from '@rebloomify/core'

/** What changed between two recipes, as a readable list. */
export function DiffView({ before, after }: { before: Recipe; after: Recipe }) {
  const lines = describeDiff(diffRecipes(before, after), isTea(after))
  if (lines.length === 0) {
    return <p className="text-muted-foreground text-sm">No differences.</p>
  }
  return (
    <ul aria-label="Changes" className="flex flex-col gap-1 text-sm">
      {lines.map((line) => (
        <li
          key={`${line.kind}:${line.label}`}
          className="flex flex-wrap items-baseline gap-x-2 rounded-md border px-2.5 py-1.5"
        >
          <span className="font-medium">{line.label}</span>
          {line.kind === 'changed' && (
            <span className="tabular-nums">
              <span className="text-destructive line-through">
                {line.before}
              </span>
              {' → '}
              <span className="text-emerald-700 dark:text-emerald-400">
                {line.after}
              </span>
            </span>
          )}
          {line.kind === 'added' && (
            <span className="text-emerald-700 dark:text-emerald-400">
              added: {line.after}
            </span>
          )}
          {line.kind === 'removed' && (
            <span className="text-destructive">removed: {line.before}</span>
          )}
        </li>
      ))}
    </ul>
  )
}
