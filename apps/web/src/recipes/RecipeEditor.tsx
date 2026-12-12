import { useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Copy, Minus, Plus, Trash2 } from 'lucide-react'
import {
  BOILING_TEMPERATURE_C,
  CUP_TYPE_LABELS,
  estimateBrewSeconds,
  isWaterBalanced,
  isTea,
  limitsFor,
  MAX_EDITOR_POURS,
  ROOM_TEMPERATURE_C,
  scalePoursTo,
  STUDIO_LIMITS,
  targetWaterMl,
  totalPourVolumeMl,
  type Pour,
  type Recipe,
} from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import {
  formatTemperature,
  PATTERN_LABELS,
  pourName as namePour,
} from '@rebloomify/core'

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))

/** Round to the step, without floating-point crumbs like 3.3000000000000003. */
const snap = (value: number, step: number) =>
  Number((Math.round(value / step) * step).toFixed(4))

/**
 * A number control: minus and plus buttons around a typed value, with a
 * slider underneath for coarse changes. Typing is free; the buttons and the
 * slider stay within the range.
 */
function Dial({
  label,
  unit,
  value,
  onChange,
  min,
  max,
  step = 1,
  disabled,
  hint,
  format = String,
  nudgeBy,
  presets,
}: {
  label: string
  unit?: string
  value: number
  onChange: (value: number) => void
  min: number
  max: number
  step?: number
  disabled?: boolean
  /** Text for the two ends of the slider, e.g. finer / coarser. */
  hint?: [string, string]
  format?: (value: number) => string
  /**
   * How far the minus and plus buttons move, when that should be more than
   * one step. The value moves by this amount without snapping to a grid.
   */
  nudgeBy?: number
  /** Named values, which may lie outside the range (and are then valid). */
  presets?: { label: string; value: number }[]
}) {
  const name = unit ? `${label} (${unit})` : label
  const known = Number.isFinite(value)
  const isPreset = presets?.some((preset) => preset.value === value) ?? false
  const outOfRange = known && !isPreset && (value < min || value > max)
  const nudge = (direction: 1 | -1) => {
    const from = known ? clamp(value, min, max) : min
    const next = nudgeBy
      ? snap(from + direction * nudgeBy, step)
      : snap(from + direction * step, step)
    onChange(clamp(next, min, max))
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-muted-foreground text-xs">
          {format(min)}–{format(max)}
          {unit ? ` ${unit}` : ''}
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-9 shrink-0"
          disabled={disabled || (known && value <= min)}
          aria-label={`Decrease ${label.toLowerCase()}`}
          onClick={() => nudge(-1)}
        >
          <Minus aria-hidden="true" />
        </Button>
        <input
          type="number"
          inputMode="decimal"
          aria-label={name}
          aria-invalid={outOfRange || undefined}
          className={
            'border-input bg-background h-9 w-full min-w-0 rounded-md border px-2 text-center text-base font-semibold tabular-nums disabled:opacity-50 ' +
            (outOfRange ? 'border-destructive text-destructive' : '')
          }
          value={known ? value : ''}
          // A named setting outside the range is valid, so the browser's own
          // range check must not flag it.
          min={isPreset ? undefined : min}
          max={isPreset ? undefined : max}
          step={step}
          disabled={disabled}
          onChange={(event) => onChange(event.target.valueAsNumber)}
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-9 shrink-0"
          disabled={disabled || (known && value >= max)}
          aria-label={`Increase ${label.toLowerCase()}`}
          onClick={() => nudge(1)}
        >
          <Plus aria-hidden="true" />
        </Button>
      </div>
      <input
        type="range"
        aria-label={`${label} slider`}
        className="accent-primary w-full disabled:opacity-50"
        value={known ? clamp(value, min, max) : min}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
      {hint && (
        <div className="text-muted-foreground flex justify-between text-xs">
          <span>{hint[0]}</span>
          <span>{hint[1]}</span>
        </div>
      )}
      {presets && (
        <div className="flex gap-1">
          {presets.map((preset) => (
            <button
              key={preset.value}
              type="button"
              aria-pressed={preset.value === value}
              disabled={disabled}
              className={
                'flex-1 rounded-md border px-2 py-1 text-xs ' +
                (preset.value === value
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'hover:bg-accent')
              }
              onClick={() => onChange(preset.value)}
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** A row of mutually exclusive choices, shown as joined buttons. */
function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string
  value: T | null
  options: { value: T; label: ReactNode; name?: string }[]
  onChange: (value: T) => void
  disabled?: boolean
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div
        role="radiogroup"
        aria-label={label}
        className="flex flex-wrap gap-1"
      >
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={option.value === value}
            aria-label={option.name}
            disabled={disabled}
            className={
              'flex min-w-10 flex-1 items-center justify-center gap-1.5 rounded-md border px-2 py-1.5 text-sm tabular-nums disabled:opacity-50 ' +
              (option.value === value
                ? 'border-primary bg-primary text-primary-foreground'
                : 'hover:bg-accent')
            }
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** A small drawing of how the water moves for each pour pattern. */
function PatternIcon({ pattern }: { pattern: Pour['pattern'] }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    >
      {pattern === 'centered' && (
        <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
      )}
      {pattern === 'circular' && (
        <>
          <circle cx="12" cy="12" r="8" />
          <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
        </>
      )}
      {pattern === 'spiral' && (
        <path d="M12 12c0-1 1.5-1.5 2.3-.6 1.1 1.2.4 3.3-1.6 3.8-2.6.6-4.9-1.7-4.4-4.6.5-3.3 4.2-5 7.4-3.4 3.3 1.7 4.3 5.8 2.2 9" />
      )}
    </svg>
  )
}

/** Cool pours read blue, hot pours read red. */
function temperatureColour(temperatureC: number): string {
  const { min, max } = STUDIO_LIMITS.temperatureC
  const heat = clamp((temperatureC - min) / (max - min), 0, 1)
  return `hsl(${Math.round(215 - heat * 205)} 75% 48%)`
}

function formatDuration(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="bg-card rounded-xl border p-4 sm:p-5"
    >
      <h3 className="mb-4 text-lg font-semibold tracking-tight">{title}</h3>
      {children}
    </section>
  )
}

const DEFAULT_POUR: Pour = {
  volumeMl: 50,
  temperatureC: 92,
  flowRateMlPerS: 3,
  pattern: 'circular',
  pauseS: 10,
  agitateBefore: false,
  agitateAfter: false,
}

/**
 * Recipe editor. Fully controlled: reports every change.
 *
 * Laid out as the brew happens: coffee and grind first, then a timeline of
 * pours where one pour at a time is selected for editing.
 */
export function RecipeEditor({
  recipe,
  onChange,
}: {
  recipe: Recipe
  onChange: (recipe: Recipe) => void
}) {
  // Tea uses the same recipe shape with its own ranges and words: each
  // pour is a steep, and the pause after it is the steeping time.
  const tea = isTea(recipe)
  const LIMITS = limitsFor(recipe)
  const pourName = (index: number) => namePour(index, tea)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const selected = clamp(selectedIndex, 0, recipe.pours.length - 1)
  const pour = recipe.pours[selected]

  const set = (changes: Partial<Recipe>) => onChange({ ...recipe, ...changes })
  const setPours = (pours: Pour[], select = selected) => {
    set({ pours })
    setSelectedIndex(select)
  }
  const setPour = (changes: Partial<Pour>) =>
    set({
      pours: recipe.pours.map((item, index) =>
        index === selected ? { ...item, ...changes } : item,
      ),
    })
  const move = (direction: 1 | -1) => {
    const target = selected + direction
    if (!pour || target < 0 || target >= recipe.pours.length) return
    const pours = [...recipe.pours]
    pours[selected] = pours[target]!
    pours[target] = pour
    setPours(pours, target)
  }

  const grinderOff = recipe.grindSize === null
  const total = totalPourVolumeMl(recipe)
  const target = targetWaterMl(recipe)
  // The xBloom app only saves a recipe whose pours add up to dose × ratio
  // exactly, so that is the rule here too.
  const balanced = isWaterBalanced(recipe)
  // Offer to change the ratio only when a half-step ratio fits exactly.
  const ratioFromPours = snap(total / recipe.doseG, 0.5)
  const ratioFits =
    Math.abs(ratioFromPours * recipe.doseG - total) < 0.5 &&
    ratioFromPours >= LIMITS.ratio.min &&
    ratioFromPours <= LIMITS.ratio.max
  const canAdd = recipe.pours.length < MAX_EDITOR_POURS

  return (
    <div className="flex flex-col gap-5">
      <Panel title={tea ? 'Tea' : 'Coffee and grind'}>
        <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
          <Dial
            label="Dose"
            unit="g"
            value={recipe.doseG}
            min={LIMITS.doseG.min}
            max={LIMITS.doseG.max}
            step={0.5}
            onChange={(doseG) => set({ doseG })}
          />
          <Dial
            label="Ratio"
            unit="1:N"
            value={recipe.ratio}
            min={LIMITS.ratio.min}
            max={LIMITS.ratio.max}
            step={0.5}
            hint={['stronger', 'lighter']}
            onChange={(ratio) => set({ ratio })}
          />
          <Dial
            label="Grind"
            value={recipe.grindSize ?? Number.NaN}
            min={LIMITS.grindSize.min}
            max={LIMITS.grindSize.max}
            disabled={grinderOff}
            hint={['finer', 'coarser']}
            onChange={(grindSize) => set({ grindSize })}
          />
          <div className="flex flex-col gap-4">
            <Segmented
              label="Grinder speed (RPM)"
              value={recipe.rpm}
              disabled={grinderOff}
              options={[60, 70, 80, 90, 100, 110, 120].map((rpm) => ({
                value: rpm,
                label: rpm,
                name: `${rpm} RPM`,
              }))}
              onChange={(rpm) => set({ rpm })}
            />
            {/* A tea recipe is always for the tea brewer. */}
            {!tea && (
              <Segmented
                label="Brewer"
                value={recipe.cupType}
                options={(['xpod', 'omni', 'other'] as const).map((cup) => ({
                  value: cup,
                  label: CUP_TYPE_LABELS[cup],
                  name: CUP_TYPE_LABELS[cup],
                }))}
                onChange={(cupType) => set({ cupType })}
              />
            )}
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={grinderOff}
                onChange={(event) =>
                  set(
                    event.target.checked
                      ? { grindSize: null }
                      : { grindSize: 55, rpm: recipe.rpm ?? 100 },
                  )
                }
              />
              {tea
                ? 'Grinder off (tea is not ground)'
                : 'Grinder off (pre-ground coffee)'}
            </label>
          </div>
        </div>
      </Panel>

      <Panel title={tea ? 'Steeps' : 'Pours'}>
        <div className="flex flex-col gap-4">
          <dl className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg border px-2 py-2">
              <dt className="text-muted-foreground text-xs">
                {tea ? 'Water in steeps' : 'Water in pours'}
              </dt>
              <dd
                data-testid="pour-total"
                className="text-lg font-semibold tabular-nums"
              >
                {total} ml
              </dd>
            </div>
            <div className="rounded-lg border px-2 py-2">
              <dt className="text-muted-foreground text-xs">
                Target (dose × ratio)
              </dt>
              <dd className="text-lg font-semibold tabular-nums">
                {target} ml
              </dd>
            </div>
            <div className="rounded-lg border px-2 py-2">
              <dt className="text-muted-foreground text-xs">Est. pour time</dt>
              <dd className="text-lg font-semibold tabular-nums">
                {formatDuration(estimateBrewSeconds(recipe))}
              </dd>
            </div>
          </dl>

          {!balanced && Number.isFinite(total) && Number.isFinite(target) && (
            <div
              role="status"
              className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm"
            >
              <span className="mr-auto">
                The {tea ? 'steeps' : 'pours'} add up to {total} ml, but the
                dose and ratio call for {target} ml.
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  set({ pours: scalePoursTo(recipe.pours, target) })
                }
              >
                Scale {tea ? 'steeps' : 'pours'} to {target} ml
              </Button>
              {ratioFits && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => set({ ratio: ratioFromPours })}
                >
                  Set ratio to 1:{ratioFromPours}
                </Button>
              )}
            </div>
          )}

          {/* Timeline: each pour's width is its share of the water. */}
          <div
            role="tablist"
            aria-label={tea ? 'Steeps' : 'Pours'}
            className="flex h-16 gap-1"
          >
            {recipe.pours.map((item, index) => (
              <button
                // Pours have no identity beyond their position.
                // eslint-disable-next-line react/no-array-index-key
                key={index}
                type="button"
                role="tab"
                aria-selected={index === selected}
                aria-label={`${pourName(index)}: ${item.volumeMl} ml at ${formatTemperature(item.temperatureC)}`}
                style={{
                  flexGrow: Math.max(item.volumeMl, 1),
                  backgroundColor: temperatureColour(item.temperatureC),
                }}
                className={
                  'flex min-w-12 basis-0 flex-col items-center justify-center rounded-md px-1 text-xs font-medium text-white transition-opacity first:rounded-l-lg ' +
                  (index === selected
                    ? 'ring-foreground ring-offset-background ring-2 ring-offset-1'
                    : 'opacity-70 hover:opacity-100')
                }
                onClick={() => setSelectedIndex(index)}
              >
                <span className="truncate">{pourName(index)}</span>
                <span className="tabular-nums">{item.volumeMl} ml</span>
                <span className="tabular-nums opacity-90">
                  {item.temperatureC}°
                </span>
              </button>
            ))}
            <button
              type="button"
              disabled={!canAdd}
              title={
                canAdd
                  ? undefined
                  : `At most ${MAX_EDITOR_POURS} ${tea ? 'steeps' : 'pours'} here`
              }
              className="hover:bg-accent flex w-20 shrink-0 flex-col items-center justify-center rounded-md rounded-r-lg border border-dashed text-xs disabled:opacity-50"
              onClick={() =>
                setPours(
                  [
                    ...recipe.pours,
                    // A new pour starts as a copy of the last one.
                    {
                      ...(recipe.pours.at(-1) ?? DEFAULT_POUR),
                      name: undefined,
                    },
                  ],
                  recipe.pours.length,
                )
              }
            >
              <Plus aria-hidden="true" className="size-4" />
              {tea ? 'Add steep' : 'Add pour'}
            </button>
          </div>

          {pour && (
            <fieldset
              aria-label={pourName(selected)}
              className="flex flex-col gap-5 rounded-lg border p-4"
            >
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="mr-auto text-base font-semibold">
                  {pourName(selected)}
                  <span className="text-muted-foreground ml-2 text-sm font-normal">
                    {selected + 1} of {recipe.pours.length}
                  </span>
                </h4>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={selected === 0}
                  aria-label={`Move ${pourName(selected)} earlier`}
                  onClick={() => move(-1)}
                >
                  <ArrowLeft aria-hidden="true" /> Earlier
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={selected === recipe.pours.length - 1}
                  aria-label={`Move ${pourName(selected)} later`}
                  onClick={() => move(1)}
                >
                  Later <ArrowRight aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={!canAdd}
                  aria-label={`Duplicate ${pourName(selected)}`}
                  onClick={() =>
                    setPours(
                      [
                        ...recipe.pours.slice(0, selected + 1),
                        { ...pour, name: undefined },
                        ...recipe.pours.slice(selected + 1),
                      ],
                      selected + 1,
                    )
                  }
                >
                  <Copy aria-hidden="true" /> Duplicate
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={recipe.pours.length <= 1}
                  aria-label={`Remove ${pourName(selected)}`}
                  onClick={() =>
                    setPours(
                      recipe.pours.filter((_, index) => index !== selected),
                      Math.max(0, selected - 1),
                    )
                  }
                >
                  <Trash2 aria-hidden="true" /> Remove
                </Button>
              </div>

              <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
                <Dial
                  label="Volume"
                  unit="ml"
                  value={pour.volumeMl}
                  min={LIMITS.volumeMl.min}
                  max={LIMITS.volumeMl.max}
                  nudgeBy={5}
                  onChange={(volumeMl) => setPour({ volumeMl })}
                />
                <Dial
                  label="Temperature"
                  unit="°C"
                  value={pour.temperatureC}
                  min={LIMITS.temperatureC.min}
                  max={LIMITS.temperatureC.max}
                  hint={['cooler', 'hotter']}
                  presets={[
                    { label: 'Room temperature', value: ROOM_TEMPERATURE_C },
                    { label: 'Boiling', value: BOILING_TEMPERATURE_C },
                  ]}
                  onChange={(temperatureC) => setPour({ temperatureC })}
                />
                <Dial
                  label={tea ? 'Steep time' : 'Pause after'}
                  unit="s"
                  value={pour.pauseS}
                  min={LIMITS.pauseS.min}
                  max={LIMITS.pauseS.max}
                  onChange={(pauseS) => setPour({ pauseS })}
                />
                <Segmented
                  label="Flow rate (ml/s)"
                  value={pour.flowRateMlPerS}
                  options={[3, 3.1, 3.2, 3.3, 3.4, 3.5].map((flow) => ({
                    value: flow,
                    label: flow.toFixed(1),
                    name: `${flow.toFixed(1)} ml/s`,
                  }))}
                  onChange={(flowRateMlPerS) => setPour({ flowRateMlPerS })}
                />
                <Segmented
                  label="Pattern"
                  value={pour.pattern}
                  options={(
                    Object.keys(PATTERN_LABELS) as Pour['pattern'][]
                  ).map((pattern) => ({
                    value: pattern,
                    name: PATTERN_LABELS[pattern],
                    label: (
                      <>
                        <PatternIcon pattern={pattern} />
                        {PATTERN_LABELS[pattern]}
                      </>
                    ),
                  }))}
                  onChange={(pattern) => setPour({ pattern })}
                />
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium">Agitation</span>
                  <div className="flex gap-1">
                    {(
                      [
                        ['agitateBefore', 'Before pour'],
                        ['agitateAfter', 'After pour'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={pour[key]}
                        aria-label={`Agitate ${label.toLowerCase()}`}
                        className={
                          'flex-1 rounded-md border px-2 py-1.5 text-sm ' +
                          (pour[key]
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'hover:bg-accent')
                        }
                        onClick={() => setPour({ [key]: !pour[key] })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </fieldset>
          )}
        </div>
      </Panel>
    </div>
  )
}
