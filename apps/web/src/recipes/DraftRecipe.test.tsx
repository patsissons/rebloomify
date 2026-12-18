import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { STARTER_RECIPE, type Brew, type Recipe } from '@rebloomify/core'
import {
  draftRecipe,
  fetchAiConnection,
  fetchMyIterationBrews,
} from '@/lib/api'
import { DraftRecipe } from './DraftRecipe'

vi.mock('@/lib/api', () => ({
  draftRecipe: vi.fn<typeof import('@/lib/api').draftRecipe>(),
  fetchAiConnection: vi.fn<typeof import('@/lib/api').fetchAiConnection>(),
  fetchMyIterationBrews:
    vi.fn<typeof import('@/lib/api').fetchMyIterationBrews>(),
}))

const brew = (rating: number | null, notes: string, date: string): Brew => ({
  id: `brew-${date}`,
  iterationId: 'it1',
  recipeLabel: 'Original',
  userId: 'u1',
  userName: 'Pat',
  userPicture: null,
  rating,
  notes,
  brewedAt: Date.parse(`${date}T10:00:00Z`),
  photoUrl: null,
  headline: '',
  brewableId: 'b1',
  brewableLabel: 'Harvest Moon',
  likes: 0,
  comments: 0,
  liked: false,
})

const drafted: Recipe = { ...STARTER_RECIPE, grindSize: 62 }
const coffee = { name: 'Harvest Moon', roaster: 'Bright Side' }
const button = () =>
  screen.findByRole('button', { name: 'Draft a recipe for this coffee' })

function show(props: Partial<Parameters<typeof DraftRecipe>[0]> = {}) {
  const onDraft = vi.fn<(recipe: Recipe) => void>()
  render(
    <MemoryRouter>
      <DraftRecipe
        coffee={coffee}
        tea={false}
        doseG={15}
        onDraft={onDraft}
        {...props}
      />
    </MemoryRouter>,
  )
  return onDraft
}

beforeEach(() => {
  vi.mocked(fetchAiConnection)
    .mockReset()
    .mockResolvedValue({
      connected: true,
    } as Awaited<ReturnType<typeof fetchAiConnection>>)
  vi.mocked(fetchMyIterationBrews).mockReset().mockResolvedValue([])
  vi.mocked(draftRecipe)
    .mockReset()
    .mockResolvedValue({
      ok: true,
      draft: {
        recipe: drafted,
        notes: 'Why these numbers.',
        foundGuidance: true,
        sources: [],
        basedOn: [],
        official: [],
        searched: true,
        pageProblem: null,
      },
    })
})

describe('DraftRecipe', () => {
  it('starts empty for a new recipe and sends what is typed', async () => {
    const onDraft = show()
    const box = await screen.findByLabelText(/Anything to take into account/)
    expect(box).toHaveValue('')
    expect(fetchMyIterationBrews).not.toHaveBeenCalled()

    await userEvent.type(box, '  The roaster says 1:17.  ')
    await userEvent.click(await button())

    expect(draftRecipe).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Harvest Moon',
        doseG: 15,
        givenNotes: 'The roaster says 1:17.',
        base: null,
      }),
    )
    await vi.waitFor(() => expect(onDraft).toHaveBeenCalledWith(drafted))
    // Nothing was adjusted, so it is not said to have been.
    expect(screen.getByRole('status')).not.toHaveTextContent('Adjusted')
  })

  it('starts an iteration with its notes and how your brews of it tasted', async () => {
    vi.mocked(fetchMyIterationBrews).mockResolvedValue([
      brew(2, 'Sour and thin', '2026-12-12'),
      brew(null, '', '2026-12-11'),
    ])
    show({
      base: STARTER_RECIPE,
      notesFrom: { iterationId: 'it1', message: 'Finer than before' },
    })
    const box = await screen.findByLabelText(/How it tasted/)
    await vi.waitFor(() =>
      expect(box).toHaveValue(
        'Notes on the recipe: Finer than before\nBrew on 2026-12-12, rated 2 of 5: Sour and thin',
      ),
    )
    expect(vi.mocked(fetchMyIterationBrews).mock.calls[0]![0]).toBe('it1')

    await userEvent.click(await button())
    expect(draftRecipe).toHaveBeenCalledWith(
      expect.objectContaining({
        base: STARTER_RECIPE,
        givenNotes:
          'Notes on the recipe: Finer than before\nBrew on 2026-12-12, rated 2 of 5: Sour and thin',
      }),
    )
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Adjusted from the recipe you started from.',
    )
  })

  it('keeps what was typed when the brews arrive afterwards', async () => {
    let arrive: (brews: Brew[]) => void = () => {}
    vi.mocked(fetchMyIterationBrews).mockReturnValue(
      new Promise((resolve) => {
        arrive = resolve
      }),
    )
    show({
      base: STARTER_RECIPE,
      notesFrom: { iterationId: 'it1', message: 'Finer than before' },
    })
    const box = await screen.findByLabelText(/How it tasted/)
    // The recipe's own notes are there before the brews are.
    expect(box).toHaveValue('Notes on the recipe: Finer than before')
    await userEvent.clear(box)
    await userEvent.type(box, 'Mine')
    arrive([brew(2, 'Sour and thin', '2026-12-12')])
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(box).toHaveValue('Mine')

    // Cleared, nothing is sent, and the recipe is still the one adjusted.
    await userEvent.clear(box)
    await userEvent.click(await button())
    expect(draftRecipe).toHaveBeenCalledWith(
      expect.objectContaining({ givenNotes: null, base: STARTER_RECIPE }),
    )
  })

  it('still drafts when your brews cannot be loaded', async () => {
    vi.mocked(fetchMyIterationBrews).mockRejectedValue(new Error('offline'))
    const onDraft = show({
      base: STARTER_RECIPE,
      notesFrom: { iterationId: 'it1', message: '' },
    })
    expect(
      await screen.findByText(/Your brews of this recipe could not be loaded/),
    ).toBeVisible()
    expect(screen.getByLabelText(/How it tasted/)).toHaveValue('')

    await userEvent.click(await button())
    await vi.waitFor(() => expect(onDraft).toHaveBeenCalledWith(drafted))
  })

  it('is not shown until an AI account is connected', async () => {
    vi.mocked(fetchAiConnection).mockResolvedValue({
      connected: false,
    } as Awaited<ReturnType<typeof fetchAiConnection>>)
    show({
      base: STARTER_RECIPE,
      notesFrom: { iterationId: 'it1', message: '' },
    })
    await vi.waitFor(() => expect(fetchAiConnection).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.queryByTestId('draft-recipe')).toBeNull()
    expect(fetchMyIterationBrews).not.toHaveBeenCalled()
  })
})
