import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { AUDIO_EQ_ACTIVE, AUDIO_EQ_PRESET_ID, AUDIO_EQ_PRESETS } from '@shared/settings'
import type { EqualizerPreset, EqualizerSpec } from '@shared/audio/equalizer'
import type { Track } from '@shared/library'
import {
  createEqAssignmentBinding,
  type AssignmentLibrary
} from '../../../src/renderer/playback/eqAssignmentBinding'
import { settingsStoreFixture } from '../settings/fixture'

const loudSpec: EqualizerSpec = {
  enabled: true,
  preampDb: 0,
  bands: [{ id: 'b1', type: 'peaking', frequencyHz: 1000, gainDb: 6, q: 1, enabled: true }]
}
const loud: EqualizerPreset = { id: 'p1', name: 'Loud', spec: loudSpec }

type Facets = { albumId: number | null; artistId: number | null }

/** A library that resolves each track id to fixed album/artist ids. */
function libraryByTrack(map: Record<number, Facets>): AssignmentLibrary {
  return {
    trackFacets: async (trackId) => map[trackId] ?? { albumId: null, artistId: null },
    listAlbums: async () => ({ albums: [], total: 0 }),
    listArtists: async () => ({ artists: [], total: 0 }),
    listPlaylists: async () => [],
    listAssignments: async () => ({ assignments: [] })
  }
}

/** Let the binding's async facets probe, override load and computed all settle. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

type Settings = ReturnType<typeof settingsStoreFixture>['settings']

function makeBinding(settings: Settings, library: AssignmentLibrary) {
  const nowPlaying = ref<Track | null>(null)
  const playingPlaylistId = ref<number | null>(null)
  const overrides: (EqualizerSpec | null)[] = []
  const live: { spec: EqualizerSpec | null } = { spec: null }
  const binding = createEqAssignmentBinding({
    nowPlaying,
    playingPlaylistId,
    settings,
    library,
    currentOverride: () => live.spec,
    applyOverride: (spec) => {
      live.spec = spec
      overrides.push(spec)
    }
  })
  return { nowPlaying, playingPlaylistId, binding, overrides, live, last: () => live.spec }
}

describe('createEqAssignmentBinding — override layer', () => {
  it('reports the assigned preset curve as the override, and never writes the global', async () => {
    const { settings } = settingsStoreFixture()
    await settings.set(AUDIO_EQ_PRESETS.key, [loud])
    await settings.setOverride(AUDIO_EQ_PRESET_ID, { kind: 'album', id: 10 }, 'p1')
    const globalBefore = settings.get<EqualizerSpec>(AUDIO_EQ_ACTIVE.key)

    const h = makeBinding(settings, libraryByTrack({ 1: { albumId: 10, artistId: null } }))
    h.nowPlaying.value = { id: 1 } as Track
    await settle()

    expect(h.last()).toEqual(loudSpec)
    // The operator's global curve is a derived-over base, never mutated.
    expect(settings.get<EqualizerSpec>(AUDIO_EQ_ACTIVE.key)).toEqual(globalBefore)
  })

  it('reports no override when the track carries no assignment', async () => {
    const { settings } = settingsStoreFixture()
    await settings.set(AUDIO_EQ_PRESETS.key, [loud])
    await settings.setOverride(AUDIO_EQ_PRESET_ID, { kind: 'album', id: 10 }, 'p1')

    const h = makeBinding(settings, libraryByTrack({ 1: { albumId: 20, artistId: null } }))
    h.nowPlaying.value = { id: 1 } as Track
    await settle()

    expect(h.last()).toBeNull()
  })

  it('clears the override when moving from an assigned track to an unassigned one', async () => {
    const { settings } = settingsStoreFixture()
    await settings.set(AUDIO_EQ_PRESETS.key, [loud])
    await settings.setOverride(AUDIO_EQ_PRESET_ID, { kind: 'album', id: 10 }, 'p1')
    const globalBefore = settings.get<EqualizerSpec>(AUDIO_EQ_ACTIVE.key)

    const h = makeBinding(
      settings,
      libraryByTrack({
        1: { albumId: 10, artistId: null },
        2: { albumId: 20, artistId: null }
      })
    )

    h.nowPlaying.value = { id: 1 } as Track
    await settle()
    expect(h.last()).toEqual(loudSpec)

    // Leaving assigned content is not a restore — the override simply goes null.
    h.nowPlaying.value = { id: 2 } as Track
    await settle()
    expect(h.last()).toBeNull()

    // The global curve was never touched at any point in the round trip.
    expect(settings.get<EqualizerSpec>(AUDIO_EQ_ACTIVE.key)).toEqual(globalBefore)
  })

  it('reports no override when the assigned preset id dangles', async () => {
    const { settings } = settingsStoreFixture()
    // An album points at 'p1', but no preset by that id exists — it must play flat
    // (no override), not carry a stale curve.
    await settings.setOverride(AUDIO_EQ_PRESET_ID, { kind: 'album', id: 10 }, 'p1')

    const h = makeBinding(settings, libraryByTrack({ 1: { albumId: 10, artistId: null } }))
    h.nowPlaying.value = { id: 1 } as Track
    await settle()

    expect(h.last()).toBeNull()
  })

  it('does not push again for the next track of the same album', async () => {
    const { settings } = settingsStoreFixture()
    await settings.set(AUDIO_EQ_PRESETS.key, [loud])
    await settings.setOverride(AUDIO_EQ_PRESET_ID, { kind: 'album', id: 10 }, 'p1')
    const h = makeBinding(
      settings,
      libraryByTrack({ 1: { albumId: 10, artistId: null }, 2: { albumId: 10, artistId: null } })
    )
    h.nowPlaying.value = { id: 1 } as Track
    await settle()
    const pushes = h.overrides.length
    const edited = { ...loudSpec, preampDb: -6 }
    h.live.spec = edited

    h.nowPlaying.value = { id: 2 } as Track
    await settle()

    expect(h.overrides).toHaveLength(pushes)
    expect(h.live.spec).toEqual(edited)
  })

  it('keeps an unsaved edit for when its preset next plays, and never on another', async () => {
    const soft: EqualizerPreset = { id: 'p2', name: 'Soft', spec: { ...loudSpec, preampDb: -12 } }
    const { settings } = settingsStoreFixture()
    await settings.set(AUDIO_EQ_PRESETS.key, [loud, soft])
    await settings.setOverride(AUDIO_EQ_PRESET_ID, { kind: 'album', id: 10 }, 'p1')
    await settings.setOverride(AUDIO_EQ_PRESET_ID, { kind: 'album', id: 20 }, 'p2')
    const h = makeBinding(
      settings,
      libraryByTrack({
        1: { albumId: 10, artistId: null },
        2: { albumId: 20, artistId: null },
        3: { albumId: 30, artistId: null }
      })
    )
    const play = async (id: number): Promise<void> => {
      h.nowPlaying.value = { id } as Track
      await settle()
    }
    await play(1)
    const edited = { ...loudSpec, preampDb: -6 }
    h.live.spec = edited

    await play(2)
    expect(h.live.spec).toEqual(soft.spec)
    await play(3)
    expect(h.live.spec).toBeNull()
    await play(1)
    expect(h.live.spec).toEqual(edited)
    expect(h.binding.currentPresetId.value).toBe('p1')
    // The preset itself was not saved, so it has not changed.
    expect(settings.get<EqualizerPreset[]>(AUDIO_EQ_PRESETS.key)[0]).toEqual(loud)

    // Once it is saved there is nothing left to keep.
    await settings.set(AUDIO_EQ_PRESETS.key, [{ ...loud, spec: edited }, soft])
    await settle()
    await play(2)
    await settings.set(AUDIO_EQ_PRESETS.key, [loud, soft])
    await play(1)
    expect(h.live.spec).toEqual(loudSpec)
  })

  it('asks the library nothing about a podcast episode', async () => {
    const { settings } = settingsStoreFixture()
    await settings.set(AUDIO_EQ_PRESETS.key, [loud])
    await settings.setOverride(AUDIO_EQ_PRESET_ID, { kind: 'album', id: 10 }, 'p1')
    const library = libraryByTrack({ 1: { albumId: 10, artistId: null } })
    const trackFacets = vi.spyOn(library, 'trackFacets')
    const h = makeBinding(settings, library)
    h.nowPlaying.value = { id: 1 } as Track
    await settle()
    h.nowPlaying.value = { id: -7 } as Track
    await settle()

    expect(trackFacets.mock.calls).toEqual([[1]])
    expect(h.last()).toBeNull()
  })

  it('drops the last track’s assignment when the next one cannot be looked up', async () => {
    const { settings } = settingsStoreFixture()
    await settings.set(AUDIO_EQ_PRESETS.key, [loud])
    await settings.setOverride(AUDIO_EQ_PRESET_ID, { kind: 'album', id: 10 }, 'p1')
    const library = libraryByTrack({ 1: { albumId: 10, artistId: null } })
    const found = library.trackFacets
    library.trackFacets = async (id) => {
      if (id === 2) throw new Error('unavailable')
      return found(id)
    }
    const h = makeBinding(settings, library)
    h.nowPlaying.value = { id: 1 } as Track
    await settle()
    h.nowPlaying.value = { id: 2 } as Track
    await settle()
    expect(h.last()).toBeNull()
  })
})
