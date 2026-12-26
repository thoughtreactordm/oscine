import { describe, expect, it, vi } from 'vitest'
import type { ArtistResolution } from '@shared/artist'
import {
  createArtistIdentityState,
  type ArtistIdentityBridge
} from '../../../src/renderer/stores/artistIdentityState'

/** The picker corrects the artist who is playing, never the one who was. */

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => (resolve = res))
  return { promise, resolve }
}

const artist = (artistId: number, mbid: string | null = null) =>
  ({ artistId, name: `Artist ${artistId}`, status: 'resolved', mbid }) as ArtistResolution

function setup() {
  const bridge = {
    resolve: vi.fn(async (trackId: number): Promise<ArtistResolution | null> =>
      artist(trackId * 10)
    ),
    searchCandidates: vi.fn(async (id: number) => artist(id)),
    setMbid: vi.fn(async (id: number, mbid: string | null) => artist(id, mbid)),
    clearMbid: vi.fn(async (id: number) => artist(id))
  } satisfies ArtistIdentityBridge
  return { bridge, identity: createArtistIdentityState(bridge) }
}

describe('the artist picker during a track change', () => {
  it('does not open on, bring back or correct the previous artist', async () => {
    const { bridge, identity } = setup()
    await identity.load(1)
    const next = deferred<ArtistResolution | null>()
    bridge.resolve.mockReturnValueOnce(next.promise)
    const loading = identity.load(2)

    await identity.openPicker()
    await identity.choose('some-mbid')
    await identity.matchAutomatically()
    expect(identity.pickerOpen.value).toBe(false)
    expect(bridge.searchCandidates).not.toHaveBeenCalled()
    expect(bridge.setMbid).not.toHaveBeenCalled()
    expect(bridge.clearMbid).not.toHaveBeenCalled()

    next.resolve(artist(20))
    await loading
    await identity.openPicker()
    await identity.choose('some-mbid')
    expect(bridge.setMbid).toHaveBeenCalledWith(20, 'some-mbid')
  })

  it('stops the search spinner when the track moves on', async () => {
    const { bridge, identity } = setup()
    await identity.load(1)
    const search = deferred<ArtistResolution>()
    bridge.searchCandidates.mockReturnValueOnce(search.promise)
    const opening = identity.openPicker()
    expect(identity.searching.value).toBe(true)

    await identity.load(2)
    search.resolve(artist(10))
    await opening
    expect(identity.searching.value).toBe(false)
    expect(identity.resolution.value?.artistId).toBe(20)
  })

  it('keeps the last of two choices, whichever answers last', async () => {
    const { bridge, identity } = setup()
    await identity.load(1)
    const slow = deferred<ArtistResolution>()
    bridge.setMbid.mockReturnValueOnce(slow.promise)
    const first = identity.choose('first')
    await identity.choose('second')
    slow.resolve(artist(10, 'first'))
    await first
    expect(identity.resolution.value?.mbid).toBe('second')
  })
})
