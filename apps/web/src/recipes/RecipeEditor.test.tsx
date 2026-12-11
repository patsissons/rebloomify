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

const base: Recipe = {
  machine: 'studio',
  cupType: 'omni',
  doseG: 15,
  ratio: 16,
  grindSize: 55,
  rpm: 100,
  bypass: null,
  pours: [pour(45), pour(95)],
}

/** The editor with live diff, as the remix page wires them. */
function Harness() {
  const [recipe, setRecipe] = useState(base)
  return (
    <>
      <RecipeEditor recipe={recipe} onChange={setRecipe} />
      <DiffView before={base} after={recipe} />
    </>
  )
}

describe('RecipeEditor', () => {
  it('edits brew settings and shows the change', async () => {
    render(<Harness />)
    expect(screen.getByText('No differences.')).toBeInTheDocument()

    const grind = screen.getByLabelText('Grind')
    await userEvent.clear(grind)
    await userEvent.type(grind, '52')

    const changes = screen.getByRole('list', { name: 'Changes' })
    expect(within(changes).getByText('Grind')).toBeInTheDocument()
    expect(changes).toHaveTextContent('55 → 52')
  })

  it('edits a single pour without touching the others', async () => {
    render(<Harness />)

    const second = screen.getByRole('group', { name: 'Pour 2' })
    await userEvent.selectOptions(
      within(second).getByLabelText('Pattern'),
      'spiral',
    )
    await userEvent.click(within(second).getByLabelText('Agitate after'))

    // Exactly the two edits: a leaked render or a wrong pour would add more.
    const changes = within(screen.getByRole('list', { name: 'Changes' }))
    expect(changes.getAllByRole('listitem')).toHaveLength(2)
    expect(changes.getByText('Pour 2 pattern')).toBeInTheDocument()
    expect(changes.getByText('Pour 2 agitate after')).toBeInTheDocument()
  })

  it('adds a pour copied from the last one, and removes pours', async () => {
    render(<Harness />)

    await userEvent.click(screen.getByRole('button', { name: 'Add pour' }))
    expect(screen.getByRole('list', { name: 'Changes' })).toHaveTextContent(
      'Pour 3added: 95 ml at 92 °C',
    )

    await userEvent.click(screen.getByRole('button', { name: 'Remove Pour 3' }))
    await userEvent.click(screen.getByRole('button', { name: 'Remove Pour 2' }))
    expect(screen.getByRole('list', { name: 'Changes' })).toHaveTextContent(
      'Pour 2removed',
    )
    // The last remaining pour cannot be removed.
    expect(screen.getByRole('button', { name: 'Remove Bloom' })).toBeDisabled()
  })

  it('turns the grinder off for pre-ground coffee', async () => {
    render(<Harness />)

    await userEvent.click(screen.getByLabelText(/Grinder off/))

    expect(screen.getByLabelText('Grind')).toBeDisabled()
    expect(screen.getByRole('list', { name: 'Changes' })).toHaveTextContent(
      '55 → off (pre-ground)',
    )
  })
})
