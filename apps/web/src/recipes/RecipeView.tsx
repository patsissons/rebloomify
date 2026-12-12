import {
  CUP_TYPE_LABELS,
  isTea,
  MACHINE_LABELS,
  totalPourVolumeMl,
  type Recipe,
} from '@rebloomify/core'
import { formatTemperature, PATTERN_LABELS, pourName } from '@rebloomify/core'

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border px-3 py-2">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  )
}

/** A read-only recipe: headline settings and the pour schedule. */
export function RecipeView({ recipe }: { recipe: Recipe }) {
  const tea = isTea(recipe)
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Machine" value={MACHINE_LABELS[recipe.machine]} />
        <Stat label="Brewer" value={CUP_TYPE_LABELS[recipe.cupType]} />
        <Stat label={tea ? 'Tea' : 'Dose'} value={`${recipe.doseG} g`} />
        <Stat label="Ratio" value={`1:${recipe.ratio}`} />
        <Stat
          label="Grind"
          value={
            recipe.grindSize === null
              ? 'Off (pre-ground)'
              : `${recipe.grindSize}`
          }
        />
        <Stat
          label="Grinder speed"
          value={recipe.rpm ? `${recipe.rpm} RPM` : '—'}
        />
        <Stat label="Water" value={`${totalPourVolumeMl(recipe)} ml`} />
        <Stat
          label="Bypass"
          value={
            recipe.bypass
              ? `${recipe.bypass.volumeMl} ml at ${formatTemperature(recipe.bypass.temperatureC)}`
              : 'None'
          }
        />
      </dl>
      <div className="overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead className="text-muted-foreground text-left text-xs">
            <tr>
              <th className="py-1 pr-3 font-normal">
                {tea ? 'Steep' : 'Pour'}
              </th>
              <th className="py-1 pr-3 font-normal">Volume</th>
              <th className="py-1 pr-3 font-normal">Temp</th>
              <th className="py-1 pr-3 font-normal">Flow</th>
              <th className="py-1 pr-3 font-normal">Pattern</th>
              <th className="py-1 pr-3 font-normal">
                {tea ? 'Steep time' : 'Pause'}
              </th>
              <th className="py-1 font-normal">Agitate</th>
            </tr>
          </thead>
          <tbody>
            {recipe.pours.map((pour, index) => (
              // Pours have no identity beyond their position.
              // eslint-disable-next-line react/no-array-index-key
              <tr key={index} className="border-t">
                <td className="py-1.5 pr-3">{pourName(index, tea)}</td>
                <td className="py-1.5 pr-3">{pour.volumeMl} ml</td>
                <td className="py-1.5 pr-3">
                  {formatTemperature(pour.temperatureC)}
                </td>
                <td className="py-1.5 pr-3">{pour.flowRateMlPerS} ml/s</td>
                <td className="py-1.5 pr-3">{PATTERN_LABELS[pour.pattern]}</td>
                <td className="py-1.5 pr-3">{pour.pauseS} s</td>
                <td className="py-1.5">
                  {[
                    pour.agitateBefore && 'before',
                    pour.agitateAfter && 'after',
                  ]
                    .filter(Boolean)
                    .join(' + ') || '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
