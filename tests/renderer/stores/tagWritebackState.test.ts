import { describe, expect, it, vi } from 'vitest'
import { ABSENT_ARTWORK } from '@shared/artwork'
import { MAX_OVERRIDE_TRACKS } from '@shared/overrides'
import type {
  FieldDiff,
  PendingWrite,
  WritebackReport,
  WritebackSelection
} from '@shared/tagWriteback'
import {
  createTagWritebackState,
  type TagWritebackDeps
} from '../../../src/renderer/stores/tagWritebackState'

/**
 * The review's state against a scripted bridge: what survives a reload, and what
 * the operator is told when a step after the write goes wrong.
 */

const same = <T>(value: T | null): FieldDiff<T> => ({
  current: value,
  proposed: value,
  changed: false
})
const change = <T>(current: T, proposed: T): FieldDiff<T> => ({ current, proposed, changed: true })

function row(trackId: number, parts: Partial<PendingWrite> = {}): PendingWrite {
  return {
    trackId,
    title: change('Old', 'New'),
    artist: same('Artist'),
    albumArtist: same('Artist'),
    album: same('Album'),
    trackNo: same(1),
    discNo: same(1),
    year: change(1999, 2001),
    genres: { current: [], proposed: [], changed: false },
    artwork: { current: ABSENT_ARTWORK, proposed: ABSENT_ARTWORK, changed: false },
    fields: {},
    hasChanges: true,
    ...parts
  }
}

function written(selections: readonly WritebackSelection[]): WritebackReport {
  return {
    total: selections.length,
    written: selections.length,
    skipped: 0,
    failed: 0,
    cancelled: false,
    outcomes: selections.map(({ trackId }) => ({ trackId, status: 'written' }))
  }
}

function setup(rows: PendingWrite[]) {
  const library = { rows, sent: [] as WritebackSelection[] }
  const deps = {
    bridge: {
      pending: vi.fn(async () => library.rows),
      apply: vi.fn(async (selections: readonly WritebackSelection[]) => {
        library.sent.push(...selections)
        return written(selections)
      }),
      cancelApply: vi.fn(async () => {}),
      onApplyProgress: vi.fn()
    },
    discard: vi.fn(async () => {}),
    stageComputedReplayGain: vi.fn(),
    markChanged: vi.fn()
  } satisfies TagWritebackDeps
  return { library, deps, state: createTagWritebackState(deps) }
}

const checked = (state: ReturnType<typeof setup>['state'], trackId: number): string[] =>
  [...(state.selection.value.get(trackId) ?? [])].sort()

describe('what was checked', () => {
  it('stays unchecked when the tool is reopened and the rows reload', async () => {
    const { state } = setup([row(1), row(2)])
    await state.reviewPending()
    state.toggleField(1, 'year')
    state.toggleRow(2)

    await state.reviewPending()

    expect(checked(state, 1)).toEqual(['title'])
    expect(checked(state, 2)).toEqual([])
  })

  it('stays unchecked after a flush, so the next one does not write it', async () => {
    const { state, library } = setup([row(1), row(2)])
    await state.reviewPending()
    state.toggleField(1, 'year')
    state.toggleRow(2)
    library.rows = [row(1, { title: same('New') }), row(2)]

    await state.apply()

    expect(library.sent.map(({ trackId, fields }) => ({ trackId, fields }))).toEqual([
      { trackId: 1, fields: ['title'] }
    ])
    expect(checked(state, 1)).toEqual([])
    expect(checked(state, 2)).toEqual([])
    expect(state.canApply.value).toBe(false)
  })

  it('stays unchecked through a reload that failed, and when the value is edited', async () => {
    const { state, library, deps } = setup([row(1)])
    await state.reviewPending()
    state.toggleField(1, 'title')
    deps.bridge.pending.mockRejectedValueOnce(new Error('drive went away'))
    await state.reviewPending()
    expect(state.status.value).toBe('error')

    library.rows = [row(1, { title: change('Old', 'Edited again') }), row(3)]
    await state.reviewPending()
    expect(checked(state, 1)).toEqual(['year'])
    expect(checked(state, 3)).toEqual(['title', 'year'])
  })

  it('keeps an opt-in only for the values it was given to', async () => {
    const gain = (proposed: number) =>
      row(1, {
        title: same('T'),
        year: same(2001),
        fields: { replayGainAlbumGain: change(-3, proposed) }
      })
    const { state, library } = setup([gain(-9)])
    await state.reviewPending()
    expect(checked(state, 1)).toEqual([])
    state.toggleField(1, 'replayGainAlbumGain')

    await state.reviewPending()
    expect(checked(state, 1)).toEqual(['replayGainAlbumGain'])

    library.rows = [gain(-11)]
    await state.reviewPending()
    expect(checked(state, 1)).toEqual([])
  })
})

describe('a step after the write that fails', () => {
  it('still reports the write, and drops the rows that landed', async () => {
    const { state, deps } = setup([row(1), row(2)])
    await state.reviewPending()
    state.toggleRow(2)
    deps.bridge.pending.mockRejectedValueOnce(new Error('drive went away'))

    await state.apply()

    expect(state.status.value).toBe('done')
    expect(state.report.value).toMatchObject({ written: 1 })
    expect(state.notice.value).toContain('The write finished')
    expect(state.notice.value).toContain('drive went away')
    expect(state.pendingWrites.value.map(({ trackId }) => trackId)).toEqual([2])
    expect(checked(state, 2)).toEqual([])
    expect(deps.markChanged).toHaveBeenCalled()
  })

  it('keeps the review open, and says why, when the write itself stopped', async () => {
    const { state, deps } = setup([row(1)])
    await state.reviewPending()
    state.toggleField(1, 'year')
    deps.bridge.apply.mockRejectedValueOnce(new Error('already running'))
    await state.apply()
    expect(state.status.value).toBe('reviewing')
    expect(state.notice.value).toContain('already running')
    expect(checked(state, 1)).toEqual(['title'])
  })
})

describe('discardAll', () => {
  it('discards the rows the confirmation counted, the filtered ones included', async () => {
    const agent = { fields: ['title' as const], changesetIds: [1] }
    const { state, deps } = setup([row(1), row(4, { agent })])
    await state.reviewPending()
    state.provenanceFilter.value = 'agent'
    await state.discardAll()
    expect(deps.discard).toHaveBeenCalledWith([1, 4])
  })

  it('goes in as many parts as one request takes', async () => {
    const { state, deps } = setup(
      Array.from({ length: MAX_OVERRIDE_TRACKS + 1 }, (_, index) => row(index + 1))
    )
    await state.reviewPending()
    await state.discardAll()
    const calls = deps.discard.mock.calls as unknown as Array<[readonly number[]]>
    expect(calls.map(([ids]) => ids.length)).toEqual([MAX_OVERRIDE_TRACKS, 1])
  })

  it('says when it failed, over the rows that are still there', async () => {
    const { state, deps } = setup([row(1)])
    await state.reviewPending()
    deps.discard.mockRejectedValueOnce(new Error('database is locked'))

    await state.discardAll()

    expect(state.notice.value).toContain('database is locked')
    expect(state.status.value).toBe('reviewing')
    expect(state.pendingWrites.value).toHaveLength(1)
  })
})
