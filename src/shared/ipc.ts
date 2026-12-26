import type {
  ArtistResolution,
  ClearArtistMbidRequest,
  ResolveArtistQuery,
  SearchArtistCandidatesRequest,
  SetArtistMbidRequest
} from './artist'
import type { ArtistLinksResult, GetArtistLinksRequest } from './artistLinks'
import type { ArtistRelationsResult, GetArtistRelationsRequest } from './artistRelations'
import type { ArtistBiographyResult, GetArtistBiographyRequest } from './biography'
import type { ArtistImageResult, GetArtistImageRequest } from './artistImage'
import type {
  ArtistFavoriteStateRequest,
  ArtistFavoriteStateResult,
  ArtistFavoritesQuery,
  ArtistFavoritesResult,
  FavoriteState,
  FavoriteStateRequest,
  FavoriteStateResult,
  ListFavoriteArtistsQuery,
  ListFavoriteArtistsResult,
  ListFavoriteIdsQuery,
  ListFavoriteIdsResult,
  ListFavoritePlaylistsQuery,
  ListFavoritePlaylistsResult,
  ListFavoritesQuery,
  ListFavoritesResult,
  PlaylistFavoriteStateRequest,
  PlaylistFavoriteStateResult,
  RemoveFavoritesRequest,
  RemoveFavoritesResult,
  ToggleArtistFavoriteRequest,
  TogglePlaylistFavoriteRequest,
  ToggleFavoriteRequest
} from './favorites'
import type {
  AddTagsRequest,
  ArtistTagsRequest,
  ArtistTagsView,
  ForTracksRequest,
  RemoveTagRequest,
  RemoveTagResult,
  RenameTagRequest,
  SuggestTagsRequest,
  Tag,
  TagSummary,
  TagSuggestion,
  TrackTagsRequest,
  TrackTagsRow,
  TrackTagView
} from './tags'
import type { AlbumCard } from './albums'
import type { SearchQuery, SearchResult } from './search'
import type { ListPlayHistoryQuery, PlayEntry } from './history'
import type { ListenCommit, RecordListenRequest } from './listens'
import type {
  ArtworkVariant,
  GetTracksByIdsQuery,
  LibraryNotice,
  LibraryRoot,
  ListAlbumsResult,
  ListArtistsResult,
  ListFacetIdsQuery,
  ListFacetIdsResult,
  ListFacetsQuery,
  ListTagFacetsQuery,
  ListTrackGroupsQuery,
  ListTrackGroupsResult,
  ListTrackIdsQuery,
  ListTrackIdsResult,
  ListTracksQuery,
  ListTracksResult,
  OrderTrackIdsQuery,
  ReplayGainJobProgress,
  ReplayGainStageResult,
  ReplayGainStartRequest,
  ReplayGainSummary,
  ScanProgress,
  ScanSummary,
  TagFacet,
  Track,
  TrackAudioMetadata,
  TrackFacets,
  TrackFormatDetail
} from './library'
import type { LyricsDocument } from './lyrics'
import type { CancelNetScopeRequest, CancelNetScopeResult, NetResult } from './net'
import type {
  ScrobbleConnection,
  ScrobbleConnectRequest,
  ScrobbleStatusResult,
  ScrobbleTargetRequest,
  ScrobbleTargetStatus
} from './scrobble'
import type { PresenceSignal } from './presence'
import type { RelatedQuery, RelatedResult } from './related'
import type { DiscoverShelvesResult, SaveDiscoverShelfRequest } from './discover'
import type {
  AddTracksToPlaylistRequest,
  ExportPlaylistRequest,
  ListPlaylistEntriesQuery,
  ListPlaylistEntriesResult,
  ListPlaylistEntryGroupsQuery,
  ListPlaylistEntryGroupsResult,
  ListPlaylistEntryIdsQuery,
  ListPlaylistEntryIdsResult,
  MovePlaylistEntriesRequest,
  Playlist,
  PlaylistExclusion,
  PlaylistExportResult,
  RemovePlaylistEntriesRequest,
  ClearPlaylistExclusionsRequest,
  SetPlaylistBriefRequest,
  SetPlaylistKindRequest
} from './playlists'
import type {
  BrowsePodcastCategoryQuery,
  BrowsePodcastCategoryResult,
  Episode,
  EpisodeAudioMetadata,
  EpisodeDownloadProgress,
  ImportOpmlResult,
  ListEpisodesQuery,
  ListEpisodesResult,
  GetEpisodesQuery,
  ListRecentEpisodesQuery,
  ListRecentEpisodesResult,
  Podcast,
  PodcastRecommendResult,
  SearchPodcastCatalogQuery,
  SearchPodcastCatalogResult,
  SubscribePodcastRequest
} from './podcasts'
import type {
  GetAllSettingsResult,
  GetSettingOverridesRequest,
  GetSettingOverridesResult,
  ImportSettingsProfileRequest,
  ListSettingAssignmentsRequest,
  ListSettingAssignmentsResult,
  ResetSettingsRequest,
  SetSettingRequest,
  SettingsChange,
  SettingsImportPlan,
  SettingsProfileExportResult,
  SettingsProfileFile
} from './settings'
import type {
  RebuildCountersResult,
  StatsOverTimeQuery,
  StatsOverTimeResult,
  StatsQuery,
  StatsQueryResult,
  StatsSummary,
  StatsSummaryQuery
} from './stats'
import type {
  PendingWrite,
  WritebackProgress,
  WritebackReport,
  WritebackSelection
} from './tagWriteback'
import type { UpdateStatus } from './update'
import type {
  CdDriveInfo,
  CdToc,
  DiscLookupResult,
  RipDestinationResult,
  RipDismissSessionRequest,
  RipProgress,
  RipReport,
  RipRequest,
  RipResumeOffer,
  RipResumeRequest
} from './cdrip'
import type { OverrideEditState, OverrideField, OverridePatch } from './overrides'
import type { TagFieldEditState, TagFieldKey, TagFieldPatch } from './tagFields'
import type { ArtworkRef, CoverArtCandidate } from './artwork'
import type { InstalledTheme, NoctaliaSetupResult, NoctaliaStatus, NoctaliaVersion } from './theme'
import type { AgentAccessStatus, AgentBridgeLaunch } from './agentAccess'
import type {
  AgentChangesetSummary,
  AgentRevertResult,
  ListAgentChangesetsRequest,
  RevertAgentChangesetRequest
} from './agentChangesets'
import type { LibraryChanged } from './libraryChanges'
import type { TrayCommand, TrayNowPlaying } from './tray'
import type { GpuCapability } from './visualEffects'

/**
 * The single source of truth for the main/renderer seam.
 *
 * Both sides derive their types from the two maps below, so a handler whose
 * shape disagrees with its caller fails at compile time rather than at runtime.
 * Changing a response type here is intended to break both sides at once — that
 * is the point of the file.
 *
 * No Node or Electron imports: the renderer imports this module.
 */

/**
 * Request/response channels, invoked by the renderer and awaited.
 *
 * Use `null` rather than `void` for empty requests: it survives structured
 * cloning unambiguously and keeps the call sites uniform.
 */
export interface IpcContract {
  /** Controls for Oscine's frameless application window. */
  'window.minimize': { request: null; response: null }
  'window.toggleMaximize': { request: null; response: boolean }
  'window.isMaximized': { request: null; response: boolean }
  'window.close': { request: null; response: null }
  /**
   * Enters or leaves OS fullscreen, and answers with the state that took — Zen
   * mode's one reach into the window. Returns the resolved `isFullScreen()`
   * rather than echoing the request so a refusal is visible to the caller.
   */
  'window.setFullScreen': { request: { on: boolean }; response: boolean }
  'window.isFullScreen': { request: null; response: boolean }
  /**
   * The tiling compositor this session runs under (`Hyprland`, `Sway`…), or
   * null. Read from main's environment, which the sandboxed renderer cannot
   * see; the title bar hides its window buttons on one when
   * `interface.windowControls` is Auto (`@shared/windowControls`).
   */
  'window.tilingWindowManager': { request: null; response: string | null }
  /** The running application version, for the About dialog. */
  'app.getVersion': { request: null; response: string }
  /**
   * Whether this machine's GPU path can afford Oscine's full visual look.
   * Main reads `app.getGPUFeatureStatus()`; the renderer resolves Auto against
   * the answer (`@shared/visualEffects`).
   */
  'app.getGpuCapability': { request: null; response: GpuCapability }
  /**
   * Opens an `http`/`https` URL in the system browser. Any other scheme is
   * refused in main — the renderer has no path to the shell of its own, and the
   * Help and Open Source links are the only reason this exists.
   */
  'app.openExternal': { request: { url: string }; response: null }
  /** Quits the application — the explicit way out once close-to-tray makes the close button a hide. */
  'app.quit': { request: null; response: null }
  /**
   * In-app updates — **W6-6**. Manual check-and-install over GitHub Releases.
   *
   * `status` is the snapshot; `check` / `download` / `install` are the three
   * gestures the Settings island offers. Dev builds answer `unsupported` and
   * never construct the updater. A `.deb` (or other non-AppImage Linux install)
   * answers `available-external` instead of starting a download — dpkg owns
   * that tree, and the renderer opens the releases page.
   */
  'update.status': { request: null; response: UpdateStatus }
  'update.check': { request: null; response: UpdateStatus }
  'update.download': { request: null; response: UpdateStatus }
  'update.install': { request: null; response: null }
  /** Opens a native folder picker in main. Resolves `null` if the user cancels. */
  'library.addRoot': { request: null; response: LibraryRoot | null }
  'library.listRoots': { request: null; response: LibraryRoot[] }
  'library.scanRoot': { request: { rootId: number }; response: ScanSummary }
  /**
   * Forgets a library folder, and answers with the roots that remain.
   *
   * The response is the new list rather than `null` because this is the one
   * library mutation whose result the caller cannot derive: an add returns the
   * root it added and a scan leaves the list alone, but a removal also prunes
   * albums and artists, and the renderer has no way to know what survived.
   *
   * Nothing is deleted from disk. Ever. The renderer's confirmation says so,
   * and this channel could not do otherwise if it wanted to.
   */
  'library.removeRoot': { request: { rootId: number }; response: LibraryRoot[] }
  'library.listArtists': { request: ListFacetsQuery; response: ListArtistsResult }
  'library.listAlbums': { request: ListFacetsQuery; response: ListAlbumsResult }
  /**
   * The same two facet windows, resolved to ids only.
   *
   * These exist for the same reason `library.listTrackIds` does — a Shift-range
   * in a facet pane spans rows the pane never loaded — and for one more: a
   * selection passed back as its own filter is how the renderer prunes an album
   * selection when the artist set narrows under it.
   */
  'library.listArtistIds': { request: ListFacetIdsQuery; response: ListFacetIdsResult }
  'library.listAlbumIds': { request: ListFacetIdsQuery; response: ListFacetIdsResult }
  /**
   * The unified genre/tag browse vocabulary under the current predicate —
   * **W15-5**. Unpaged: the vocabulary is human-scale, so it ships whole and a
   * windowed list sizes itself from it. A string-keyed dimension, not a numeric
   * one, because a file genre has no id — only the key it shares with a user tag.
   */
  'library.listTagFacets': { request: ListTagFacetsQuery; response: TagFacet[] }
  'library.listTracks': { request: ListTracksQuery; response: ListTracksResult }
  /**
   * The same window as `library.listTracks`, resolved to ids only.
   *
   * The renderer's selection is a set of track ids, and a Shift-range routinely
   * spans rows it has never loaded. Resolving that range through this channel
   * keeps the page cache bounded no matter how large the selection grows —
   * asking for the rows instead would make every range selection a decision to
   * retain thousands of `Track` objects.
   */
  'library.listTrackIds': { request: ListTrackIdsQuery; response: ListTrackIdsResult }
  'library.listTrackGroups': { request: ListTrackGroupsQuery; response: ListTrackGroupsResult }
  /**
   * Orders an arbitrary set of track ids the way the track list would, so a
   * consumer can read a selection back in list order rather than scraping
   * rendered rows. Ignores browse filters by design; drops unknown ids.
   */
  'library.orderTrackIds': { request: OrderTrackIdsQuery; response: number[] }
  /**
   * Display rows for an id list the caller already has in order.
   *
   * Capped at `MAX_TRACK_PAGE` like every other request that returns rows: the
   * ceiling belongs to the width of the response, not to the size of a
   * selection, so a caller queueing thousands chunks and the wire never carries
   * a page nobody sized for.
   */
  'library.getTracksByIds': { request: GetTracksByIdsQuery; response: Track[] }
  /**
   * Catalog and neighbourhood relations for one track — the Tunedeck's related
   * pane (W7-5).
   *
   * Reads the local index and nothing else. That is a property of the card
   * rather than of the transport, but it is worth stating at the boundary: the
   * MusicBrainz artist-relations pane is a different notion of "related", it
   * arrives in M7, and when it does it will be its own channel rather than a
   * flag on this one. Two sources of truth that disagree should not share a
   * response type.
   *
   * `null` when the seed track has left the library; sections are omitted
   * rather than returned empty, so an absent strand and a strand with no
   * matches are the same thing to the pane.
   *
   * `favorites` is W10-9's bias and is optional in the strict sense: omitting it
   * gives the same answer this channel gave before the field existed. See
   * `FavoriteBias` for what the other two values promise.
   */
  'library.getRelated': { request: RelatedQuery; response: RelatedResult | null }
  /**
   * The album and album-artist a track sits in, so a batch tag edit can scope
   * to "this album" or "everything by this artist" from the playing track —
   * W15-3. A pair of ids in the browse facet's own space (see `TrackFacets`),
   * fed straight back into `library.listTrackIds`. Reads the local index only,
   * so it answers with the network unplugged; a track that has left the library
   * comes back as two `null`s rather than an error.
   */
  'library.trackFacets': { request: { trackId: number }; response: TrackFacets }
  /**
   * Supplies only the fields needed to price a decode. This is deliberately a
   * separate metadata request: the R1 guard must decide before it fetches any
   * track bytes.
   */
  'library.getTrackAudioMetadata': {
    request: { trackId: number }
    response: TrackAudioMetadata
  }
  /**
   * Re-reads one file's format block for the Tunedeck's signal readout.
   *
   * Separate from `getTrackAudioMetadata` — and from the indexed `Track` — for
   * the reason given on `TrackFormatDetail`: these fields exist in no column,
   * are wanted one track at a time, and are cheaper to re-parse than to migrate
   * and backfill. A control-plane request; no track bytes cross it.
   */
  'library.getTrackFormatDetail': {
    request: { trackId: number }
    response: TrackFormatDetail
  }
  /**
   * Resolves a track id to an opaque `oscine://track/<id>` URL the renderer can
   * fetch. Never returns a filesystem path — see `docs`/the W1-3 card for the
   * reasoning behind the custom protocol.
   */
  'library.getTrackFileUrl': { request: { trackId: number }; response: string }
  /**
   * Resolves one track's lyrics through the tier chain — sidecar `.lrc`, then
   * embedded tags, then (once W17-4 lands) the network — and returns the winning
   * document or `null` when none has lyrics. `LyricsDocument.source` carries
   * which tier won. Main-process only: the renderer opens no file and no socket,
   * per the invariant, so this is where the resolution happens.
   */
  'lyrics.get': { request: { trackId: number }; response: LyricsDocument | null }
  /**
   * Queues a ReplayGain job. `null` (or `{}`) is the whole library; W25-7 adds
   * a scope of tracks and whole albums, and `force` over existing values.
   */
  'library.startReplayGain': {
    request: ReplayGainStartRequest | null
    response: ReplayGainJobProgress
  }
  'library.getReplayGainJob': { request: null; response: ReplayGainJobProgress | null }
  /**
   * W25-1: tagged / computed / missing / failed counts over `tracks`, for the
   * Measure control and the post-scan nudge. Counts only — no track identity.
   */
  'library.getReplayGainSummary': { request: null; response: ReplayGainSummary }
  'library.cancelReplayGain': {
    request: { jobId: number }
    response: ReplayGainJobProgress
  }
  'library.resumeReplayGain': {
    request: { jobId: number }
    response: ReplayGainJobProgress
  }
  /**
   * W25-4: stages Oscine's measured ReplayGain into `track_tag_overrides` for
   * the write-back review (`oscine-replaygain` Decisions C, D, F). Omitting
   * `albumIds` stages every eligible album plus every computed single; naming
   * albums stages those only. Nothing reaches a file here — only the review's
   * flush writes.
   */
  'library.stageComputedReplayGain': {
    request: { albumIds?: number[] }
    response: ReplayGainStageResult
  }
  /**
   * The metadata editor's prefill for a set of tracks — **W16 (editor)**.
   *
   * The effective value of each field across the selection, folded to a shared
   * value or "mixed", plus whether a correction already stands. Read-only.
   */
  'overrides.getEditState': {
    request: { trackIds: number[] }
    response: OverrideEditState
  }
  /**
   * Applies a metadata edit — D7's correction layer, made live.
   *
   * Materialises each changed field into the display rows (so the edit shows at
   * once, and a corrected artist/album re-groups and re-facets the browse) and
   * records it in `track_overrides` for the write-back review and flush. Never
   * writes a file. The renderer reloads the browse afterwards, the same way a
   * scan does.
   */
  'overrides.set': {
    request: { trackIds: number[]; patch: OverridePatch }
    response: null
  }
  /** Reverts the named fields on a batch to what the files currently hold. */
  'overrides.clear': {
    request: { trackIds: number[]; fields: OverrideField[] }
    response: null
  }
  /**
   * Discards the pending edits of the tracks named — reverts them to their files.
   *
   * The escape hatch: one deliberate action to clear every correction the review
   * lists. Destructive, and gated behind a confirmation in the renderer that
   * counts those rows, which is why it takes them and not "all": a correction on a
   * file that cannot be read has no row there, and nobody was asked about it.
   */
  'overrides.discard': { request: { trackIds: number[] }; response: null }
  /**
   * Applies a generic tag edit — **W16-15**, the registry tier of Decision E.
   *
   * A sibling of `overrides.set` rather than a `fields` bag on
   * {@link OverridePatch}, because the two share nothing past the track ids: a
   * grouped edit re-keys the browse and materialises into display rows, a
   * generic one is a `track_tag_overrides` row and nothing else, so the renderer
   * need not reload the browse. The value rules differ too — `null` clears here,
   * where a grouped string clears with `''` — and a generic key is validated by
   * the registry, admitted fields only. Never writes a file.
   */
  'tagOverrides.set': {
    request: { trackIds: number[]; patch: TagFieldPatch }
    response: null
  }
  /** Drops the named generic corrections on a batch — back to each file's own value. */
  'tagOverrides.revert': {
    request: { trackIds: number[]; fields: TagFieldKey[] }
    response: null
  }
  /**
   * The generic fields' prefill for a batch — **W16-17**. Every admitted field
   * (ReplayGain included, read-only) read fresh from each file through taglib,
   * overlaid by the track's corrections and folded to a shared value or
   * "mixed". Opens every file, so it is bounded by
   * `MAX_TAG_FIELD_PREFILL_TRACKS` and asked for only when the editor's "All
   * fields" section opens. A file that cannot be read is left out of the fold.
   */
  'tagOverrides.getEditState': {
    request: { trackIds: number[] }
    response: TagFieldEditState
  }
  /**
   * The staged tag write-back review's data side — **W16-6**, design authority
   * D28. The renderer scopes a review to a set of tracks (a song, or the tracks
   * an album/artist/multiselection resolves to) and gets back the pending writes
   * worth reviewing: one {@link PendingWrite} per track whose file does not
   * already match its corrections. Tracks with no changes are dropped here rather
   * than shown, so the diff the operator scrolls is only the diff.
   *
   * The read is live — main reads each file fresh at merge time (R7), so a batch
   * of thousands of tracks is thousands of file reads. That is the cost of a
   * before/after diff and is paid once, when the operator asks to review.
   */
  'tagWriteback.preview': {
    request: { trackIds: number[] }
    response: PendingWrite[]
  }
  /**
   * The review's default set — every track with an unwritten correction.
   *
   * No scope: edits accumulate in `track_overrides` (and W15's tag layer), and
   * this is the whole of them, so the operator writes the changes they have made
   * rather than reassembling a scope by hand. Changed-only, like `preview`.
   */
  'tagWriteback.pending': {
    request: null
    response: PendingWrite[]
  }
  /**
   * Flushes the reviewed batch to disk through the W16-2/W16-4 engine.
   *
   * Each {@link WritebackSelection} names a track and the fields the operator
   * approved; main re-derives that track's diff against a *fresh* read (R7) and
   * writes only the selected fields, atomically and per file, so one file's
   * failure never aborts the batch. Live progress arrives on
   * `tagWriteback.applyProgress`; the resolved {@link WritebackReport} is the
   * per-file summary, complete even if a coalesced progress event was missed.
   *
   * Rejects `conflict` if a flush is already running — there is one operator and
   * one review surface, so a second concurrent flush is a bug, not a queue.
   */
  'tagWriteback.apply': {
    request: { selections: WritebackSelection[] }
    response: WritebackReport
  }
  /**
   * Stops the running flush between files.
   *
   * Cooperative, not a kill: the file being written finishes atomically (its
   * backup is never left dangling), and the batch stops before the next one. The
   * awaited `tagWriteback.apply` still resolves — with `cancelled: true` and the
   * outcomes for the files it reached. A no-op when nothing is running.
   */
  'tagWriteback.cancelApply': { request: null; response: null }
  /**
   * Optical drives the native addon can see — **W18-5**, for the Tools pane's
   * detection (W18-6). Ids are opaque; the renderer never interprets them.
   */
  'cdrip.listDrives': { request: null; response: CdDriveInfo[] }
  /**
   * Table of contents for the disc in `driveId`, including data tracks so the
   * disc ID stays honest. Audio-only filtering is the caller's job.
   */
  'cdrip.readToc': { request: { driveId: string }; response: CdToc }
  /**
   * Rips the confirmed selection, one audio track at a time.
   *
   * Live progress arrives on `cdrip.progress`; the resolved {@link RipReport}
   * is the per-track summary, complete even if a coalesced progress event was
   * missed. Rejects `conflict` if a rip is already running. One track's failure
   * never aborts the batch.
   */
  'cdrip.start': { request: RipRequest; response: RipReport }
  /**
   * Stops the running rip between sector chunks, not only between tracks.
   *
   * Cooperative: the in-flight `READ CD` finishes, the encoder is signalled,
   * and the awaited `cdrip.start` still resolves — with `cancelled: true` and
   * the outcomes for the tracks it finished. A no-op when nothing is running.
   */
  'cdrip.cancel': { request: null; response: null }
  /**
   * MusicBrainz / CD-TEXT / manual proposal for the disc in `driveId` — **W18-2**,
   * for the Tools pane's match picker (W18-7). Main re-reads the TOC so the
   * disc ID is honest. Consent is D14's gate on the socket, not a second check
   * here: a declined lookup still returns CD-TEXT or empty manual fields.
   */
  'cdrip.lookup': { request: { driveId: string }; response: DiscLookupResult }
  /**
   * Whether `absDir` is a legal rip destination — **W18-4**, called from the
   * Tools pane so Rip can disable itself before a start that would bounce.
   * Stats the folder in main; the renderer never imports `fs`.
   */
  'cdrip.validateDestination': {
    request: { absDir: string }
    response: RipDestinationResult
  }
  /**
   * Native folder picker for the rip destination. `null` when the operator
   * dismisses the dialog — the ordinary outcome `library.addRoot` also reports.
   */
  'cdrip.pickArtwork': { request: null; response: ArtworkRef | null }
  /**
   * Auto-fetch the matched release's front cover from the Cover Art Archive into
   * the draft slot — **W7-16**. `null` for a disc with no `releaseMbid`, a
   * release CAA has no front for, or with external lookups off: the pane shows no
   * proposed cover and `pickArtwork` stays the way in. Never rejects for a
   * missing cover.
   */
  'cdrip.proposeArtwork': { request: { releaseMbid: string | null }; response: ArtworkRef | null }
  'cdrip.pickDestination': { request: null; response: string | null }
  /**
   * The unfinished `running` rip, if any — **W18-8**. Offered, never auto-resumed:
   * the disc may be gone, and spinning a drive at launch is hostile.
   */
  'cdrip.unfinished': { request: null; response: RipResumeOffer | null }
  /**
   * Continue a persisted session. Re-reads the TOC and rejects `conflict` when
   * `toc_hash` does not match the disc in the drive.
   */
  'cdrip.resume': { request: RipResumeRequest; response: RipReport }
  /**
   * Marks a `running` session cancelled so the pane stops offering it.
   * A no-op when the session is already finished or missing.
   */
  'cdrip.dismiss': { request: RipDismissSessionRequest; response: null }
  /**
   * Ingests a cover the operator picks from a native file dialog — **W16-10**,
   * design authority Decision A/B/C.
   *
   * The renderer never touches the filesystem, so this is the required ingest
   * path: main opens `dialog.showOpenDialog` (image filter), reads the chosen
   * file, validates it decodes as a JPEG or PNG (refusing an undecodable or
   * oversize file with a typed error and storing nothing), keeps the
   * full-resolution original, and writes one `set` override row per track
   * (Decision C's album fan-out). **No image bytes cross into the renderer** —
   * the answer is an {@link ArtworkRef}, and `null` when the operator cancels
   * the dialog, the ordinary outcome `library.addRoot` also reports that way.
   */
  'artwork.setFromDialog': {
    request: { trackIds: number[] }
    response: ArtworkRef | null
  }
  /**
   * The drag/drop/paste ingest — **W16-10**, the stretch half of the same card.
   *
   * A dropped or pasted image is a user *gesture*, not filesystem access, so the
   * renderer may read the `Blob`'s bytes and ship them **one way** to main here.
   * Main runs the identical validate-store-fan-out path `artwork.setFromDialog`
   * does; the declared `mime` is advisory only, re-sniffed from the bytes and
   * never trusted. Bytes travel renderer→main and never back.
   */
  'artwork.setFromBytes': {
    request: { trackIds: number[]; bytes: Uint8Array; mime: string }
    response: ArtworkRef
  }
  /**
   * Sets the tri-state *clear* on a batch — **W16-10**. Each track gains a
   * NULL-hash override: no cover now, and the flush strips the front cover.
   * Distinct from `revert`, which forgets the correction entirely.
   */
  'artwork.clear': { request: { trackIds: number[] }; response: null }
  /**
   * Drops the cover override on a batch — **W16-10**, back to the file's own
   * cover (*absent*). The escape hatch from both a set and a clear.
   */
  'artwork.revert': { request: { trackIds: number[] }; response: null }
  /**
   * Searches the network for album covers for tracks already in the library —
   * **W7-17**, the edit-time picker's find step. Given an artist and album, main
   * runs a MusicBrainz release-group search (indexed tracks carry no release
   * MBID, so the release must be found first), resolves each match's front cover
   * through the Cover Art Archive, and adds iTunes album covers as the fallback
   * for releases MusicBrainz does not have. Candidates are references, not bytes:
   * `thumbUrl`/`fullUrl` are remote addresses the renderer previews through the
   * `catalog-artwork` proxy and never fetches itself. All of it rides the
   * `cover-art` scope, so closing the picker abandons in-flight lookups, and with
   * `network.externalLookups` off the socket never opens and the list is empty.
   */
  'artwork.searchCovers': {
    request: { artist: string; album: string }
    response: CoverArtCandidate[]
  }
  /**
   * Applies a network cover the operator picked — **W7-17**. Main re-checks the
   * URL against the same source allowlist the preview proxy uses (the renderer
   * cannot make main fetch an arbitrary origin), pulls the full-resolution bytes
   * on the `cover-art` scope, and runs the identical validate-store-fan-out path
   * `artwork.setFromBytes` does. A picked cover is therefore indistinguishable
   * from the same bytes chosen via file — same `artworkHash`, same override.
   */
  'artwork.applyRemoteCover': {
    request: { trackIds: number[]; url: string }
    response: ArtworkRef
  }
  /**
   * Appends one play to the trail. Main stamps the time; see the service.
   *
   * Reported by the renderer because only the renderer knows what is audible —
   * audio lives there by standing invariant. Resolves `null` when the track
   * left the library between starting and being recorded, which is a race, not
   * a fault.
   */
  'history.record': { request: { trackId: number }; response: PlayEntry | null }
  /**
   * The trail, most recent first. Bare array rather than `{ entries, total }`:
   * `PLAY_HISTORY_CAP` bounds the table, so there is no total the caller does
   * not already have and no page two to offer.
   */
  'history.list': { request: ListPlayHistoryQuery; response: PlayEntry[] }
  /** Erases the trail. A record of what someone listened to is theirs to drop. */
  'history.clear': { request: null; response: null }
  /**
   * Commits one listen — the whole of D17's write path, in one transaction.
   *
   * Reported at *departure* rather than at threshold-crossing, and only when
   * the threshold was crossed, so the renderer calling this at all is the
   * decision. Everything on the row beyond these three fields is snapshotted in
   * main from library state resolved through `track_overrides`.
   *
   * Resolves `null` when no row was written. Three ordinary causes, none of
   * them a fault: the track left the library while it was playing, it has no
   * title to attribute the listen to, or the identity index already holds it.
   */
  'listens.record': { request: RecordListenRequest; response: ListenCommit | null }
  /**
   * The renderer's answer to `listens.flushRequested`: the in-flight listen has
   * been departed and any write it caused has landed.
   *
   * A channel rather than an ack on the event because `IpcEventContract` is
   * one-way by construction, and quitting is precisely the case where main
   * needs to know the answer arrived — it is about to close the database.
   * Always called, including when there was nothing to flush, so that the
   * common case costs a round trip rather than the timeout.
   */
  'listens.flushed': { request: null; response: null }
  /**
   * Recomputes `tracks.play_count` and `tracks.last_played_at` from `listens`.
   *
   * The repair for the two columns D17 makes caches of the log. Main runs it
   * itself after a migration that touches `listens` and after a D11 import; this
   * channel is the on-demand third, offered in Settings because a cache the
   * operator cannot rebuild is a cache they have to believe.
   *
   * Whole-library and unconditional — there is one definition of what the
   * columns mean, and a cheaper partial repair would be a second one. It writes
   * only the rows that were wrong, so the answer over a healthy database is
   * `tracksChanged: 0` and no writes at all.
   */
  'stats.rebuildCounters': { request: null; response: RebuildCountersResult }
  /**
   * One ranking over the log: a range, a dimension, an order, a page.
   *
   * **One channel, four dimensions.** Top tracks, top albums, top artists and
   * top genres are the same query with a different `GROUP BY`, and four
   * channels would have been four copies of the range predicate, the paging and
   * the tie-break — agreeing on the day they were written and not after.
   *
   * Both totals come back on every row and only the order is asked for, because
   * "most played" means two different things for a library that mixes songs
   * with hour-long mixes and neither is main's to pick. See `StatsSort`.
   *
   * Every row carries a `trackId` where the group still has a surviving track,
   * so a dashboard row clicks through to the library the way every other seeded
   * read in this app does — and `null` where the track is gone, which the UI
   * renders as a row that does not click. A row that no longer resolves is the
   * ordinary state of old history, not an error.
   */
  'stats.query': { request: StatsQuery; response: StatsQueryResult }
  /**
   * The headline numbers over one range — the whole log, or one group in it.
   *
   * Its own channel rather than a fifth dimension, because it is the one answer
   * that is not a ranking: no group, no page, no order — seven scalars. The
   * counts it reports are distinct snapshot groups, deliberately the same
   * numbers the matching rankings report as their `total`, so the headline and
   * the list below it cannot disagree on screen.
   *
   * `scope` is what makes it the Tunedeck's channel as well as the dashboard's.
   * The deck asks the same seven numbers of the listens around the playing
   * track, its album or its artist, which is this query with a narrower `WHERE`
   * — not a bespoke one written beside it. It is a *track id* and a word, and
   * main resolves the snapshot tuple with the same statement the listen commit
   * writes one with; see `StatsScope` for why that direction and not the other.
   *
   * A scope that names no group comes back `resolved: false` rather than as an
   * error or as zeros. "This track has no album" and "you have not played this
   * album" are two sentences, and the surface drawing them needs to be able to
   * tell which one it is holding.
   */
  'stats.summary': { request: StatsSummaryQuery; response: StatsSummary }
  /**
   * Listening over time: a dense series of fixed-width buckets.
   *
   * The buckets are anchored at `range.from` and measured in milliseconds —
   * there is no calendar in main, which is the same decision that makes `range`
   * two integers rather than a preset name. `StatsBucket` says what follows
   * from that, including why there is no `month`.
   *
   * Empty buckets are present with zeros. Omitting them would draw a flat line
   * across a week away from the machine, which is a chart that lies.
   */
  'stats.overTime': { request: StatsOverTimeQuery; response: StatsOverTimeResult }
  /**
   * Flips one track's heart and answers with the state that resulted — **D18**.
   *
   * Returning the state rather than nothing is the whole reason this is one
   * channel instead of a `set(trackId, favorite)`: the renderer holds the same
   * track in a list row, in NowPlaying and possibly in the related pane, and any
   * of them predicting the outcome is a prediction that can be wrong. Main read
   * the table; main says what it says now.
   *
   * A track that left the library between the click and the write comes back
   * `favorite: false`, which is not an error and is the literal truth — a track
   * that is not in the library is not favorited.
   */
  'favorites.toggle': { request: ToggleFavoriteRequest; response: FavoriteState }
  /**
   * Which of these track ids are favorited. One query, whatever the batch size.
   *
   * For the callers that hold ids without having gone through the track
   * projection — a resolved selection, a queue. Anything rendering a `Track`
   * already has `favorite` on the row and must not ask this instead; the point
   * of resolving it in the page query is that the page costs one round trip.
   */
  'favorites.state': { request: FavoriteStateRequest; response: FavoriteStateResult }
  /**
   * The favorites, newest-hearted first. Paged like every other list.
   *
   * Display rows rather than ids, so the pinned rail entry draws through the
   * same component and the same projection the song list does. There is no sort
   * parameter: D18's accepted cost is that this collection has no authored
   * order, and `favorited_at` descending is the one order that needs no
   * explaining.
   */
  'favorites.list': { request: ListFavoritesQuery; response: ListFavoritesResult }
  /**
   * The same window, ids only — what a Shift-range in the rail's pane resolves
   * through, and how "play My Favorites" reads the whole collection.
   *
   * The neighbour of `playlists.listEntryIds`, and separate from
   * `favorites.list` for its reason: a range selection spans rows the pane never
   * loaded, and resolving it must not be able to fill the page cache behind the
   * viewport's back.
   */
  'favorites.listIds': { request: ListFavoriteIdsQuery; response: ListFavoriteIdsResult }
  /**
   * The playing artist's favorites, newest-hearted first — the deck's Favorite
   * Songs pane. Seeded by track, as `library.getRelated` is.
   *
   * Its own channel rather than a filter on `favorites.list`, because the two
   * are different shapes and would have had to pretend otherwise. That one is a
   * window over a collection with a `total` behind a scrollbar; this one is a
   * bounded answer about a subject, capped at `ARTIST_FAVORITES_LIMIT`, and the
   * deck panes are all bounded answers. Merging them would have given the rail
   * an artist filter it never sets and this pane a paging protocol it never
   * uses.
   *
   * **It cannot leave the machine**, which is the property the card turns on:
   * two indexed reads over `tracks` and `track_favorites`, and no mbid anywhere
   * in it. It sits beside `artist.resolve` in the deck and shares nothing with
   * it — deliberately not even the artist id, which is what would have made this
   * pane wait on that one's socket.
   */
  'favorites.byArtist': { request: ArtistFavoritesQuery; response: ArtistFavoritesResult }
  /**
   * Un-favorites a batch, in one transaction.
   *
   * Not a bulk `toggle`: over a selection, "the opposite of what each row holds"
   * is not a gesture anyone makes. Removing a row from the pinned rail entry is
   * un-hearting it — the same fact, said from the other end — so this is what
   * that removal calls, and it says which direction it goes.
   */
  'favorites.remove': { request: RemoveFavoritesRequest; response: RemoveFavoritesResult }
  /**
   * One blended, grouped, ranked pass over every local entity type — the
   * command palette's data side (**D23**). Tracks reuse `tracks_fts`; albums,
   * artists and playlists get lightweight indexing; "shows" are the operator's
   * *subscribed* podcasts matched locally.
   *
   * One channel rather than one per type, so ranking stays on the main side of
   * the wire and a new searchable type is not another round trip to debounce.
   * It never reaches the network — Apple's catalogue stays behind
   * `podcasts.searchCatalog` (D14). Empty groups are omitted; per-group caps and
   * the renderer's prefixes are the two brakes on cross-type ranking (RQ2).
   */
  'search.query': { request: SearchQuery; response: SearchResult }
  /**
   * Flips a playlist's **star** and answers with the favorited subset of the
   * ids it touched — **D24**. The playlist counterpart of `favorites.toggle`,
   * returning state rather than nothing for the same reason: main read the
   * table, main says what it says now, and no star predicts its own click.
   */
  'favorites.togglePlaylist': {
    request: TogglePlaylistFavoriteRequest
    response: PlaylistFavoriteStateResult
  }
  /** Which of these playlist ids are starred — the batch star lookup. */
  'favorites.playlistState': {
    request: PlaylistFavoriteStateRequest
    response: PlaylistFavoriteStateResult
  }
  /**
   * The Quick Menu's Favorite Playlists list — starred playlists,
   * `favorited_at` descending, capped (**D26**). Short and computed on open,
   * not a paged collection.
   */
  'favorites.listPlaylists': {
    request: ListFavoritePlaylistsQuery
    response: ListFavoritePlaylistsResult
  }
  /** The artist star, mirroring `favorites.togglePlaylist` (**D24**). */
  'favorites.toggleArtist': {
    request: ToggleArtistFavoriteRequest
    response: ArtistFavoriteStateResult
  }
  /** Which of these artist ids are starred — the batch star lookup. */
  'favorites.artistState': {
    request: ArtistFavoriteStateRequest
    response: ArtistFavoriteStateResult
  }
  /**
   * The Quick Menu's Favorite Artists list — starred artists, `favorited_at`
   * descending, capped (**D26**). Returns the real favorited artists, not the
   * track-by-artist set the existing `artistFavorites` store holds.
   */
  'favorites.listArtists': {
    request: ListFavoriteArtistsQuery
    response: ListFavoriteArtistsResult
  }
  /**
   * The tag vocabulary with a live per-tag count — **W15**. Unpaged: this is the
   * browse-by-tag column's whole content, and a vocabulary is small by nature (a
   * person coins tags, they do not accrue). Ordered by display spelling in the
   * store, so the column reads alphabetically however each tag was capitalised.
   */
  'tags.list': { request: null; response: TagSummary[] }
  /**
   * One track's two vocabularies, kept apart — file genres and user tags.
   *
   * A track with neither, or one not in the library at all, comes back two empty
   * lists rather than an error: "no tags" is an ordinary answer, and the deck
   * pane that reads this draws the same nothing for both.
   */
  'tags.forTrack': { request: TrackTagsRequest; response: TrackTagView }
  /**
   * The two vocabularies for a batch of tracks — the Genre/Tags column's read
   * (**W15-5**). One row per requested track that carries anything; a track with
   * neither vocabulary is absent rather than an empty pair, so the payload tracks
   * what is tagged rather than the window size.
   */
  'tags.forTracks': { request: ForTracksRequest; response: TrackTagsRow[] }
  /**
   * An artist's tags as coverage over its catalogue — **W15-7**.
   *
   * Every tag used anywhere by the artist, each with how many of the artist's
   * tracks carry it, over the artist's track count. `artistId` is the browse
   * dimension's own, so the set matches the album/artist batch `tags.add`
   * applies to; the Artist-tab pane draws the pair as `carried/total`. An artist
   * with nothing tagged answers an empty list over a `total`, never an error.
   */
  'tags.forArtist': { request: ArtistTagsRequest; response: ArtistTagsView }
  /**
   * Applies one label to a batch of tracks, coining the vocabulary row if new,
   * and answers with that row — **W15**.
   *
   * Returns the `Tag` rather than nothing for `favorites.toggle`'s reason: the
   * renderer holds the same tag in a column, a deck pane and the tracks it just
   * tagged, and only main knows the id and key it minted. Handing back the row
   * lets every one of them redraw from the same truth instead of predicting it.
   * `null` only if the label normalised away to nothing, which the validate
   * layer already refuses — so a caller past the seam can read it as the row.
   */
  'tags.add': { request: AddTagsRequest; response: Tag | null }
  /**
   * Removes one tag from a batch of tracks, in one transaction. Emptying a tag's
   * last assignment prunes it — `pruned` says so, and the vocabulary column drops
   * it without re-reading `tags.list`.
   */
  'tags.remove': { request: RemoveTagRequest; response: RemoveTagResult }
  /**
   * Re-spells one vocabulary row and answers with the surviving one.
   *
   * The store resolves a rename into a correction, a rename, or a merge into an
   * existing tag that shares the new key; the renderer sends id and label and
   * redraws from what returns rather than guessing which of the three happened.
   */
  'tags.rename': { request: RenameTagRequest; response: Tag | null }
  /**
   * Tags the operator might want for a track — **W15**, stubbed here.
   *
   * Declared now so the renderer store is complete against the full surface, but
   * it returns an empty list until the MusicBrainz card lands: this build fetches
   * nothing, and D14's "nothing leaves the machine except from main" is not
   * bent by a channel that never opens a socket.
   */
  'tags.suggest': { request: SuggestTagsRequest; response: TagSuggestion[] }
  /**
   * The Quick Menu's Recent Additions — albums by arrival, newest first
   * (**D25/D26**). Ordered by `MAX(indexed_at)` over each album's tracks, never
   * by `mtime`. A bare array capped by `limit`: a short drawer list, not a
   * windowed collection, and it is not D18's "Recently Added" trigger firing —
   * it is a computed, ephemeral view recomputed on open.
   */
  'library.recentlyAddedAlbums': { request: { limit: number }; response: AlbumCard[] }
  /**
   * Every playlist, in tab order. Unpaged: these are tabs, and a user who has
   * made a thousand of them has a different problem than pagination solves.
   */
  'playlists.list': { request: null; response: Playlist[] }
  'playlists.create': { request: { name: string }; response: Playlist }
  'playlists.rename': { request: { playlistId: number; name: string }; response: Playlist }
  /** Cascades to the playlist's entries. The tracks themselves are untouched. */
  'playlists.delete': { request: { playlistId: number }; response: null }
  /**
   * Moves a tab to `toIndex` and returns the whole bar in its new order.
   *
   * Returning the full list rather than the moved playlist is deliberate: a
   * reorder renumbers its neighbours too, so anything less would leave the
   * caller to guess at the result it just asked for.
   */
  'playlists.reorder': {
    request: { playlistId: number; toIndex: number }
    response: Playlist[]
  }
  'playlists.listEntries': {
    request: ListPlaylistEntriesQuery
    response: ListPlaylistEntriesResult
  }
  /** The same window as `playlists.listEntries`, ids only — for range selection. */
  'playlists.listEntryIds': {
    request: ListPlaylistEntryIdsQuery
    response: ListPlaylistEntryIdsResult
  }
  /**
   * The album runs of a playlist under album-major ordering — the playlist
   * counterpart of `library.listTrackGroups`, and unpaged for the same reason.
   */
  'playlists.listEntryGroups': {
    request: ListPlaylistEntryGroupsQuery
    response: ListPlaylistEntryGroupsResult
  }
  /**
   * The four mutating entry operations, each returning the playlist so the tab
   * badge and `updatedAt` never need a second round trip to stay honest.
   */
  'playlists.addTracks': { request: AddTracksToPlaylistRequest; response: Playlist }
  'playlists.moveEntries': { request: MovePlaylistEntriesRequest; response: Playlist }
  'playlists.removeEntries': { request: RemovePlaylistEntriesRequest; response: Playlist }
  /**
   * Smart playlists (**D36.8**): Make smart / Make static, the operator's brief,
   * and the exclusions an operator removal leaves behind. The agent's notes are
   * read here (on `Playlist`) and written only by an agent's tool.
   */
  'playlists.setKind': { request: SetPlaylistKindRequest; response: Playlist }
  'playlists.setBrief': { request: SetPlaylistBriefRequest; response: Playlist }
  'playlists.listExclusions': { request: { playlistId: number }; response: PlaylistExclusion[] }
  'playlists.clearExclusions': { request: ClearPlaylistExclusionsRequest; response: Playlist }
  /**
   * Save as playlist: a new static playlist holding the source's entries as
   * they stand right now, named `{name} · {local date}`. Built for smart
   * playlists — keep today's mix before the agent's next refresh replaces it —
   * but any playlist can be snapshotted. One transaction; returns the copy.
   */
  'playlists.saveSnapshot': { request: { playlistId: number }; response: Playlist }
  /**
   * D12's interop escape hatch: writes the playlist to a `.m3u8` the operator
   * names in a native save dialog. Resolves `null` when they cancel, following
   * `library.addRoot` — dismissing a dialog is an ordinary outcome and not an
   * error the renderer should have to catch.
   */
  'playlists.exportM3u8': {
    request: ExportPlaylistRequest
    response: PlaylistExportResult | null
  }
  /**
   * Today's Discover shelves — named local recipes over the library and the
   * listens log (**D20**).
   *
   * Empty request: the clock is main's. Tests call compose with `nowMs` directly
   * and do not go through this channel for determinism. `null` rather than
   * `void`, like every other empty request in this map — structured clone has
   * one unambiguous empty value.
   *
   * Not `podcasts.recommend`. That one reaches Apple. This one does not leave
   * the machine, and a library with no listens answers with whatever recipes
   * do not need a taste seed — often just `unplayed` — rather than with an
   * error.
   *
   * There is no `discover.playShelf`. Playing is a renderer gesture over item
   * ids the pane already has.
   */
  'discover.shelves': { request: null; response: DiscoverShelvesResult }
  /**
   * Snapshot one shelf from the last `discover.shelves` result as a playlist.
   *
   * The last result, not a re-query: the operator is saving what they are
   * looking at. Album items expand to tracks in disc/track/id order; the name
   * is `{shelf.title} · {dayKey}`. An ordinary D12 row — editing it later does
   * not edit the recipe, and reopening Discover tomorrow does not edit the
   * playlist.
   */
  'discover.saveShelf': { request: SaveDiscoverShelfRequest; response: Playlist }
  /** Every subscription, title order. */
  'podcasts.list': { request: null; response: Podcast[] }
  'podcasts.get': { request: { podcastId: number }; response: Podcast | null }
  'podcasts.subscribe': { request: SubscribePodcastRequest; response: Podcast }
  'podcasts.unsubscribe': { request: { podcastId: number }; response: null }
  'podcasts.refresh': { request: { podcastId: number }; response: Podcast }
  'podcasts.refreshAll': { request: null; response: Podcast[] }
  'podcasts.listEpisodes': { request: ListEpisodesQuery; response: ListEpisodesResult }
  'podcasts.listRecent': { request: ListRecentEpisodesQuery; response: ListRecentEpisodesResult }
  /**
   * Episodes by id, in the order asked for, leaving out any that are gone.
   *
   * What a saved podcast queue is rebuilt from: it holds ids, and nothing else
   * says which show an episode is from.
   */
  'podcasts.getEpisodes': { request: GetEpisodesQuery; response: Episode[] }
  'podcasts.downloadEpisode': { request: { episodeId: number }; response: Episode }
  /** Aborts a download in progress; the episode returns to remote (idle). */
  'podcasts.cancelDownload': { request: { episodeId: number }; response: Episode }
  /** Removes the local file; the episode remains listed as remote. */
  'podcasts.deleteDownload': { request: { episodeId: number }; response: Episode }
  /** Removes every local file for a show; the subscription remains. */
  'podcasts.clearDownloads': { request: { podcastId: number }; response: Podcast }
  'podcasts.setPlayed': {
    request: { episodeId: number; played: boolean }
    response: Episode
  }
  /** Toggle auto-download of new episodes for a show (P4). */
  'podcasts.setAutoDownload': {
    request: { podcastId: number; enabled: boolean }
    response: Podcast
  }
  /** Set how many auto-downloaded episodes a show retains (P4). */
  'podcasts.setKeepLast': {
    request: { podcastId: number; keepLast: number }
    response: Podcast
  }
  /** Parses OPML text already read in the renderer (paste / file picker). */
  'podcasts.importOpml': { request: { xml: string }; response: ImportOpmlResult }
  'podcasts.getEpisodeFileUrl': { request: { episodeId: number }; response: string }
  'podcasts.getEpisodeAudioMetadata': {
    request: { episodeId: number }
    response: EpisodeAudioMetadata
  }
  /** Apple iTunes Search — keyless catalogue lookup; subscribe still uses feedUrl. */
  'podcasts.searchCatalog': {
    request: SearchPodcastCatalogQuery
    response: SearchPodcastCatalogResult
  }
  /**
   * Discover shelves: genre charts weighted by existing subscriptions, or
   * popular charts when there are none yet. Empty shelves when the catalogue
   * is unreachable — Discover degrades to search rather than erroring.
   */
  'podcasts.recommend': { request: null; response: PodcastRecommendResult }
  /** Top charts for one category off the Discover rail. */
  'podcasts.browseCategory': {
    request: BrowsePodcastCategoryQuery
    response: BrowsePodcastCategoryResult
  }
  /**
   * Every durable key resolved, for renderer hydration.
   *
   * Carries the load notices with it rather than pushing them as events: main
   * resolves settings before the window exists, so a notice raised then has
   * nowhere to go until the renderer asks.
   */
  'settings.getAll': { request: null; response: GetAllSettingsResult }
  /**
   * Every override row at one entity scope, unresolved.
   *
   * Raw rows rather than resolved values because the renderer holds the global
   * layer reactively and resolves the cascade itself — a value resolved in main
   * would be stale the moment the global moved. Scoped rather than per-key so
   * that opening one playlist's settings is one call rather than one per row.
   */
  'settings.getOverrides': {
    request: GetSettingOverridesRequest
    response: GetSettingOverridesResult
  }
  /**
   * Every entity that overrides one key, across all scopes — the inverse read.
   *
   * Per-key rather than per-scope, because the question it answers ("which albums
   * and artists point at a preset?") spans every scope at once and no single
   * `getOverrides` call can. Raw rows for the same reason that one gives them: the
   * renderer resolves, and does the dangling check its list needs, against the
   * preset set only it holds.
   */
  'settings.listAssignments': {
    request: ListSettingAssignmentsRequest
    response: ListSettingAssignmentsResult
  }
  /**
   * Write one key, revalidated in main.
   *
   * The renderer validates too, so the control can refuse a bad value without a
   * round trip — but it is not trusted to have done so, and the response carries
   * back what was actually stored, which may be a repaired version of what was
   * sent.
   */
  'settings.set': { request: SetSettingRequest; response: SettingsChange[] }
  /** One key, one category, or every durable key. */
  'settings.reset': { request: ResetSettingsRequest; response: SettingsChange[] }
  /**
   * Write the portable settings to a file the operator names.
   *
   * `null` when they dismiss the save dialog. The renderer never sees a path:
   * the result carries a bare filename, because a filesystem the renderer cannot
   * touch is not one it should be able to read the shape of either.
   */
  'settings.exportProfile': { request: null; response: SettingsProfileExportResult | null }
  /**
   * Pick and parse a profile without applying it.
   *
   * Reading and importing are two calls because the preview between them is the
   * point: the operator sees what a file would do — and picks merge or replace —
   * before anything is written.
   */
  'settings.readProfile': { request: null; response: SettingsProfileFile | null }
  /**
   * Apply a profile that came back from `settings.readProfile`.
   *
   * The response is the plan main actually applied, recomputed here rather than
   * accepted from the renderer. Both sides run the same pure `planSettingsImport`
   * over the same values, so it should equal the preview — and if a background
   * write moved something in between, this is what says so.
   */
  'settings.importProfile': {
    request: ImportSettingsProfileRequest
    response: SettingsImportPlan
  }

  /**
   * Write the theme in force to an `.osctheme` the operator names.
   *
   * The name they type rides in the request and becomes both the file's
   * embedded name and the suggested filename. `null` when they dismiss the save
   * dialog. Theme keys left the profile bundle (they are non-portable now), so
   * this is how a theme travels — see `../theme/themeFile.ts`.
   */
  'theme.export': { request: { name: string }; response: { fileName: string } | null }
  /**
   * The `.osctheme` files in the themes folder, parsed, for the picker to list.
   *
   * Malformed files are skipped rather than failing the list — one broken theme
   * dropped in must not hide the good ones.
   */
  'theme.listInstalled': { request: null; response: InstalledTheme[] }
  /**
   * Save the theme in force into the themes folder, without a dialog.
   *
   * For a step that is about to replace the operator's own token overrides. `null`
   * when there is nothing to keep: no overrides, or a file there already holds them.
   */
  'theme.keepCurrent': { request: null; response: { id: string; name: string } | null }
  /**
   * Pick an `.osctheme` from anywhere and copy it into the themes folder.
   *
   * The convenience path for installing a theme without opening a file manager;
   * dropping a file into the folder directly reaches the same place. `null` when
   * the open dialog is dismissed.
   */
  'theme.import': { request: null; response: { id: string; name: string } | null }
  /** Reveal the themes folder in the OS file manager, creating it if absent. */
  'theme.revealFolder': { request: null; response: void }
  /**
   * Where Noctalia sync stands, and the last valid palette — Linux only;
   * `unsupported` elsewhere. Followed by `theme.noctaliaChanged`.
   */
  'theme.noctaliaStatus': { request: null; response: NoctaliaStatus }
  /** Drop the watch and read the palette again, after the operator fixed something. */
  'theme.noctaliaRetry': { request: null; response: NoctaliaStatus }
  /**
   * Install Oscine's template into Noctalia's configuration. The only path that
   * ever writes there, and only on this explicit request — startup never does.
   */
  'theme.noctaliaSetup': {
    request: { version: NoctaliaVersion }
    response: NoctaliaSetupResult
  }

  /**
   * Abandon everything main is fetching on behalf of a scope.
   *
   * The renderer calls this when the thing that wanted the data goes away —
   * the deck closing, in practice. It is a courtesy rather than a guarantee:
   * main never *needs* to be told, because nothing it fetched will be asked for
   * again, but a closed drawer that keeps holding rate-limit slots makes the
   * next open wait behind work nobody wants (**R5**).
   *
   * Deliberately not a fetch channel. The lookups themselves arrive with W7-9;
   * what W7-7 owes the contract is the cancellation half, because it is the
   * half that has to exist before the first fetch does rather than after.
   */
  'net.cancelScope': {
    request: CancelNetScopeRequest
    response: CancelNetScopeResult
  }

  /**
   * Which scrobbling accounts are connected, and how their outbox is doing
   * (**D19**).
   *
   * The response is the whole of what the renderer is ever told about a
   * scrobbling credential: a target, two booleans, a username. Not the session
   * key, not a token, not an expiry — there is nothing in it a compromised
   * renderer could scrobble with, which is why the credential's storage is a
   * main-process file and not a settings row.
   *
   * The queue depth and last error ride along because the pane draws them
   * beside the username, and a separate channel for them would be two round
   * trips that can disagree — the account reading connected while the count
   * still describes the session before it.
   */
  'scrobble.status': { request: null; response: ScrobbleStatusResult }

  /**
   * Begin a target's sign-in, and resolve when it is over.
   *
   * A long call by design: Last.fm's is a round trip through the operator's own
   * browser, so this can sit unresolved for minutes. That is why it is `invoke`
   * rather than a fire-and-forget with a completion event — the pane's waiting
   * state is exactly the lifetime of this promise, and there is no third state
   * to get out of step. A token target (ListenBrainz, W11-8) resolves in one
   * short call instead, and carries the pasted token in the request — the one
   * scrobbling channel that does, and inbound only.
   *
   * Failures come back as `NetResult` rather than as a thrown IPC error,
   * because most of them are things to *show* — no application key configured,
   * no keyring on this machine, the operator closed the tab, a token the service
   * did not recognise. A pane that has to `try` around a sign-in will render a
   * blank where an explanation belongs.
   */
  'scrobble.connect': { request: ScrobbleConnectRequest; response: NetResult<ScrobbleConnection> }

  /**
   * Abandon a sign-in in progress — the way out for an operator who opened the
   * browser and changed their mind.
   *
   * Its own channel rather than a reuse of `net.cancelScope`, which would also
   * abandon an unrelated drain: closing a login tab is not a reason to drop a
   * batch of scrobbles that happens to be in flight.
   */
  'scrobble.cancelConnect': { request: ScrobbleTargetRequest; response: null }

  /**
   * Forget a target's credential. Idempotent.
   *
   * Deletes Oscine's copy of the session key, which is all Oscine can do:
   * revoking it belongs to the operator, on their account's applications page,
   * and an app that claimed to have revoked something it merely forgot would be
   * lying about the more important half.
   *
   * Queued scrobbles for the target are **kept**, and the pane says so. They are
   * listens that actually happened; reconnecting the same account sends them,
   * and a disconnect that silently emptied the queue would destroy data on a
   * gesture the operator is likely to be making experimentally.
   */
  'scrobble.disconnect': { request: ScrobbleTargetRequest; response: ScrobbleStatusResult }

  /**
   * Drain now — the button beside a queue that is not moving.
   *
   * A courtesy rather than a mechanism: enqueue, app start, network return and
   * a five-minute backstop already wake the worker, so this exists for the
   * operator who has just plugged the ethernet back in and would like to watch
   * the number fall rather than take it on faith. Resolves with the status the
   * pass left behind, so the count the pane draws next is the post-drain one.
   *
   * Never rejects. A pass that failed is a `lastError` in the response, which is
   * the same thing the pane was already drawing.
   */
  'scrobble.retry': { request: null; response: ScrobbleStatusResult }

  /**
   * The throttled now-playing signal for Discord Rich Presence — **W20-1**, D31.
   *
   * Renderer→main, fire-and-forget: `response: null` and the emitter never awaits
   * it. It is the sibling of the scrobble announcer above, hung off the same
   * now-playing moment, but carries the position and paused state presence needs
   * and scrobbling does not (`PresenceSignal`, `@shared/presence`).
   *
   * The renderer debounces it to state transitions plus a ~15s heartbeat — never
   * per-frame, which would flood IPC and starve the renderer, and which Discord's
   * ~1/15s rate limit would drop anyway. `track: null` / `playing: false` is the
   * explicit "clear presence" signal. Main's consumer is a `PresenceSink`
   * (`src/main/discord/`); W20-3 replaces the no-op with the presence service.
   */
  'presence.update': { request: PresenceSignal; response: null }

  /**
   * What is playing, for the system tray's tooltip and its Play/Pause label.
   * Sent on transitions only (track or play state), never per frame, and
   * always — the tray can be switched on at any moment and should be right
   * the moment it appears.
   */
  'tray.nowPlaying': { request: TrayNowPlaying; response: null }

  /**
   * Who is playing, as an identity rather than as a tag string (**R5**).
   *
   * `null` when the track has no artist credit, or has left the library while
   * the deck was looking at it — the same race `library.getRelated` answers with
   * `null` for, and the same reason it is not an error.
   *
   * Searches only when the `artists` row carries no decision yet. An artist
   * matched once is answered from the database on every later play, which is the
   * whole purpose of the MBID column.
   */
  'artist.resolve': {
    request: ResolveArtistQuery
    response: ArtistResolution | null
  }

  /**
   * The disambiguation picker's list, fetched because the operator asked to see
   * it rather than because something is playing.
   *
   * Separate from `resolve` so that an artist whose identity is settled costs no
   * request until somebody disagrees with it. Adopts nothing: the answer is a
   * list, and choosing from it is `artist.setMbid`.
   */
  'artist.searchCandidates': {
    request: SearchArtistCandidatesRequest
    response: ArtistResolution
  }

  /**
   * The operator's choice, which is authoritative and durable — **D7**'s
   * treatment of a tag correction, applied to an identity.
   *
   * `mbid: null` is "none of these", which is a decision and not an absence: it
   * is stored, it survives restart, and it stops the automatic matcher asking
   * again. Nothing automatic ever overwrites the result.
   */
  'artist.setMbid': {
    request: SetArtistMbidRequest
    response: ArtistResolution
  }

  /** Drops a correction so automatic matching resumes, and re-resolves at once. */
  'artist.clearMbid': {
    request: ClearArtistMbidRequest
    response: ArtistResolution
  }

  /**
   * The artist's biography, by way of Wikidata and Wikipedia (**D14**).
   *
   * Keyed on the artist rather than on an MBID, so the identifier the two hops
   * start from is the one on the `artists` row rather than one the renderer
   * supplied. A correction made in the picker therefore changes which biography
   * this answers with, and a renderer that has gone stale cannot ask for a
   * biography belonging to an artist the operator has already overruled.
   *
   * Never throws for a missing article: an artist with no Wikidata item, or with
   * an item carrying no article in any language we asked for, comes back as
   * `none`. That is the ordinary state of a great many artists and not a fault.
   */
  'artist.biography': {
    request: GetArtistBiographyRequest
    response: ArtistBiographyResult
  }

  /**
   * Who the artist is connected to, intersected with what the library holds.
   *
   * Keyed on the artist for `artist.biography`'s reason, and the consequence
   * here is sharper: the response is a *graph*, and a graph drawn for an
   * identity the renderer guessed at would be a confident, detailed and entirely
   * wrong account of somebody else's band.
   *
   * The MusicBrainz half is cached under **D14**; the library half is not, and
   * is recomputed on every call. Ownership changes whenever a folder is scanned,
   * and a cached intersection would be stale in the most visible way there is.
   *
   * Never throws for an artist with no relations: a solo artist MusicBrainz
   * records no connections for comes back as `none`, which is the ordinary state
   * of a great many artists and not a fault.
   */
  'artist.relations': {
    request: GetArtistRelationsRequest
    response: ArtistRelationsResult
  }

  /**
   * The artist's photograph, by way of Wikidata's P18 claim and Commons.
   *
   * Keyed on the artist for `artist.biography`'s reason. What comes back is not
   * the picture: it is two `oscine://artwork/…` routes into the same
   * content-hashed thumbnail cache album art lives in, plus the credit Commons
   * requires be shown with it. The bytes never cross this boundary, and the
   * renderer never learns where they are on disk.
   *
   * Never throws for a missing picture. An artist with no Wikidata item, an item
   * with no image claim, a file deleted from Commons since the claim was made,
   * and bytes the artwork processor could not decode all come back as `none` —
   * which is the ordinary state of most of a library.
   */
  'artist.image': {
    request: GetArtistImageRequest
    response: ArtistImageResult
  }

  /**
   * Where the artist is on the web — homepage, Bandcamp, purchase and socials.
   *
   * Keyed on the artist for `artist.biography`'s reason, and the `url-rels` half
   * of the same MusicBrainz document `artist.relations` reads the `artist-rels`
   * half of. Cached under **D14**; the response carries only http/https URLs,
   * validated at the parse, because each one is handed to `app.openExternal` and
   * never to a `BrowserWindow` — this app has no in-app view of third-party pages.
   *
   * Never throws for an artist with no links: a page that records no outbound
   * URLs comes back as `none`, which is ordinary and not a fault.
   */
  'artist.links': {
    request: GetArtistLinksRequest
    response: ArtistLinksResult
  }

  /**
   * Agent access (W24-2, `oscine-mcp` → D36.1/D36.10): whether the local MCP
   * server is listening, why not, and who is connected. Never carries the
   * token. Followed by `agentAccess.changed`.
   */
  'agentAccess.status': { request: null; response: AgentAccessStatus }
  /** Try to listen again — after the operator freed the port, say. */
  'agentAccess.retry': { request: null; response: AgentAccessStatus }
  /**
   * The bearer token, for the operator to copy into an agent's config. Its own
   * channel so it is sent only when the section asks, never broadcast. Null
   * while access is off or before a token exists.
   */
  'agentAccess.revealToken': { request: null; response: string | null }
  /** Replace the token and end every open session (D36.1). */
  'agentAccess.regenerateToken': { request: null; response: AgentAccessStatus }
  /**
   * How a stdio-only client starts the bridge (W24-10): the app binary and the
   * bridge script, as absolute paths in this platform's form, for the Claude
   * Desktop snippet. Null when the script cannot be found in this install.
   */
  'agentAccess.bridgeLaunch': { request: null; response: AgentBridgeLaunch | null }

  /**
   * The agent change journal (W24-6, `oscine-mcp` → D36.6): recent changesets,
   * newest first, with their change and reverted counts. Followed by
   * `agentChangesets.changed`.
   */
  'agentChangesets.list': {
    request: ListAgentChangesetsRequest
    response: AgentChangesetSummary[]
  }
  /**
   * Revert one changeset, conflict-aware: a change is restored only while it
   * still holds the agent's value, so a later manual edit is skipped and
   * reported rather than overwritten. Reverting twice restores nothing new.
   */
  'agentChangesets.revert': {
    request: RevertAgentChangesetRequest
    response: AgentRevertResult
  }
}

export type IpcChannel = keyof IpcContract
export type IpcRequest<C extends IpcChannel> = IpcContract[C]['request']
export type IpcResponse<C extends IpcChannel> = IpcContract[C]['response']

/**
 * One-way channels pushed from main to the renderer.
 *
 * Kept separate from `IpcContract` because the shapes are genuinely different:
 * these have no response, and subscribing requires listener cleanup the
 * request/response path does not. Establishing the pattern here is deliberate —
 * W2-2 needs scan progress, and inventing an ad-hoc mechanism under deadline
 * pressure is how this boundary gets widened badly.
 */
export interface IpcEventContract {
  'window.maximizedChange': boolean
  /** OS fullscreen entered or left — including out-of-band (F11, Esc), so Zen mode can follow. */
  'window.fullScreenChange': boolean
  /** A system-tray menu item the renderer carries out: a transport gesture or a jump to a view. */
  'tray.command': TrayCommand
  'library.scanProgress': ScanProgress
  'library.notice': LibraryNotice
  'library.replayGainProgress': ReplayGainJobProgress
  'podcasts.downloadProgress': EpisodeDownloadProgress
  /** Cumulative progress of a running tag write-back flush — **W16-6**. */
  'tagWriteback.applyProgress': WritebackProgress
  /** Per-track rip progress, coalesced in main so a sector stream cannot freeze Cancel. */
  'cdrip.progress': RipProgress
  /**
   * Durable keys that just changed, and their new values.
   *
   * Broadcast on every write including the renderer's own, so the store applies
   * main's value rather than the one it optimistically sent — that is how a
   * repaired value gets back to the control that submitted it.
   */
  'settings.changed': SettingsChange[]
  /**
   * Quit is under way: depart the in-flight listen now.
   *
   * The accumulator lives in the renderer and holds the only copy of a listen
   * in progress, so a quit with a track playing would otherwise lose one that
   * had already earned its row. Main sends this and waits for `listens.flushed`
   * before it closes the database.
   *
   * A hard kill still loses it. That is the accepted cost of the one-write
   * design, and it is cheaper than the alternative: writing an in-flight listen
   * durably means a heartbeat into SQLite every few seconds for the entire life
   * of the app, to protect a single row.
   */
  'listens.flushRequested': null
  /**
   * A scrobbling account connected or disconnected, or its queue moved
   * (**D19**).
   *
   * `scrobble.connect` already resolves with the new connection, so this is not
   * how the pane that started a sign-in learns it succeeded. It is how every
   * *other* view learns — and how the pane learns about the two changes nobody
   * is holding a promise for: a session key Last.fm has stopped accepting,
   * which stands the account down from inside the drain worker, and a queue
   * that grew because a listen committed offline or shrank because a pass got
   * through.
   *
   * Emitted once per drain pass rather than per row, which is what makes it
   * affordable to send on a schedule the operator never asked for.
   */
  'scrobble.statusChanged': ScrobbleTargetStatus[]
  /**
   * The updater's status moved — a check finished, a download advanced, an
   * error landed. Broadcast rather than sender-only: there is one window, and
   * the island hydrates from `update.status` then follows this.
   */
  'update.changed': UpdateStatus
  /**
   * Noctalia sync moved — a new palette, a bad write, the source switched. The
   * theme hydrates from `theme.noctaliaStatus` then follows this.
   */
  'theme.noctaliaChanged': NoctaliaStatus
  /**
   * Agent access moved — the listener started, stopped or failed, a session
   * opened or closed, an agent write began or ended (W24-2). Drives the
   * Settings section and the title-bar indicator.
   */
  'agentAccess.changed': AgentAccessStatus
  /**
   * A changeset opened, recorded changes, ended or was reverted (W24-6). No
   * payload: the Settings list refetches its page.
   */
  'agentChangesets.changed': null
  /**
   * Playlists, corrections or user tags changed under the renderer (**D36.9**,
   * W24-3). Sent by the write services themselves, once per committed call —
   * never once per row — naming the affected ids by kind. The renderer
   * refetches what is named, and ignores `origin: 'renderer'`: its own writes
   * already applied their results locally.
   */
  'library.changed': LibraryChanged
}

export type IpcEventChannel = keyof IpcEventContract
export type IpcEventPayload<E extends IpcEventChannel> = IpcEventContract[E]

/**
 * Every channel name, as values.
 *
 * Declared `satisfies` the key unions so adding a channel to a contract without
 * listing it here is a compile error. Main iterates these to assert at startup
 * that no channel was left unhandled.
 */
export const IPC_CHANNELS = [
  'window.minimize',
  'window.toggleMaximize',
  'window.isMaximized',
  'window.close',
  'window.setFullScreen',
  'window.isFullScreen',
  'window.tilingWindowManager',
  'app.getVersion',
  'app.getGpuCapability',
  'app.openExternal',
  'app.quit',
  'update.status',
  'update.check',
  'update.download',
  'update.install',
  'library.addRoot',
  'library.listRoots',
  'library.scanRoot',
  'library.listArtists',
  'library.listAlbums',
  'library.listArtistIds',
  'library.listAlbumIds',
  'library.listTagFacets',
  'library.listTracks',
  'library.listTrackIds',
  'library.listTrackGroups',
  'library.orderTrackIds',
  'library.getTracksByIds',
  'library.getRelated',
  'library.trackFacets',
  'library.removeRoot',
  'library.getTrackAudioMetadata',
  'library.getTrackFormatDetail',
  'library.getTrackFileUrl',
  'lyrics.get',
  'library.startReplayGain',
  'library.getReplayGainJob',
  'library.getReplayGainSummary',
  'library.cancelReplayGain',
  'library.resumeReplayGain',
  'library.stageComputedReplayGain',
  'overrides.getEditState',
  'overrides.set',
  'overrides.clear',
  'overrides.discard',
  'tagOverrides.set',
  'tagOverrides.revert',
  'tagOverrides.getEditState',
  'tagWriteback.preview',
  'tagWriteback.pending',
  'tagWriteback.apply',
  'tagWriteback.cancelApply',
  'cdrip.listDrives',
  'cdrip.readToc',
  'cdrip.start',
  'cdrip.cancel',
  'cdrip.lookup',
  'cdrip.validateDestination',
  'cdrip.pickArtwork',
  'cdrip.proposeArtwork',
  'cdrip.pickDestination',
  'cdrip.unfinished',
  'cdrip.resume',
  'cdrip.dismiss',
  'artwork.setFromDialog',
  'artwork.setFromBytes',
  'artwork.clear',
  'artwork.revert',
  'artwork.searchCovers',
  'artwork.applyRemoteCover',
  'history.record',
  'history.list',
  'history.clear',
  'listens.record',
  'listens.flushed',
  'stats.rebuildCounters',
  'stats.query',
  'stats.summary',
  'stats.overTime',
  'favorites.toggle',
  'favorites.state',
  'favorites.list',
  'favorites.listIds',
  'favorites.byArtist',
  'favorites.remove',
  'search.query',
  'favorites.togglePlaylist',
  'favorites.playlistState',
  'favorites.listPlaylists',
  'favorites.toggleArtist',
  'favorites.artistState',
  'favorites.listArtists',
  'tags.list',
  'tags.forTrack',
  'tags.forTracks',
  'tags.forArtist',
  'tags.add',
  'tags.remove',
  'tags.rename',
  'tags.suggest',
  'library.recentlyAddedAlbums',
  'playlists.list',
  'playlists.create',
  'playlists.rename',
  'playlists.delete',
  'playlists.reorder',
  'playlists.listEntries',
  'playlists.listEntryIds',
  'playlists.listEntryGroups',
  'playlists.addTracks',
  'playlists.moveEntries',
  'playlists.removeEntries',
  'playlists.setKind',
  'playlists.setBrief',
  'playlists.listExclusions',
  'playlists.clearExclusions',
  'playlists.saveSnapshot',
  'playlists.exportM3u8',
  'discover.shelves',
  'discover.saveShelf',
  'podcasts.list',
  'podcasts.get',
  'podcasts.subscribe',
  'podcasts.unsubscribe',
  'podcasts.refresh',
  'podcasts.refreshAll',
  'podcasts.listEpisodes',
  'podcasts.listRecent',
  'podcasts.getEpisodes',
  'podcasts.downloadEpisode',
  'podcasts.cancelDownload',
  'podcasts.deleteDownload',
  'podcasts.clearDownloads',
  'podcasts.setPlayed',
  'podcasts.setAutoDownload',
  'podcasts.setKeepLast',
  'podcasts.importOpml',
  'podcasts.getEpisodeFileUrl',
  'podcasts.getEpisodeAudioMetadata',
  'podcasts.searchCatalog',
  'podcasts.recommend',
  'podcasts.browseCategory',
  'settings.getAll',
  'settings.getOverrides',
  'settings.listAssignments',
  'settings.set',
  'settings.reset',
  'settings.exportProfile',
  'settings.readProfile',
  'settings.importProfile',
  'theme.export',
  'theme.listInstalled',
  'theme.keepCurrent',
  'theme.import',
  'theme.revealFolder',
  'theme.noctaliaStatus',
  'theme.noctaliaRetry',
  'theme.noctaliaSetup',
  'net.cancelScope',
  'scrobble.status',
  'scrobble.connect',
  'scrobble.cancelConnect',
  'scrobble.disconnect',
  'scrobble.retry',
  'presence.update',
  'tray.nowPlaying',
  'artist.resolve',
  'artist.searchCandidates',
  'artist.setMbid',
  'artist.clearMbid',
  'artist.biography',
  'artist.relations',
  'artist.image',
  'artist.links',
  'agentAccess.status',
  'agentAccess.retry',
  'agentAccess.revealToken',
  'agentAccess.regenerateToken',
  'agentAccess.bridgeLaunch',
  'agentChangesets.list',
  'agentChangesets.revert'
] as const satisfies readonly IpcChannel[]

export const IPC_EVENT_CHANNELS = [
  'window.maximizedChange',
  'window.fullScreenChange',
  'tray.command',
  'library.scanProgress',
  'library.notice',
  'library.replayGainProgress',
  'podcasts.downloadProgress',
  'tagWriteback.applyProgress',
  'cdrip.progress',
  'settings.changed',
  'listens.flushRequested',
  'scrobble.statusChanged',
  'update.changed',
  'theme.noctaliaChanged',
  'agentAccess.changed',
  'agentChangesets.changed',
  'library.changed'
] as const satisfies readonly IpcEventChannel[]

/**
 * Compile-time proof that `IPC_CHANNELS` covers the contract in both directions.
 * If a channel is added to `IpcContract` but not to the array, `Exclude` leaves
 * a residue and this alias stops being `never`, failing the assignment below.
 */
type UnlistedChannel = Exclude<IpcChannel, (typeof IPC_CHANNELS)[number]>
type UnlistedEventChannel = Exclude<IpcEventChannel, (typeof IPC_EVENT_CHANNELS)[number]>

const _allChannelsListed: UnlistedChannel extends never ? true : never = true
const _allEventChannelsListed: UnlistedEventChannel extends never ? true : never = true
void _allChannelsListed
void _allEventChannelsListed

/** The scheme registered in main to serve track bytes. */
export const TRACK_SCHEME = 'oscine'

/**
 * Builds the opaque URL for a track. Lives in shared so main and the renderer
 * cannot disagree about its shape.
 */
export function trackUrl(trackId: number): string {
  return `${TRACK_SCHEME}://track/${trackId}`
}

/** Opaque URL for a downloaded episode's bytes. */
export function episodeUrl(episodeId: number): string {
  return `${TRACK_SCHEME}://episode/${episodeId}`
}

/** The `oscine:` hostname that proxies remote catalogue thumbnails. */
export const CATALOG_ARTWORK_HOST = 'catalog-artwork'

/**
 * Hosts main is willing to proxy remote artwork from.
 *
 * Apple's CDN (`mzstatic.com`) is Podcast Discover's thumbnail host and, since
 * **W7-17**, also the iTunes album-cover fallback the edit-time picker draws its
 * previews from. The Cover Art Archive (`coverartarchive.org`) and the archive
 * it 307-redirects the bytes to (`archive.org`, i.e. `ia*.us.archive.org`) are
 * the picker's primary source. Nothing else: this list is the whole set of
 * origins the proxy — and, since W7-17, the apply path — will reach, so the
 * renderer cannot point either at an arbitrary host.
 *
 * A leading dot on each suffix check is the load-bearing character — without it
 * `notmzstatic.com` matches `mzstatic.com`.
 */
export function isCatalogArtworkHost(hostname: string): boolean {
  return (
    hostname === 'mzstatic.com' ||
    hostname.endsWith('.mzstatic.com') ||
    hostname === 'coverartarchive.org' ||
    hostname.endsWith('.coverartarchive.org') ||
    hostname === 'archive.org' ||
    hostname.endsWith('.archive.org')
  )
}

/**
 * Re-addresses a catalogue thumbnail so it is fetched by main rather than by
 * the renderer.
 *
 * D14 says nothing leaves the machine except from main, and an `<img>` pointed
 * at Apple's CDN is the renderer opening a socket — it leaks the operator's IP
 * to Apple on every Discover tab open, and it forces a remote origin into
 * `img-src`. Routing through the existing custom protocol keeps both closed.
 *
 * The remote address rides in a query parameter rather than a path segment
 * because `URL` round-trips exactly one of those unambiguously; a `/` inside
 * the value needs no hand-rolled encoding. Returns null for anything off the
 * allowlist so callers render their own placeholder instead of a broken image.
 */
export function catalogArtworkUrl(remote: string | null | undefined): string | null {
  if (!remote) return null
  let target: URL
  try {
    target = new URL(remote)
  } catch {
    return null
  }
  if (target.protocol !== 'https:' || !isCatalogArtworkHost(target.hostname)) return null
  return `${TRACK_SCHEME}://${CATALOG_ARTWORK_HOST}/?u=${encodeURIComponent(target.toString())}`
}

/** The hash segment standing in for an album that has no cover of its own. */
const MISSING_ARTWORK = 'missing'

/**
 * Builds a closed artwork route. `missing` is a real route backed by the
 * built-in placeholder, so views never need a filesystem path or data payload.
 */
export function artworkUrl(hash: string | null, variant: ArtworkVariant): string {
  return `${TRACK_SCHEME}://artwork/${hash ?? MISSING_ARTWORK}/${variant}`
}

/**
 * Whether a route points at real cover art rather than the placeholder.
 *
 * Views that simply show artwork never need this — the placeholder is a real
 * image and that is the whole point of it. Decoration does: a blurred blow-up
 * of a flat grey square is noise, so a caller using the cover as a backdrop
 * wants to render nothing at all instead.
 */
export function hasArtwork(url: string): boolean {
  return !url.startsWith(`${TRACK_SCHEME}://artwork/${MISSING_ARTWORK}/`)
}
