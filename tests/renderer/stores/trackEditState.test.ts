import { describe, expect, it, vi } from 'vitest'
import { ABSENT_ARTWORK, type ArtworkRef, type CoverArtCandidate } from '@shared/artwork'
import type { OverrideEditState, OverrideFieldState } from '@shared/overrides'
import {
  createTrackEditState,
  type TrackEditDeps
} from '../../../src/renderer/stores/trackEditState'

/**
 * The metadata editor against a bridge whose replies the test holds back. The
 * property that matters most: a reply reaches the form that asked for it, and
 * never one that has opened on other tracks since.
 */

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

const cell = <T>(value: T | null, over: Partial<OverrideFieldState<T>> = {}) => ({
  value,
  mixed: false,
  overridden: false,
  ...over
})

function stateOf(title: string, over: Partial<OverrideEditState> = {}): OverrideEditState {
  return {
    trackCount: 1,
    title: cell(title),
    artist: cell('Artist'),
    albumArtist: cell('Artist'),
    album: cell('Album'),
    trackNo: cell(3),
    discNo: cell<number>(null),
    year: cell(1999),
    genre: cell('Jazz'),
    artwork: cell<ArtworkRef>(ABSENT_ARTWORK),
    ...over
  }
}

const candidate = (name: string): CoverArtCandidate =>
  ({
    source: 'itunes',
    fullUrl: `https://${name}`,
    thumbUrl: `https://${name}`
  }) as CoverArtCandidate

function setup() {
  const deps = {
    overrides: {
      getEditState: vi.fn(async (ids: readonly number[]) => stateOf(`Track ${ids[0]}`)),
      set: vi.fn(async () => {}),
      clear: vi.fn(async () => {})
    },
    tagOverrides: {
      getEditState: vi.fn(async () => ({})),
      set: vi.fn(async () => {}),
      revert: vi.fn(async () => {})
    },
    artwork: {
      setFromDialog: vi.fn(async (): Promise<ArtworkRef | null> => null),
      clear: vi.fn(async () => {}),
      revert: vi.fn(async () => {}),
      searchCovers: vi.fn(async (): Promise<CoverArtCandidate[]> => []),
      applyRemoteCover: vi.fn(async (): Promise<ArtworkRef> => ABSENT_ARTWORK)
    },
    markChanged: vi.fn()
  } satisfies TrackEditDeps
  return { deps, editor: createTrackEditState(deps) }
}

describe('opening', () => {
  it('does not load a slow selection into an editor opened on another', async () => {
    const { editor, deps } = setup()
    const slow = deferred<readonly number[]>()
    const first = editor.edit('Everything by A', () => slow.promise)
    editor.close()
    await editor.edit('Song B', async () => [9])
    slow.resolve([1, 2, 3])
    await first

    expect(editor.label.value).toBe('Song B')
    expect(editor.trackIds.value).toEqual([9])
    expect(editor.values.title).toBe('Track 9')
    editor.values.title = 'Fixed'
    await editor.save()
    expect(deps.overrides.set).toHaveBeenCalledWith([9], { title: 'Fixed' })
  })

  it('does not show a slow prefill, or its failure, in a later editor', async () => {
    const { editor, deps } = setup()
    const prefill = deferred<OverrideEditState>()
    deps.overrides.getEditState.mockReturnValueOnce(prefill.promise)
    const first = editor.edit('A', async () => [1])
    await flush()
    await editor.edit('B', async () => [2])
    prefill.reject(new Error('track 1 is gone'))
    await first
    expect(editor.values.title).toBe('Track 2')
    expect(editor.loading.value).toBe(false)
    expect(editor.errorMessage.value).toBeNull()
  })
})

describe('saving', () => {
  it('leaves an editor opened during the save alone', async () => {
    const { editor, deps } = setup()
    await editor.edit('A', async () => [1])
    editor.values.title = 'Fixed'
    const write = deferred<void>()
    deps.overrides.set.mockReturnValueOnce(write.promise)
    const saving = editor.save()
    editor.close()
    await editor.edit('B', async () => [2])
    editor.values.title = 'Half typed'
    write.resolve()
    await saving

    expect(editor.open.value).toBe(true)
    expect(editor.values.title).toBe('Half typed')
    expect(editor.saving.value).toBe(false)
    expect(deps.markChanged).toHaveBeenCalled()
  })

  it('says so when a save fails after its editor has gone', async () => {
    const { editor, deps } = setup()
    await editor.edit('Song A', async () => [1])
    editor.values.title = 'Fixed'
    const write = deferred<void>()
    deps.overrides.set.mockReturnValueOnce(write.promise)
    const saving = editor.save()
    editor.close()
    await editor.edit('B', async () => [2])
    write.reject(new Error('database is locked'))
    await saving

    expect(editor.errorMessage.value).toBeNull()
    expect(editor.lateFailure.value).toBe('Song A: database is locked')
  })
})

describe('covers', () => {
  it('shows the covers of the album on screen, not of the one before it', async () => {
    const { editor, deps } = setup()
    const old = deferred<CoverArtCandidate[]>()
    deps.artwork.searchCovers.mockReturnValueOnce(old.promise)
    deps.artwork.searchCovers.mockResolvedValueOnce([candidate('new')])
    await editor.edit('Old album', async () => [1])
    editor.openNetworkPicker()
    editor.close()
    expect(editor.networkPickerOpen.value).toBe(false)

    await editor.edit('New album', async () => [2])
    editor.openNetworkPicker()
    await flush()
    old.resolve([candidate('old')])
    await flush()

    expect(deps.artwork.searchCovers).toHaveBeenCalledTimes(2)
    expect(editor.coverCandidates.value).toEqual([candidate('new')])
    expect(editor.coverSearching.value).toBe(false)
  })

  it('does not draw a cover picked for one selection on another', async () => {
    const { editor, deps } = setup()
    const picked = deferred<ArtworkRef | null>()
    deps.artwork.setFromDialog.mockReturnValueOnce(picked.promise)
    await editor.edit('A', async () => [1])
    const setting = editor.setCover()
    editor.close()
    await editor.edit('B', async () => [2])
    picked.resolve({ present: true, hash: 'aa', mime: 'image/png' })
    await setting

    expect(editor.artworkRef.value).toEqual(ABSENT_ARTWORK)
    expect(editor.artworkBusy.value).toBe(false)
    expect(editor.canSave.value).toBe(false)
    expect(deps.markChanged).toHaveBeenCalledOnce()
  })
})

describe('numbers', () => {
  it('stays open and says what is wrong, saving nothing', async () => {
    const { editor, deps } = setup()
    await editor.edit('A', async () => [1])
    editor.values.title = 'Fixed too'
    for (const [typed, complaint] of [
      ['', 'cannot be left empty'],
      ['12x', 'whole number from 1 to 9999'],
      ['0', 'whole number from 1 to 9999'],
      ['19999', 'whole number from 1 to 9999']
    ]) {
      editor.values.year = typed!
      await editor.save()
      expect(editor.errorMessage.value, typed).toContain(complaint)
      expect(editor.open.value).toBe(true)
    }
    expect(deps.overrides.set).not.toHaveBeenCalled()

    editor.values.year = ' 2001 '
    await editor.save()
    expect(deps.overrides.set).toHaveBeenCalledWith([1], { title: 'Fixed too', year: 2001 })
    expect(editor.open.value).toBe(false)
  })

  it('leaves a number the batch disagrees on alone', async () => {
    const { editor, deps } = setup()
    deps.overrides.getEditState.mockResolvedValueOnce(
      stateOf('T', { year: cell<number>(null, { mixed: true }) })
    )
    await editor.edit('A', async () => [1, 2])
    editor.values.album = 'Same album'
    await editor.save()
    expect(deps.overrides.set).toHaveBeenCalledWith([1, 2], { album: 'Same album' })
  })
})

describe('reverting', () => {
  it('stays open when a file could not be read and the correction is still there', async () => {
    const { editor, deps } = setup()
    const corrected = stateOf('Corrected', { title: cell('Corrected', { overridden: true }) })
    deps.overrides.getEditState.mockResolvedValue(corrected)
    await editor.edit('A', async () => [1])
    editor.toggleRevert('title')
    await editor.save()

    expect(editor.open.value).toBe(true)
    expect(editor.errorMessage.value).toContain('could not be read')
    expect(editor.reverting.title).toBe(false)
    expect(editor.values.title).toBe('Corrected')

    deps.overrides.getEditState.mockResolvedValue(stateOf('From the file'))
    editor.toggleRevert('title')
    await editor.save()
    expect(editor.open.value).toBe(false)
  })
})

describe('closing over unsaved edits', () => {
  it('asks first, and only then', async () => {
    const { editor } = setup()
    await editor.edit('A', async () => [1])
    editor.requestClose()
    expect(editor.open.value).toBe(false)

    await editor.edit('A', async () => [1])
    editor.values.title = 'Half typed'
    editor.requestClose()
    expect(editor.open.value).toBe(true)
    expect(editor.confirmingDiscard.value).toBe(true)
    expect(editor.values.title).toBe('Half typed')

    editor.close()
    expect(editor.open.value).toBe(false)
    expect(editor.confirmingDiscard.value).toBe(false)
  })
})
