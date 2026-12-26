import type { Migration } from '../migrate'
import { schemaV1 } from './001-schema-v1'
import { indexTrackOrder } from './002-index-track-order'
import { replayGainJobs } from './003-replaygain-jobs'
import { trigramSearch } from './004-trigram-search'
import { podcasts } from './005-podcasts'
import { settings } from './006-settings'
import { crossfadeCascade } from './007-crossfade-cascade'
import { themeKeys } from './008-theme-keys'
import { playHistory } from './009-play-history'
import { trackGenre } from './010-track-genre'
import { artistMbid } from './011-artist-mbid'
import { scrobbleOutbox } from './012-scrobble-outbox'
import { trackGenres } from './013-track-genres'
import { listensLog } from './014-listens-log'
import { favorites } from './015-favorites'
import { quickAccess } from './016-quick-access'
import { podcastAutoDownload } from './017-podcast-auto-download'
import { userTags } from './018-user-tags'
import { trackOverridesGenreYear } from './019-track-overrides-genre-year'
import { genreAliases } from './020-genre-aliases'
import { artworkOverrides } from './021-artwork-overrides'
import { trackGenresAlbum } from './022-track-genres-album'
import { ripArtwork } from './024-rip-artwork'
import { ripSessions } from './023-rip-sessions'
import { trackOverridesAlbumArtist } from './025-track-overrides-album-artist'
import { trackTagOverrides } from './026-track-tag-overrides'
import { indexAlbumYearOrder } from './027-index-album-year-order'
import { trackScanFacts } from './028-track-scan-facts'
import { mcpViews } from './029-mcp-views'
import { agentJournal } from './030-agent-journal'
import { smartPlaylists } from './031-smart-playlists'
import { replayGainForcedJobs } from './032-replaygain-forced-jobs'
import { rootMounts } from './033-root-mounts'
import { entitySettingsCleanup } from './034-entity-settings-cleanup'
import { mcpViewsLiveRows } from './035-mcp-views-live-rows'
import { scrobbleAccounts } from './036-scrobble-accounts'
import { lostTracks } from './037-lost-tracks'
import { replayGainItemTrackIndex } from './038-replaygain-item-track-index'

/**
 * Every migration, in order.
 *
 * Listed explicitly rather than discovered from disk: main is bundled into a
 * single file, so there is no directory to read at runtime. Adding a migration
 * means adding a numbered file and appending it here — `migrate` rejects the
 * registry outright if the versions are not contiguous, so forgetting the second
 * half fails loudly at startup instead of silently skipping the step.
 */
export const MIGRATIONS: readonly Migration[] = [
  schemaV1,
  indexTrackOrder,
  replayGainJobs,
  trigramSearch,
  podcasts,
  settings,
  crossfadeCascade,
  themeKeys,
  playHistory,
  trackGenre,
  artistMbid,
  scrobbleOutbox,
  trackGenres,
  listensLog,
  favorites,
  quickAccess,
  podcastAutoDownload,
  userTags,
  trackOverridesGenreYear,
  genreAliases,
  artworkOverrides,
  trackGenresAlbum,
  ripSessions,
  ripArtwork,
  trackOverridesAlbumArtist,
  trackTagOverrides,
  indexAlbumYearOrder,
  trackScanFacts,
  mcpViews,
  agentJournal,
  smartPlaylists,
  replayGainForcedJobs,
  rootMounts,
  entitySettingsCleanup,
  mcpViewsLiveRows,
  scrobbleAccounts,
  lostTracks,
  replayGainItemTrackIndex
]
