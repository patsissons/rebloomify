import { Plus, Trash2 } from 'lucide-react'
import { STUDIO_LIMITS, type Pour, type Recipe } from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PATTERN_LABELS, pourName } from './describe'

function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  unit,
  disabled,
}: {
  label: string
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  step?: number
  unit?: string
  disabled?: boolean
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-muted-foreground">
        {label}
        {unit ? ` (${unit})` : ''}
      </span>
      <Input
        type="number"
        inputMode="decimal"
        value={Number.isFinite(value) ? value : ''}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </label>
  )
}

const selectClass =
  'border-input bg-background h-9 w-full rounded-md border px-2 text-sm'

/** Form for editing a recipe. Fully controlled: reports every change. */
export function RecipeEditor({
  recipe,
  onChange,
}: {
  recipe: Recipe
  onChange: (recipe: Recipe) => void
}) {
  const set = (changes: Partial<Recipe>) => onChange({ ...recipe, ...changes })
  const setPour = (index: number, changes: Partial<Pour>) =>
    set({
      pours: recipe.pours.map((pour, i) =>
        i === index ? { ...pour, ...changes } : pour,
      ),
    })
  const limits = STUDIO_LIMITS
  const last = recipe.pours.at(-1)

  return (
    <div className="flex flex-col gap-5">
      <fieldset className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <legend className="sr-only">Brew settings</legend>
        <NumberField
          label="Dose"
          unit="g"
          value={recipe.doseG}
          min={limits.doseG.min}
          max={limits.doseG.max}
          step={0.5}
          onChange={(doseG) => set({ doseG })}
        />
        <NumberField
          label="Ratio"
          unit="1:N"
          value={recipe.ratio}
          min={limits.ratio.min}
          max={limits.ratio.max}
          step={0.5}
          onChange={(ratio) => set({ ratio })}
        />
        <NumberField
          label="Grind"
          value={recipe.grindSize ?? Number.NaN}
          min={limits.grindSize.min}
          max={limits.grindSize.max}
          disabled={recipe.grindSize === null}
          onChange={(grindSize) => set({ grindSize })}
        />
        <NumberField
          label="Grinder speed"
          unit="RPM"
          value={recipe.rpm ?? Number.NaN}
          min={limits.rpm.min}
          max={limits.rpm.max}
          step={limits.rpm.step}
          disabled={recipe.grindSize === null}
          onChange={(rpm) => set({ rpm })}
        />
        <label className="col-span-2 flex items-center gap-2 text-sm sm:col-span-4">
          <input
            type="checkbox"
            checked={recipe.grindSize === null}
            onChange={(event) =>
              set(
                event.target.checked
                  ? { grindSize: null }
                  : { grindSize: 55, rpm: recipe.rpm ?? 100 },
              )
            }
          />
          Grinder off (pre-ground coffee)
        </label>
      </fieldset>

      <div className="flex flex-col gap-3">
        <h3 className="font-medium">Pours</h3>
        {recipe.pours.map((pour, index) => (
          <fieldset
            // Pours have no identity beyond their position.
            // eslint-disable-next-line react/no-array-index-key
            key={index}
            className="grid grid-cols-2 gap-3 rounded-lg border p-3 sm:grid-cols-5"
          >
            <legend className="px-1 text-sm font-medium">
              {pourName(index)}
            </legend>
            <NumberField
              label="Volume"
              unit="ml"
              value={pour.volumeMl}
              min={1}
              onChange={(volumeMl) => setPour(index, { volumeMl })}
            />
            <NumberField
              label="Temperature"
              unit="°C"
              value={pour.temperatureC}
              min={limits.temperatureC.min}
              max={limits.temperatureC.max}
              onChange={(temperatureC) => setPour(index, { temperatureC })}
            />
            <NumberField
              label="Flow"
              unit="ml/s"
              value={pour.flowRateMlPerS}
              min={limits.flowRateMlPerS.min}
              max={limits.flowRateMlPerS.max}
              step={0.1}
              onChange={(flowRateMlPerS) => setPour(index, { flowRateMlPerS })}
            />
            <NumberField
              label="Pause"
              unit="s"
              value={pour.pauseS}
              min={0}
              onChange={(pauseS) => setPour(index, { pauseS })}
            />
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted-foreground">Pattern</span>
              <select
                className={selectClass}
                value={pour.pattern}
                onChange={(event) =>
                  setPour(index, {
                    pattern: event.target.value as Pour['pattern'],
                  })
                }
              >
                {Object.entries(PATTERN_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <div className="col-span-2 flex flex-wrap items-center gap-4 text-sm sm:col-span-5">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={pour.agitateBefore}
                  onChange={(event) =>
                    setPour(index, { agitateBefore: event.target.checked })
                  }
                />
                Agitate before
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={pour.agitateAfter}
                  onChange={(event) =>
                    setPour(index, { agitateAfter: event.target.checked })
                  }
                />
                Agitate after
              </label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="ml-auto"
                disabled={recipe.pours.length <= 1}
                aria-label={`Remove ${pourName(index)}`}
                onClick={() =>
                  set({ pours: recipe.pours.filter((_, i) => i !== index) })
                }
              >
                <Trash2 aria-hidden="true" /> Remove
              </Button>
            </div>
          </fieldset>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          disabled={recipe.pours.length >= limits.pours.max}
          onClick={() =>
            set({
              pours: [
                ...recipe.pours,
                // A new pour starts as a copy of the last one.
                last ? { ...last, name: undefined } : defaultPour,
              ],
            })
          }
        >
          <Plus aria-hidden="true" /> Add pour
        </Button>
      </div>
    </div>
  )
}

const defaultPour: Pour = {
  volumeMl: 50,
  temperatureC: 92,
  flowRateMlPerS: 3,
  pattern: 'circular',
  pauseS: 10,
  agitateBefore: false,
  agitateAfter: false,
}
