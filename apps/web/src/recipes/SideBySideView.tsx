import { Fragment } from 'react'
import { isTea, type Recipe } from '@rebloomify/core'
import { compareRecipes, type CompareRow } from '@rebloomify/core'

function Cell({ value, changed }: { value: string | null; changed: boolean }) {
  return (
    <td
      className={
        'px-2.5 py-1.5 tabular-nums ' +
        (value === null ? 'text-muted-foreground ' : '') +
        (changed ? 'font-medium' : '')
      }
    >
      {value ?? '—'}
    </td>
  )
}

/**
 * Two recipes next to each other, setting by setting. Rows that differ are
 * highlighted (and say so to screen readers); the rest are there so each
 * recipe can still be read in full.
 */
export function SideBySideView({
  left,
  right,
  leftLabel,
  rightLabel,
}: {
  left: Recipe
  right: Recipe
  leftLabel: string
  rightLabel: string
}) {
  const rows = compareRecipes(left, right, isTea(right))
  // Recipe-wide settings first, then one block of rows for each pour.
  const groups: { name: string | null; rows: CompareRow[] }[] = []
  for (const row of rows) {
    const last = groups.at(-1)
    if (last && last.name === row.group) last.rows.push(row)
    else groups.push({ name: row.group, rows: [row] })
  }
  const differing = rows.filter((row) => row.changed).length
  return (
    <div className="flex flex-col gap-2">
      <p data-testid="difference-count" className="text-sm">
        {differing === 0
          ? 'No differences.'
          : `${differing} ${differing === 1 ? 'setting differs' : 'settings differ'}, highlighted below.`}
      </p>
      <div className="overflow-x-auto rounded-lg border">
        <table aria-label="Side by side" className="w-full text-sm">
          <thead className="text-left">
            <tr className="border-b">
              <th
                scope="col"
                className="text-muted-foreground px-2.5 py-2 font-normal"
              >
                Setting
              </th>
              <th
                scope="col"
                className="px-2.5 py-2 font-medium [overflow-wrap:anywhere]"
              >
                {leftLabel}
              </th>
              <th
                scope="col"
                className="px-2.5 py-2 font-medium [overflow-wrap:anywhere]"
              >
                {rightLabel}
              </th>
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              <Fragment key={group.name ?? 'recipe'}>
                {group.name && (
                  <tr className="bg-muted/50 border-t">
                    <th
                      scope="colgroup"
                      colSpan={3}
                      className="px-2.5 py-1.5 text-left font-medium"
                    >
                      {group.name}
                    </th>
                  </tr>
                )}
                {group.rows.map((row) => (
                  <tr
                    key={row.label}
                    data-changed={row.changed}
                    className={
                      'border-t ' +
                      (row.changed ? 'bg-amber-100 dark:bg-amber-950/60' : '')
                    }
                  >
                    <th
                      scope="row"
                      className="text-muted-foreground px-2.5 py-1.5 text-left font-normal"
                    >
                      {row.label}
                      {row.changed && (
                        <span className="sr-only"> (differs)</span>
                      )}
                    </th>
                    <Cell value={row.left} changed={row.changed} />
                    <Cell value={row.right} changed={row.changed} />
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
