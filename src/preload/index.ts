import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { IpcResult } from '@shared/errors'
import type { AgentAccessStatus } from '@shared/agentAccess'
import type { LibraryChanged } from '@shared/libraryChanges'
import type { TrayCommand, TrayNowPlaying } from '@shared/tray'
import type {
  IpcChannel,
  IpcEventChannel,
  IpcEventPayload,
  IpcRequest,
  IpcResponse
} from '@shared/ipc'
import type {
  ListFacetIdsQuery,
  ListFacetsQuery,
  ListTagFacetsQuery,
  ListTrackGroupsQuery,
  GetTracksByIdsQuery,
  ListTrackIdsQuery,
  ListTracksQuery,
  LibraryNotice,
  OrderTrackIdsQuery,
  ReplayGainJobProgress,
  ReplayGainStartRequest,
  ScanProgress
} from '@shared/library'
import type { DiscoverRecipeId } from '@shared/discover'
import type {
  AddTracksToPlaylistRequest,
  ExportPlaylistRequest,
  ListPlaylistEntriesQuery,
  ListPlaylistEntryGroupsQuery,
  ListPlaylistEntryIdsQuery,
  ClearPlaylistExclusionsRequest,
  MovePlaylistEntriesRequest,
  PlaylistKind,
  RemovePlaylistEntriesRequest
} from '@shared/playlists'
import type {
  ListFavoriteArtistsQuery,
  ListFavoriteIdsQuery,
  ListFavoritePlaylistsQuery,
  ListFavoritesQuery
} from '@shared/favorites'
import type { RecordListenRequest } from '@shared/listens'
import type { PresenceSignal } from '@shared/presence'
import type { StatsOverTimeQuery, StatsQuery, StatsSummaryQuery } from '@shared/stats'
import type { NetScope } from '@shared/net'
import type { ScrobbleTargetId, ScrobbleTargetStatus } from '@shared/scrobble'
import type {
  BrowsePodcastCategoryQuery,
  EpisodeDownloadProgress,
  ListEpisodesQuery,
  GetEpisodesQuery,
  ListRecentEpisodesQuery,
  SearchPodcastCatalogQuery
} from '@shared/podcasts'
import type {
  GetSettingOverridesRequest,
  ImportSettingsProfileRequest,
  ListSettingAssignmentsRequest,
  ResetSettingsRequest,
  SetSettingRequest,
  SettingsChange
} from '@shared/settings'
import type { SearchQuery } from '@shared/search'
import type { WritebackProgress, WritebackSelection } from '@shared/tagWriteback'
import type { RipProgress, RipRequest, RipResumeRequest } from '@shared/cdrip'
import type { OverrideField, OverridePatch } from '@shared/overrides'
import type { TagFieldKey, TagFieldPatch } from '@shared/tagFields'
import type { UpdateStatus } from '@shared/update'
import type { NoctaliaStatus, NoctaliaVersion } from '@shared/theme'

/**
 * The entire main/renderer seam.
 *
 * `request` and `subscribe` below are module-private and stay that way.
 * Exposing a generic `invoke(channel, ...args)` would hand the renderer every
 * channel main will ever register, including ones added years from now by
 * someone who never read this file. Only the named operations in `api` are
 * published.
 *
 * Note that these return the `IpcResult` envelope rather than throwing on
 * failure. That is deliberate, and was measured rather than assumed: an error
 * thrown inside a `contextBridge` function is flattened as it crosses into the
 * main world — the subclass and every custom property are stripped, leaving a
 * plain `Error` with only `message`. The renderer would have been left
 * string-matching messages to tell "no such track" from "disk unreadable".
 * Data survives the crossing intact, so the envelope crosses and
 * `src/renderer/ipc.ts` rebuilds a real `OscineError` on the far side.
 */

function request<C extends IpcChannel>(
  channel: C,
  payload: IpcRequest<C>
): Promise<IpcResult<IpcResponse<C>>> {
  return ipcRenderer.invoke(channel, payload) as Promise<IpcResult<IpcResponse<C>>>
}

/** Returns an unsubscribe function; callers must call it on unmount. */
function subscribe<E extends IpcEventChannel>(
  channel: E,
  listener: (payload: IpcEventPayload<E>) => void
): () => void {
  const wrapped = (_event: IpcRendererEvent, payload: IpcEventPayload<E>): void => {
    listener(payload)
  }
  ipcRenderer.on(channel, wrapped)
  return () => {
    ipcRenderer.off(channel, wrapped)
  }
}

const api = {
  /**
   * The host OS, for the settings rows that only mean something on one. Not a
   * capability check — main still refuses what the platform cannot do.
   */
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node
  },
  windowControls: {
    minimize: () => request('window.minimize', null),
    toggleMaximize: () => request('window.toggleMaximize', null),
    isMaximized: () => request('window.isMaximized', null),
    close: () => request('window.close', null),
    setFullScreen: (on: boolean) => request('window.setFullScreen', { on }),
    isFullScreen: () => request('window.isFullScreen', null),
    tilingWindowManager: () => request('window.tilingWindowManager', null),
    onMaximizedChange: (listener: (maximized: boolean) => void) =>
      subscribe('window.maximizedChange', listener),
    onFullScreenChange: (listener: (fullscreen: boolean) => void) =>
      subscribe('window.fullScreenChange', listener)
  },
  appInfo: {
    /** The running application version, for the About dialog. */
    getVersion: () => request('app.getVersion', null),
    /** GPU compositing / WebGL capability for Auto visual effects (Wave 1). */
    getGpuCapability: () => request('app.getGpuCapability', null),
    /** Opens an http/https link in the system browser; main refuses the rest. */
    openExternal: (url: string) => request('app.openExternal', { url }),
    quit: () => request('app.quit', null)
  },
  /** The system tray (main) and the renderer, which owns playback and routing. */
  tray: {
    setNowPlaying: (state: TrayNowPlaying) => request('tray.nowPlaying', state),
    onCommand: (listener: (command: TrayCommand) => void) => subscribe('tray.command', listener)
  },
  /**
   * In-app updates — **W6-6**. Manual check-and-install; the renderer never
   * sees a download URL or a filesystem path.
   */
  update: {
    status: () => request('update.status', null),
    check: () => request('update.check', null),
    download: () => request('update.download', null),
    install: () => request('update.install', null),
    onChanged: (listener: (status: UpdateStatus) => void) => subscribe('update.changed', listener)
  },
  library: {
    /** Opens a native folder picker in main. Resolves `null` if cancelled. */
    addRoot: () => request('library.addRoot', null),
    listRoots: () => request('library.listRoots', null),
    scanRoot: (rootId: number) => request('library.scanRoot', { rootId }),
    /** Forgets a folder and answers with the roots left. Never touches disk. */
    removeRoot: (rootId: number) => request('library.removeRoot', { rootId }),
    listArtists: (query: ListFacetsQuery) => request('library.listArtists', query),
    listAlbums: (query: ListFacetsQuery) => request('library.listAlbums', query),
    /** The unified genre/tag browse vocabulary under the current predicate (W15-5). */
    listTagFacets: (query: ListTagFacetsQuery) => request('library.listTagFacets', query),
    /** The same two windows, ids only — for range selection and pruning. */
    listArtistIds: (query: ListFacetIdsQuery) => request('library.listArtistIds', query),
    listAlbumIds: (query: ListFacetIdsQuery) => request('library.listAlbumIds', query),
    /** The Quick Menu's Recent Additions — albums by arrival, newest first (D25/D26). */
    recentlyAddedAlbums: (limit: number) => request('library.recentlyAddedAlbums', { limit }),
    listTracks: (query: ListTracksQuery) => request('library.listTracks', query),
    /** The same window as `listTracks`, ids only — for range selection. */
    listTrackIds: (query: ListTrackIdsQuery) => request('library.listTrackIds', query),
    listTrackGroups: (query: ListTrackGroupsQuery) => request('library.listTrackGroups', query),
    /** Orders an arbitrary id set the way the track list would. */
    orderTrackIds: (query: OrderTrackIdsQuery) => request('library.orderTrackIds', query),
    /** Display rows for an id list the caller already ordered. */
    getTracksByIds: (query: GetTracksByIdsQuery) => request('library.getTracksByIds', query),
    /** Catalog and neighbourhood relations for one track. Local index only. */
    getRelated: (trackId: number) => request('library.getRelated', { trackId }),
    /** The album and album-artist a track sits in — the Tags pane's batch scope. */
    trackFacets: (trackId: number) => request('library.trackFacets', { trackId }),
    /** Metadata-only lookup for the audio admission guard. */
    getTrackAudioMetadata: (trackId: number) =>
      request('library.getTrackAudioMetadata', { trackId }),
    /** On-demand format block for the signal readout. Re-parsed, not indexed. */
    getTrackFormatDetail: (trackId: number) => request('library.getTrackFormatDetail', { trackId }),
    /** Resolved lyrics for one track — sidecar, then embedded tags. Resolution stays in main. */
    getLyrics: (trackId: number) => request('lyrics.get', { trackId }),
    /** Opaque `oscine://` URL for the track's bytes. Never a filesystem path. */
    getTrackFileUrl: (trackId: number) => request('library.getTrackFileUrl', { trackId }),
    startReplayGain: (scope?: ReplayGainStartRequest) =>
      request('library.startReplayGain', scope ?? null),
    getReplayGainJob: () => request('library.getReplayGainJob', null),
    getReplayGainSummary: () => request('library.getReplayGainSummary', null),
    cancelReplayGain: (jobId: number) => request('library.cancelReplayGain', { jobId }),
    resumeReplayGain: (jobId: number) => request('library.resumeReplayGain', { jobId }),
    stageComputedReplayGain: (albumIds?: number[]) =>
      request('library.stageComputedReplayGain', albumIds === undefined ? {} : { albumIds }),
    onScanProgress: (listener: (progress: ScanProgress) => void) =>
      subscribe('library.scanProgress', listener),
    onNotice: (listener: (notice: LibraryNotice) => void) => subscribe('library.notice', listener),
    onReplayGainProgress: (listener: (progress: ReplayGainJobProgress) => void) =>
      subscribe('library.replayGainProgress', listener),
    /** Playlists, corrections or user tags changed under the renderer (D36.9). */
    onChanged: (listener: (event: LibraryChanged) => void) => subscribe('library.changed', listener)
  },
  /**
   * Track-metadata editing — **W16 (editor)**. Records corrections in
   * `track_overrides` and materialises them into the live rows; never a file.
   */
  overrides: {
    /** The editor's prefill for a set of tracks. */
    getEditState: (trackIds: readonly number[]) =>
      request('overrides.getEditState', { trackIds: [...trackIds] }),
    /** Apply a metadata edit to a batch. */
    set: (trackIds: readonly number[], patch: OverridePatch) =>
      request('overrides.set', { trackIds: [...trackIds], patch }),
    /** Revert the named fields on a batch to what the files hold. */
    clear: (trackIds: readonly number[], fields: readonly OverrideField[]) =>
      request('overrides.clear', { trackIds: [...trackIds], fields: [...fields] }),
    /** Discard every pending edit on a set of tracks — revert them to their files. */
    discard: (trackIds: readonly number[]) =>
      request('overrides.discard', { trackIds: [...trackIds] })
  },
  /**
   * Generic tag editing — **W16-15**. Records corrections in
   * `track_tag_overrides` only; nothing in the browse moves and no file is touched.
   */
  tagOverrides: {
    /** Apply a generic edit to a batch: a value sets a field, `null` clears it. */
    set: (trackIds: readonly number[], patch: TagFieldPatch) =>
      request('tagOverrides.set', { trackIds: [...trackIds], patch }),
    /** Drop the named generic corrections on a batch — back to the files. */
    revert: (trackIds: readonly number[], fields: readonly TagFieldKey[]) =>
      request('tagOverrides.revert', { trackIds: [...trackIds], fields: [...fields] }),
    /** The generic fields' prefill, read fresh from each file — bounded, ask lazily. */
    getEditState: (trackIds: readonly number[]) =>
      request('tagOverrides.getEditState', { trackIds: [...trackIds] })
  },
  /**
   * Staged tag write-back review — **W16-6**, and the one place in this bridge
   * that flushes corrections to disk. It cannot name a file: the scope in and the
   * report out are track ids and typed codes, never a path, so there is no
   * careful version of this that leaks one.
   */
  tagWriteback: {
    /** The pending writes worth reviewing for a set of tracks — changed only. */
    preview: (trackIds: readonly number[]) =>
      request('tagWriteback.preview', { trackIds: [...trackIds] }),
    /** Every track with an unwritten correction — the review's default set. */
    pending: () => request('tagWriteback.pending', null),
    /** Flush the reviewed batch; live progress arrives on `onApplyProgress`. */
    apply: (selections: readonly WritebackSelection[]) =>
      request('tagWriteback.apply', { selections: [...selections] }),
    /** Stop the running flush between files. Resolves the in-flight apply cancelled. */
    cancelApply: () => request('tagWriteback.cancelApply', null),
    /** Returns an unsubscribe function. Call it on unmount. */
    onApplyProgress: (listener: (progress: WritebackProgress) => void) =>
      subscribe('tagWriteback.applyProgress', listener)
  },
  /**
   * CD rip — **W18-5**. Drive list and TOC for the Tools pane, plus the session
   * that turns a confirmed selection into files. Progress is coalesced in main;
   * cancel is observed between sector chunks.
   */
  cdrip: {
    listDrives: () => request('cdrip.listDrives', null),
    readToc: (driveId: string) => request('cdrip.readToc', { driveId }),
    lookup: (driveId: string) => request('cdrip.lookup', { driveId }),
    validateDestination: (absDir: string) => request('cdrip.validateDestination', { absDir }),
    pickArtwork: () => request('cdrip.pickArtwork', null),
    proposeArtwork: (releaseMbid: string | null) =>
      request('cdrip.proposeArtwork', { releaseMbid }),
    pickDestination: () => request('cdrip.pickDestination', null),
    start: (ripRequest: RipRequest) => request('cdrip.start', ripRequest),
    cancel: () => request('cdrip.cancel', null),
    unfinishedSession: () => request('cdrip.unfinished', null),
    resume: (resumeRequest: RipResumeRequest) => request('cdrip.resume', resumeRequest),
    dismissSession: (sessionId: number) => request('cdrip.dismiss', { sessionId }),
    onProgress: (listener: (progress: RipProgress) => void) => subscribe('cdrip.progress', listener)
  },
  /**
   * Cover ingest — **W16-10**. Bytes travel renderer→main only: `setFromBytes`
   * ships a dropped/pasted image one way, and nothing here ever returns bytes —
   * the answer is a reference the renderer re-addresses through `oscine://`.
   */
  artwork: {
    /** Open the OS image picker in main and set the chosen cover on a batch. */
    setFromDialog: (trackIds: readonly number[]) =>
      request('artwork.setFromDialog', { trackIds: [...trackIds] }),
    /** Ship a dropped/pasted image's bytes one way to main and set it on a batch. */
    setFromBytes: (trackIds: readonly number[], bytes: Uint8Array, mime: string) =>
      request('artwork.setFromBytes', { trackIds: [...trackIds], bytes, mime }),
    /** Set the tri-state clear (cover removed on flush) on a batch. */
    clear: (trackIds: readonly number[]) => request('artwork.clear', { trackIds: [...trackIds] }),
    /** Drop the override on a batch — back to the file's own cover. */
    revert: (trackIds: readonly number[]) => request('artwork.revert', { trackIds: [...trackIds] }),
    /** Search the network for album covers — **W7-17**. Returns references, never bytes. */
    searchCovers: (artist: string, album: string) =>
      request('artwork.searchCovers', { artist, album }),
    /** Apply a picked network cover to a batch — main fetches the bytes and stores the override. */
    applyRemoteCover: (trackIds: readonly number[], url: string) =>
      request('artwork.applyRemoteCover', { trackIds: [...trackIds], url })
  },
  history: {
    /** One play, at the moment the transport committed to it. Main stamps the time. */
    record: (trackId: number) => request('history.record', { trackId }),
    /** The trail, most recent first. Bounded by `PLAY_HISTORY_CAP`. */
    list: (limit: number) => request('history.list', { limit }),
    clear: () => request('history.clear', null)
  },
  listens: {
    /** One listen, at departure, once it has crossed the threshold. */
    record: (entry: RecordListenRequest) => request('listens.record', entry),
    /** Answers `onFlushRequested`, whether or not there was anything to write. */
    flushed: () => request('listens.flushed', null),
    /** Returns an unsubscribe function. Call it on unmount. */
    onFlushRequested: (listener: () => void) =>
      subscribe('listens.flushRequested', () => {
        listener()
      })
  },
  presence: {
    /**
     * Push one now-playing signal to main for Discord presence — **W20-1**.
     *
     * Fire-and-forget: the renderer emitter debounces to transitions plus a
     * heartbeat and never awaits the result. `track: null` clears presence.
     */
    update: (signal: PresenceSignal) => request('presence.update', signal)
  },
  stats: {
    /**
     * Recomputes `play_count` and `last_played_at` from the log, for every track.
     *
     * The repair, offered on demand. Main runs the same thing itself after a
     * migration that moved `listens`.
     */
    rebuildCounters: () => request('stats.rebuildCounters', null),
    /** One ranking: a range, a dimension, an order, a page. Four dimensions, one call. */
    query: (query: StatsQuery) => request('stats.query', query),
    /** The headline numbers over the same range — the whole log, or one group. */
    summary: (query: StatsSummaryQuery) => request('stats.summary', query),
    /** Listening over time — every bucket in range, including the empty ones. */
    overTime: (query: StatsOverTimeQuery) => request('stats.overTime', query)
  },
  favorites: {
    /** Flips one track's heart. Answers with the state that resulted, never a guess. */
    toggle: (trackId: number) => request('favorites.toggle', { trackId }),
    /**
     * Which of these track ids are favorited.
     *
     * For ids that did not arrive on a `Track`. Anything holding a display row
     * already has `favorite` on it — resolved with the page, which is the whole
     * point — and must not ask this instead.
     */
    state: (trackIds: readonly number[]) => request('favorites.state', { trackIds }),
    /** The favorites, newest-hearted first. Paged like every other list. */
    list: (query: ListFavoritesQuery) => request('favorites.list', query),
    /** The same window, ids only — a Shift-range, or the whole collection to play. */
    listIds: (query: ListFavoriteIdsQuery) => request('favorites.listIds', query),
    /** The playing artist's favorites, seeded by track. Local, and bounded not paged. */
    byArtist: (trackId: number) => request('favorites.byArtist', { trackId }),
    /** Un-favorites a batch. Not a bulk `toggle`: it says which direction it goes. */
    remove: (trackIds: readonly number[]) => request('favorites.remove', { trackIds }),
    /** Flips a playlist's star. Answers with the favorited subset of the id it touched — D24. */
    togglePlaylist: (playlistId: number) => request('favorites.togglePlaylist', { playlistId }),
    /** Which of these playlists are starred — a list hydrates its stars from one read. */
    playlistState: (playlistIds: readonly number[]) =>
      request('favorites.playlistState', { playlistIds }),
    /** The artist star, mirroring `togglePlaylist` — D24. */
    toggleArtist: (artistId: number) => request('favorites.toggleArtist', { artistId }),
    /** Which of these artists are starred — the batch hydrate for an artist surface. */
    artistState: (artistIds: readonly number[]) => request('favorites.artistState', { artistIds }),
    /** The Quick Menu's Favorite Playlists — starred playlists, newest first, capped (D26). */
    listPlaylists: (query: ListFavoritePlaylistsQuery) => request('favorites.listPlaylists', query),
    /** The Quick Menu's Favorite Artists — the real starred artists, capped (D26). */
    listArtists: (query: ListFavoriteArtistsQuery) => request('favorites.listArtists', query)
  },
  tags: {
    /** The tag vocabulary with a live per-tag count — the browse column's whole content. */
    list: () => request('tags.list', null),
    /** One track's two vocabularies, file genres and user tags kept apart. */
    forTrack: (trackId: number) => request('tags.forTrack', { trackId }),
    /** The two vocabularies for a batch of tracks — the Genre/Tags column's read (W15-5). */
    forTracks: (trackIds: readonly number[]) => request('tags.forTracks', { trackIds }),
    /** An artist's tags as coverage over its catalogue, carried/total. */
    forArtist: (artistId: number) => request('tags.forArtist', { artistId }),
    /** Applies one label to a batch, coining it if new. Answers with the vocabulary row. */
    add: (trackIds: readonly number[], label: string) => request('tags.add', { trackIds, label }),
    /** Removes one tag from a batch; prunes it if that emptied it. */
    remove: (trackIds: readonly number[], tagId: number) =>
      request('tags.remove', { trackIds, tagId }),
    /** Re-spells one tag — correction, rename, or merge. Answers with the surviving row. */
    rename: (tagId: number, label: string) => request('tags.rename', { tagId, label }),
    /** Tags the operator might want. Empty until the MusicBrainz card lands. */
    suggest: (trackId: number) => request('tags.suggest', { trackId })
  },
  playlists: {
    /** Every playlist, in tab order. */
    list: () => request('playlists.list', null),
    create: (name: string) => request('playlists.create', { name }),
    rename: (playlistId: number, name: string) => request('playlists.rename', { playlistId, name }),
    /** Cascades to the playlist's entries. The tracks themselves are untouched. */
    delete: (playlistId: number) => request('playlists.delete', { playlistId }),
    reorder: (playlistId: number, toIndex: number) =>
      request('playlists.reorder', { playlistId, toIndex }),
    listEntries: (query: ListPlaylistEntriesQuery) => request('playlists.listEntries', query),
    /** The same window, ids only — for range selection in the contents pane. */
    listEntryIds: (query: ListPlaylistEntryIdsQuery) => request('playlists.listEntryIds', query),
    /** The album runs of a playlist, for the contents pane's headers. */
    listEntryGroups: (query: ListPlaylistEntryGroupsQuery) =>
      request('playlists.listEntryGroups', query),
    /** A whole multi-selection in one call, however large. */
    addTracks: (payload: AddTracksToPlaylistRequest) => request('playlists.addTracks', payload),
    moveEntries: (payload: MovePlaylistEntriesRequest) => request('playlists.moveEntries', payload),
    removeEntries: (payload: RemovePlaylistEntriesRequest) =>
      request('playlists.removeEntries', payload),
    /** Make smart / Make static (D36.8). */
    setKind: (playlistId: number, kind: PlaylistKind) =>
      request('playlists.setKind', { playlistId, kind }),
    setBrief: (playlistId: number, brief: string | null) =>
      request('playlists.setBrief', { playlistId, brief }),
    listExclusions: (playlistId: number) => request('playlists.listExclusions', { playlistId }),
    /** Omitting `trackIds` clears every exclusion. */
    clearExclusions: (payload: ClearPlaylistExclusionsRequest) =>
      request('playlists.clearExclusions', payload),
    /** Opens a native save dialog in main. Resolves `null` if cancelled. */
    /** Save as playlist: a new static copy of the playlist's current entries. */
    saveSnapshot: (playlistId: number) => request('playlists.saveSnapshot', { playlistId }),
    exportM3u8: (payload: ExportPlaylistRequest) => request('playlists.exportM3u8', payload)
  },
  /**
   * Music Discover — named local recipes, nothing fetched (**D20**).
   *
   * Distinct from `podcasts.recommend`, which reaches Apple. Playing a card is
   * not a channel; the pane already has the ids.
   */
  discover: {
    /** Today's shelves. The clock is main's. */
    shelves: () => request('discover.shelves', null),
    /** Snapshot one shelf from the last `shelves` result as a playlist. */
    saveShelf: (recipeId: DiscoverRecipeId) => request('discover.saveShelf', { recipeId })
  },
  search: {
    /**
     * One blended, grouped, ranked pass over every local entity type — the
     * command palette's data side (D23). The renderer parses the prefix into a
     * `SearchMode` before it gets here; main never sees `action` or `setting`.
     * Local only: subscribed shows match against the `podcasts` table, and
     * Apple's catalogue stays behind `podcasts.searchCatalog`.
     */
    query: (query: SearchQuery) => request('search.query', query)
  },
  podcasts: {
    list: () => request('podcasts.list', null),
    get: (podcastId: number) => request('podcasts.get', { podcastId }),
    subscribe: (feedUrl: string) => request('podcasts.subscribe', { feedUrl }),
    unsubscribe: (podcastId: number) => request('podcasts.unsubscribe', { podcastId }),
    refresh: (podcastId: number) => request('podcasts.refresh', { podcastId }),
    refreshAll: () => request('podcasts.refreshAll', null),
    listEpisodes: (query: ListEpisodesQuery) => request('podcasts.listEpisodes', query),
    listRecent: (query: ListRecentEpisodesQuery) => request('podcasts.listRecent', query),
    getEpisodes: (query: GetEpisodesQuery) => request('podcasts.getEpisodes', query),
    downloadEpisode: (episodeId: number) => request('podcasts.downloadEpisode', { episodeId }),
    cancelDownload: (episodeId: number) => request('podcasts.cancelDownload', { episodeId }),
    deleteDownload: (episodeId: number) => request('podcasts.deleteDownload', { episodeId }),
    clearDownloads: (podcastId: number) => request('podcasts.clearDownloads', { podcastId }),
    setPlayed: (episodeId: number, played: boolean) =>
      request('podcasts.setPlayed', { episodeId, played }),
    setAutoDownload: (podcastId: number, enabled: boolean) =>
      request('podcasts.setAutoDownload', { podcastId, enabled }),
    setKeepLast: (podcastId: number, keepLast: number) =>
      request('podcasts.setKeepLast', { podcastId, keepLast }),
    importOpml: (xml: string) => request('podcasts.importOpml', { xml }),
    getEpisodeFileUrl: (episodeId: number) => request('podcasts.getEpisodeFileUrl', { episodeId }),
    getEpisodeAudioMetadata: (episodeId: number) =>
      request('podcasts.getEpisodeAudioMetadata', { episodeId }),
    searchCatalog: (query: SearchPodcastCatalogQuery) => request('podcasts.searchCatalog', query),
    recommend: () => request('podcasts.recommend', null),
    browseCategory: (query: BrowsePodcastCategoryQuery) =>
      request('podcasts.browseCategory', query),
    onDownloadProgress: (listener: (progress: EpisodeDownloadProgress) => void) =>
      subscribe('podcasts.downloadProgress', listener)
  },
  settings: {
    /** Every durable key resolved, with whatever did not survive the load. */
    getAll: () => request('settings.getAll', null),
    /** Revalidated in main; the response carries what was actually stored. */
    /** One entity's override rows, for a renderer resolving its own cascade. */
    getOverrides: (payload: GetSettingOverridesRequest) =>
      request('settings.getOverrides', payload),
    /** Every entity that overrides one key, across all scopes — the inverse read. */
    listAssignments: (payload: ListSettingAssignmentsRequest) =>
      request('settings.listAssignments', payload),
    set: (payload: SetSettingRequest) => request('settings.set', payload),
    /** One key, one category, or every durable key. */
    reset: (payload: ResetSettingsRequest) => request('settings.reset', payload),
    /** Save dialog, then the portable keys as JSON. `null` when cancelled. */
    exportProfile: () => request('settings.exportProfile', null),
    /** Open dialog, then a parsed profile. Nothing is applied. */
    readProfile: () => request('settings.readProfile', null),
    /** Applies one, and answers with the plan main actually carried out. */
    importProfile: (payload: ImportSettingsProfileRequest) =>
      request('settings.importProfile', payload),
    onChanged: (listener: (changes: SettingsChange[]) => void) =>
      subscribe('settings.changed', listener)
  },
  theme: {
    /** Save dialog, then the theme in force as an `.osctheme`. `null` if cancelled. */
    export: (name: string) => request('theme.export', { name }),
    /** The parsed `.osctheme` files in the themes folder, for the picker. */
    listInstalled: () => request('theme.listInstalled', null),
    /** Save the theme in force into the themes folder. `null` if there is nothing to keep. */
    keepCurrent: () => request('theme.keepCurrent', null),
    /** Open dialog, then copy the chosen file into the themes folder. */
    import: () => request('theme.import', null),
    /** Reveal the themes folder in the OS file manager. */
    revealFolder: () => request('theme.revealFolder', null),
    /** Linux desktop colours: where sync stands, and the last valid palette. */
    noctaliaStatus: () => request('theme.noctaliaStatus', null),
    noctaliaRetry: () => request('theme.noctaliaRetry', null),
    /** Install the template into Noctalia's configuration — only ever on request. */
    noctaliaSetup: (version: NoctaliaVersion) => request('theme.noctaliaSetup', { version }),
    onNoctaliaChanged: (listener: (status: NoctaliaStatus) => void) =>
      subscribe('theme.noctaliaChanged', listener)
  },
  net: {
    /**
     * Abandon main's in-flight and queued work for a scope.
     *
     * There is deliberately nothing here that *starts* a request. D14 puts
     * fetching in main, and the renderer's whole half of that contract is
     * saying when it has stopped caring — see `net.cancelScope` in `ipc.ts`.
     */
    cancelScope: (scope: NetScope) => request('net.cancelScope', { scope })
  },
  /**
   * Scrobbling accounts — **D19**, and a deliberately tiny surface.
   *
   * Five calls, and not one of them can return a credential. The session key is
   * sealed in a main-process file and read only by the target that signs with
   * it; the renderer's entire view is a username, a boolean, a count and a
   * sentence. That is not a convention this bridge follows carefully — it is the
   * shape of the channels in `ipc.ts`, so there is no careful version of this
   * file that could leak one.
   *
   * There is also nothing here that *sends* a scrobble. Enqueueing happens in
   * main off the listen commit (W11-5), which is what keeps a scrobble a
   * consequence of having listened rather than something a renderer can assert.
   * `retry` is the nearest thing and is still not it: it wakes the worker that
   * reads the durable queue, and a queue with nothing in it answers instantly.
   */
  scrobble: {
    /** Every target this build knows, connected or not, with its queue reading. */
    status: () => request('scrobble.status', null),
    /**
     * Start a sign-in and wait for it.
     *
     * An interactive target (Last.fm) resolves only when the operator has
     * finished in their browser, given up, or something failed — minutes,
     * potentially; render a waiting state for the lifetime of the promise and
     * offer `cancelConnect` as the way out. A token target (ListenBrainz) takes
     * the pasted `token` and resolves in one short call.
     */
    connect: (target: ScrobbleTargetId, token?: string) =>
      request('scrobble.connect', token === undefined ? { target } : { target, token }),
    /** Abandon a sign-in in progress. The pending `connect` resolves cancelled. */
    cancelConnect: (target: ScrobbleTargetId) => request('scrobble.cancelConnect', { target }),
    /**
     * Forget the credential. Answers with the status as it now stands.
     *
     * Queued scrobbles for the target survive it — see `scrobble.disconnect`.
     */
    disconnect: (target: ScrobbleTargetId) => request('scrobble.disconnect', { target }),
    /** Drain now. Answers with what the pass left behind. */
    retry: () => request('scrobble.retry', null),
    /** Returns an unsubscribe function. Call it on unmount. */
    onStatusChanged: (listener: (targets: ScrobbleTargetStatus[]) => void) =>
      subscribe('scrobble.statusChanged', listener)
  },
  /**
   * **R5**'s identity surface, and the first thing here that causes a fetch.
   *
   * It is still not the renderer opening a socket: these are requests to main to
   * go and look, which is exactly what D14 puts in main and nowhere else. What
   * the renderer gets back is a resolution — never a URL, never a response body.
   */
  artists: {
    /** Who is playing. `null` when the track carries no artist credit. */
    resolve: (trackId: number) => request('artist.resolve', { trackId }),
    /** The picker's list, fetched because the operator asked to disagree. */
    searchCandidates: (artistId: number) => request('artist.searchCandidates', { artistId }),
    /** The operator's choice. `null` is "none of these", and is durable. */
    setMbid: (artistId: number, mbid: string | null) =>
      request('artist.setMbid', { artistId, mbid }),
    /** Drops the correction; automatic matching resumes immediately. */
    clearMbid: (artistId: number) => request('artist.clearMbid', { artistId }),
    /**
     * The Wikipedia biography, by way of Wikidata.
     *
     * Text, a title and a URL — never the response body, and never markup. The
     * URL is Wikidata's canonical sitelink and exists so the pane can render the
     * link out that CC BY-SA obliges us to.
     */
    biography: (artistId: number) => request('artist.biography', { artistId }),
    /**
     * The MusicBrainz relation graph, already intersected with the library.
     *
     * Names, identifiers and local row ids — never the response body. The
     * intersection happens in main because it needs the `artists` table, which
     * is the same reason the renderer cannot do it: the boundary is where the
     * filesystem stops.
     */
    relations: (artistId: number) => request('artist.relations', { artistId }),
    /**
     * The Commons photograph, by way of Wikidata's image claim.
     *
     * Two `oscine://artwork/…` routes and a credit — never bytes, and never a
     * remote URL to load. The picture is already in the same thumbnail cache
     * album art comes from by the time this resolves, so the renderer loads it
     * from the same privileged scheme and the same handler.
     */
    image: (artistId: number) => request('artist.image', { artistId }),
    /**
     * The artist's outbound links — homepage, Bandcamp, purchase and socials.
     *
     * A list of http/https URLs and their category, never the response body. The
     * renderer opens each through `app.openExternal`, which fixes the scheme; it
     * never loads one into a view of its own, because this app has no in-app view
     * of third-party content.
     */
    links: (artistId: number) => request('artist.links', { artistId })
  },
  agentAccess: {
    /** Local MCP server status (W24-2). Never carries the token. */
    status: () => request('agentAccess.status', null),
    retry: () => request('agentAccess.retry', null),
    /** The bearer token, on explicit request only. */
    revealToken: () => request('agentAccess.revealToken', null),
    regenerateToken: () => request('agentAccess.regenerateToken', null),
    /** How Claude Desktop starts the stdio bridge (W24-10). */
    bridgeLaunch: () => request('agentAccess.bridgeLaunch', null),
    /** Returns an unsubscribe function. Call it on unmount. */
    onChanged: (listener: (status: AgentAccessStatus) => void) =>
      subscribe('agentAccess.changed', listener)
  },
  agentChangesets: {
    /** Recent agent changesets, newest first (W24-6). */
    list: (limit: number) => request('agentChangesets.list', { limit }),
    /** Conflict-aware revert of one changeset. */
    revert: (changesetId: number) => request('agentChangesets.revert', { changesetId }),
    /** Returns an unsubscribe function. Call it on unmount. */
    onChanged: (listener: () => void) => subscribe('agentChangesets.changed', () => listener())
  }
} as const

export type OscineApi = typeof api

contextBridge.exposeInMainWorld('oscine', api)
