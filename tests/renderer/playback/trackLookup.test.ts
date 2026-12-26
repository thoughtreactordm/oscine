import { describe, expect, it, vi } from 'vitest'
import { createTrackLookup } from '../../../src/renderer/playback/trackLookup'
import { MAX_TRACK_PAGE, type Track } from '../../../src/shared/library'
import type { Episode, EpisodeDownloadStatus, Podcast } from '../../../src/shared/podcasts'

const show = { id: 2, title: 'Sample Show', author: 'Ada' } as Podcast

function episode(id: number, downloadStatus: EpisodeDownloadStatus = 'ready'): Episode {
  return {
    id,
    podcastId: show.id,
    title: `Episode ${id}`,
    durationMs: 90_000,
    pubDate: null,
    downloadStatus
  } as Episode
}

function lookup(episodes: readonly Episode[]) {
  const deps = {
    getTracksByIds: vi.fn(async ({ ids }: { ids: number[] }) => {
      // What main does with one: the whole request is refused.
      if (ids.some((id) => id <= 0)) throw new Error('ids entry must be a positive integer.')
      return ids.map((id) => ({ id }) as Track)
    }),
    getEpisodes: vi.fn(async ({ episodeIds }: { episodeIds: number[] }) =>
      episodes.filter((one) => episodeIds.includes(one.id))
    ),
    listPodcasts: vi.fn(async () => [show])
  }
  return { ...deps, find: createTrackLookup(deps) }
}

describe('createTrackLookup', () => {
  it('resolves episodes and tracks in one request, in the order asked for', async () => {
    const h = lookup([episode(7), episode(8)])
    const rows = await h.find({ ids: [-8, 3, -7] })

    expect(rows.map((row) => row.id)).toEqual([-8, 3, -7])
    expect(rows[0]).toMatchObject({ title: 'Episode 8', artist: 'Ada', album: 'Sample Show' })
  })

  it('leaves out an episode that is gone or no longer downloaded', async () => {
    const h = lookup([episode(7), episode(8, 'remote')])
    expect((await h.find({ ids: [-7, -8, -9] })).map((row) => row.id)).toEqual([-7])
  })

  it('asks the podcast side nothing about a library request', async () => {
    const h = lookup([])
    await h.find({ ids: [1, 2] })
    expect(h.getEpisodes).not.toHaveBeenCalled()
    expect(h.listPodcasts).not.toHaveBeenCalled()
  })

  it('splits a request longer than main accepts', async () => {
    const h = lookup([])
    const ids = Array.from({ length: MAX_TRACK_PAGE + 5 }, (_, index) => index + 1)
    expect((await h.find({ ids })).map((row) => row.id)).toEqual(ids)
    expect(h.getTracksByIds).toHaveBeenCalledTimes(2)
  })
})
