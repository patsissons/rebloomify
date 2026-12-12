import { useState } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Recipe } from '@rebloomify/core'
import { DiffView } from './DiffView'
import { RecipeEditor } from './RecipeEditor'

const pour = (volumeMl: number) => ({
  volumeMl,
  temperatureC: 92,
  flowRateMlPerS: 3,
  pattern: 'circular' as const,
  pauseS: 10,
  agitateBefore: false,
  agitateAfter: false,
})

// 15 g at 1:16 = 240 ml, matching the pours.
const base: Recipe = {
  machine: 'studio',
  cupType: 'omni',
  doseG: 15,
  ratio: 16,
  grindSize: 55,
  rpm: 100,
  bypass: null,
  pours: [pour(60), pour(180)],
}

/** The editor with live diff, as the remix page wires them. */
function Harness({ start = base }: { start?: Recipe }) {
  const [recipe, setRecipe] = useState(start)
  return (
    <>
      <RecipeEditor recipe={recipe} onChange={setRecipe} />
      <DiffView before={start} after={recipe} />
    </>
  )
}

const changes = () => screen.getByRole('list', { name: 'Changes' })
const selectPour = (name: RegExp) =>
  userEvent.click(screen.getByRole('tab', { name }))

describe('RecipeEditor', () => {
  it('changes a setting by typing, by stepping and by choosing', async () => {
    render(<Harness />)
    expect(screen.getByText('No differences.')).toBeInTheDocument()

    const grind = screen.getByLabelText('Grind')
    await userEvent.clear(grind)
    await userEvent.type(grind, '52')
    await userEvent.click(
      screen.getByRole('button', { name: 'Decrease grind' }),
    )
    await userEvent.click(screen.getByRole('radio', { name: '80 RPM' }))

    expect(changes()).toHaveTextContent('Grind55 → 51')
    expect(changes()).toHaveTextContent('Grinder speed100 RPM → 80 RPM')
    expect(screen.getByRole('radio', { name: '80 RPM' })).toBeChecked()
  })

  it('keeps stepping within the machine’s range', async () => {
    render(<Harness start={{ ...base, grindSize: 80 }} />)

    expect(
      screen.getByRole('button', { name: 'Increase grind' }),
    ).toBeDisabled()
    expect(screen.getByLabelText('Grind')).not.toBeInvalid()

    await userEvent.clear(screen.getByLabelText('Grind'))
    await userEvent.type(screen.getByLabelText('Grind'), '95')

    // Typing is free, but an out-of-range value is flagged.
    expect(screen.getByLabelText('Grind')).toBeInvalid()
  })

  it('edits the selected pour without touching the others', async () => {
    render(<Harness />)

    await selectPour(/^Pour 2:/)
    const second = within(screen.getByRole('group', { name: 'Pour 2' }))
    await userEvent.click(second.getByRole('radio', { name: 'Spiral' }))
    await userEvent.click(
      second.getByRole('button', { name: 'Agitate after pour' }),
    )
    await userEvent.click(second.getByRole('radio', { name: '3.4 ml/s' }))

    // Exactly these edits: a leaked render or the wrong pour would differ.
    const list = within(changes())
    expect(list.getAllByRole('listitem')).toHaveLength(3)
    expect(list.getByText('Pour 2 pattern')).toBeInTheDocument()
    expect(list.getByText('Pour 2 agitate after')).toBeInTheDocument()
    expect(changes()).toHaveTextContent('Pour 2 flow rate3 ml/s → 3.4 ml/s')
  })

  it('adds, duplicates, reorders and removes pours', async () => {
    render(<Harness />)

    await userEvent.click(screen.getByRole('button', { name: 'Add pour' }))
    // The new pour is a copy of the last one and becomes the selection.
    expect(screen.getByRole('group', { name: 'Pour 3' })).toBeInTheDocument()
    expect(changes()).toHaveTextContent('Pour 3added: 180 ml at 92 °C')

    await userEvent.click(screen.getByRole('button', { name: 'Remove Pour 3' }))
    expect(screen.getByText('No differences.')).toBeInTheDocument()

    // Moving the second pour earlier swaps the two volumes.
    await userEvent.click(
      screen.getByRole('button', { name: 'Move Pour 2 earlier' }),
    )
    expect(changes()).toHaveTextContent('Bloom volume60 ml → 180 ml')
    expect(screen.getByRole('group', { name: 'Bloom' })).toBeInTheDocument()

    await userEvent.click(
      screen.getByRole('button', { name: 'Duplicate Bloom' }),
    )
    expect(screen.getAllByRole('tab')).toHaveLength(3)

    await userEvent.click(screen.getByRole('button', { name: 'Remove Pour 2' }))
    await userEvent.click(screen.getByRole('button', { name: 'Remove Bloom' }))
    // The last remaining pour cannot be removed.
    expect(screen.getByRole('button', { name: 'Remove Bloom' })).toBeDisabled()
  })

  it('warns when pours and ratio disagree, and can fix either side', async () => {
    render(<Harness />)
    expect(screen.queryByRole('status')).toBeNull()

    // 16 g at 1:16 wants 256 ml; the pours total 240 ml.
    await userEvent.click(screen.getByRole('button', { name: 'Increase dose' }))
    await userEvent.click(screen.getByRole('button', { name: 'Increase dose' }))
    expect(screen.getByRole('status')).toHaveTextContent(
      'The pours add up to 240 ml, but the dose and ratio call for 256 ml.',
    )

    await userEvent.click(
      screen.getByRole('button', { name: 'Scale pours to 256 ml' }),
    )
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByTestId('pour-total')).toHaveTextContent('256 ml')
    expect(changes()).toHaveTextContent('Bloom volume60 ml → 64 ml')

    // Or keep the pours and let the ratio follow them. The check is exact
    // (as in the xBloom app), so any trim shows it again.
    await selectPour(/^Bloom:/)
    await userEvent.click(
      screen.getByRole('button', { name: 'Decrease volume' }),
    )
    // The buttons move the volume by 5 ml from wherever it is: 64 → 59.
    expect(screen.getByRole('status')).toHaveTextContent('add up to 251 ml')
    // 251 ml is not a half-step ratio of 16 g, so only scaling is offered.
    expect(screen.queryByRole('button', { name: /^Set ratio/ })).toBeNull()

    const volume = screen.getByLabelText('Volume (ml)')
    await userEvent.clear(volume)
    await userEvent.type(volume, '56')
    // 248 ml is exactly 16 g at 1:15.5.
    await userEvent.click(
      screen.getByRole('button', { name: 'Set ratio to 1:15.5' }),
    )
    expect(screen.queryByRole('status')).toBeNull()
    expect(changes()).toHaveTextContent('Ratio1:16 → 1:15.5')
  })

  it('sets a pour to boiling or room temperature without flagging it', async () => {
    render(<Harness />)

    await userEvent.click(screen.getByRole('button', { name: 'Boiling' }))

    expect(screen.getByLabelText('Temperature (°C)')).not.toBeInvalid()
    expect(screen.getByRole('button', { name: 'Boiling' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(changes()).toHaveTextContent('Bloom temperature92 °C → boiling')
    expect(screen.getByRole('tab', { name: /^Bloom:/ })).toHaveAccessibleName(
      'Bloom: 60 ml at boiling',
    )

    await userEvent.click(
      screen.getByRole('button', { name: 'Room temperature' }),
    )
    expect(changes()).toHaveTextContent('92 °C → room temperature')
  })

  it('turns the grinder off for pre-ground coffee', async () => {
    render(<Harness />)

    await userEvent.click(screen.getByLabelText(/Grinder off/))

    expect(screen.getByLabelText('Grind')).toBeDisabled()
    expect(screen.getByRole('radio', { name: '100 RPM' })).toBeDisabled()
    expect(changes()).toHaveTextContent('55 → off (pre-ground)')
  })

  it('edits a tea recipe as steeps, with tea ranges and no brewer choice', async () => {
    const tea: Recipe = {
      ...base,
      cupType: 'tea',
      doseG: 5,
      ratio: 36,
      grindSize: null,
      rpm: null,
      pours: [
        { ...pour(90), pauseS: 150 },
        { ...pour(90), pauseS: 60 },
      ],
    }
    render(<Harness start={tea} />)

    expect(screen.getByRole('region', { name: 'Steeps' })).toBeTruthy()
    expect(screen.queryByRole('radiogroup', { name: 'Brewer' })).toBeNull()
    expect(screen.getByRole('tab', { name: /^Steep 1:/ })).toBeTruthy()
    // A steep can be far longer than a coffee pour's pause.
    const steepTime = screen.getByLabelText('Steep time (s)')
    expect((steepTime as HTMLInputElement).value).toBe('150')
    await userEvent.clear(steepTime)
    await userEvent.type(steepTime, '300')
    expect(
      within(screen.getByRole('list', { name: 'Changes' })).getByText(
        'Steep 1 steep time',
      ),
    ).toBeTruthy()

    await userEvent.click(screen.getByRole('button', { name: 'Add steep' }))
    expect(screen.getByRole('tab', { name: /^Steep 3:/ })).toBeTruthy()
  })
})
