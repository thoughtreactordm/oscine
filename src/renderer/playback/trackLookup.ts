import { MAX_TRACK_PAGE, type GetTracksByIdsQuery, type Track } from '@shared/library'
import {
  MAX_EPISODE_IDS,
  episodeIdFromPlaybackTrackId,
  type Episode,
  type GetEpisodesQuery,
  type Podcast
} from '@shared/podcasts'
import { episodeAsTrack } from './episodeTrack'

/**
 * Resolves playback ids to rows, whichever side of the id space they are on.
 *
 * A queue names what it plays by the id the engine loads, and a podcast episode
 * has a negative one. The library knows nothing of those and refuses a whole
 * request that holds one, so a saved queue with an episode anywhere in it needs
 * the two asked for separately.
 */
export interface TrackLookupDeps {
  getTracksByIds: (query: GetTracksByIdsQuery) => Promise<readonly Track[]>
  getEpisodes: (query: GetEpisodesQuery) => Promise<readonly Episode[]>
  listPodcasts: () => Promise<readonly Podcast[]>
}

export function createTrackLookup(
  deps: TrackLookupDeps
): (query: GetTracksByIdsQuery) => Promise<readonly Track[]> {
  async function episodes(ids: readonly number[]): Promise<Track[]> {
    if (ids.length === 0) return []
    const [found, shows] = await Promise.all([
      inPages(ids, MAX_EPISODE_IDS, (episodeIds) => deps.getEpisodes({ episodeIds })),
      deps.listPodcasts()
    ])
    const byId = new Map(shows.map((show) => [show.id, show]))
    return found.flatMap((episode) => {
      const show = byId.get(episode.podcastId)
      // Only what is on disk: the engine plays nothing else, and an episode
      // whose download has been cleared is as gone from a queue as a deleted
      // file is.
      return show && episode.downloadStatus === 'ready' ? [episodeAsTrack(episode, show)] : []
    })
  }

  return async ({ ids }) => {
    const trackIds = ids.filter((id) => id > 0)
    const episodeIds = ids.flatMap((id) => episodeIdFromPlaybackTrackId(id) ?? [])
    const [tracks, casts] = await Promise.all([
      inPages(trackIds, MAX_TRACK_PAGE, (page) => deps.getTracksByIds({ ids: page })),
      episodes(episodeIds)
    ])
    if (casts.length === 0) return tracks

    const byId = new Map([...tracks, ...casts].map((row) => [row.id, row]))
    return ids.flatMap((id) => byId.get(id) ?? [])
  }
}

/** Main caps each request, and a saved list can be longer than one of them. */
async function inPages<T>(
  ids: readonly number[],
  size: number,
  read: (page: number[]) => Promise<readonly T[]>
): Promise<T[]> {
  const rows: T[] = []
  for (let at = 0; at < ids.length; at += size) {
    rows.push(...(await read(ids.slice(at, at + size))))
  }
  return rows
}
