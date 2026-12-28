import type {
  GetTracksByIdsQuery,
  LibraryOverview,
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
  ScanSummary,
  TagFacet,
  Track,
  TrackAudioMetadata,
  TrackFacets,
  TrackFormatDetail
} from '@shared/library'
import type { LyricsDocument } from '@shared/lyrics'
import type { RelatedQuery, RelatedResult } from '@shared/related'
import type { AlbumCard } from '@shared/albums'
import type { DiscoverRecipeId, DiscoverShelvesResult } from '@shared/discover'
import type { OverrideEditState, OverrideField, OverridePatch } from '@shared/overrides'
import type { TagFieldEditState, TagFieldKey, TagFieldPatch } from '@shared/tagFields'
import type { WritebackField } from '@shared/tagWriteback'
import type { ArtworkRef } from '@shared/artwork'
import type {
  AgentAlbum,
  AgentAlbumQuery,
  AgentArtist,
  AgentArtistQuery,
  AgentTrack,
  AgentTrackField,
  AgentTrackQuery,
  IssueCheck,
  IssueGroups,
  IssueSummary,
  Page
} from './agentReads'

/**
 * Everything the IPC layer needs from the library, and nothing more.
 *
 * The seam exists so W1-3 could land a complete, typed boundary before W2 had a
 * database behind it. W2-2 supplied the implementation — `SqliteLibraryService`
 * — and, as intended, the contract, the validation and the preload bridge did
 * not move.
 */
export interface LibraryService {
  addRoot(): Promise<LibraryRoot | null>
  listRoots(): Promise<LibraryRoot[]>
  /**
   * Counts, formats, roots by name and per-field coverage (W24-1). Read by the
   * agent surface (`src/main/mcp/`), not by IPC: roots come back by label, so
   * the result is safe to hand across D36.3's no-absolute-path boundary.
   */
  overview(): Promise<LibraryOverview>
  /**
   * The agent's structured reads — **W24-4** (D36.4). Effective values, a
   * caller-chosen field list, roots by name and paths relative to them. Like
   * `overview`, read by `src/main/mcp/` and not by IPC.
   */
  findTracks(query: AgentTrackQuery): Promise<Page<AgentTrack>>
  getAgentTracks(ids: readonly number[], fields: readonly AgentTrackField[]): Promise<AgentTrack[]>
  findAlbums(query: AgentAlbumQuery): Promise<Page<AgentAlbum>>
  findArtists(query: AgentArtistQuery): Promise<Page<AgentArtist>>
  issueSummary(): Promise<IssueSummary>
  findIssues<C extends IssueCheck>(check: C): Promise<IssueGroups[C][]>
  scanRoot(rootId: number): Promise<ScanSummary>
  /**
   * Forgets a library folder and returns the roots that are left.
   *
   * Never touches the filesystem. The tracks go, and with them their play
   * history and any playlist entries pointing at them — all by cascade, which
   * is why the confirmation in the renderer says so.
   *
   * Returns the remaining roots rather than nothing, so a caller that has just
   * changed the list does not have to ask what it now is.
   */
  removeRoot(rootId: number): Promise<LibraryRoot[]>
  listArtists(query: ListFacetsQuery): Promise<ListArtistsResult>
  listAlbums(query: ListFacetsQuery): Promise<ListAlbumsResult>
  /**
   * The unified genre/tag browse vocabulary under the current predicate (W15-5).
   * Unpaged; narrowed by the same filters the artist/album facets are.
   */
  listTagFacets(query: ListTagFacetsQuery): Promise<TagFacet[]>
  /**
   * The same two windows, ids only.
   *
   * Serves a facet Shift-range over pages the pane never loaded, and — by taking
   * a selection as its own filter — prunes one dimension when another narrows.
   */
  listArtistIds(query: ListFacetIdsQuery): Promise<ListFacetIdsResult>
  listAlbumIds(query: ListFacetIdsQuery): Promise<ListFacetIdsResult>
  listTracks(query: ListTracksQuery): Promise<ListTracksResult>
  /**
   * The same window as `listTracks`, ids only.
   *
   * Exists so the renderer can resolve a range selection spanning pages it has
   * never loaded without paying for — or retaining — the display rows.
   */
  listTrackIds(query: ListTrackIdsQuery): Promise<ListTrackIdsResult>
  listTrackGroups(query: ListTrackGroupsQuery): Promise<ListTrackGroupsResult>
  /** Orders an arbitrary id set the way the track list would. Ignores filters. */
  orderTrackIds(query: OrderTrackIdsQuery): Promise<number[]>
  /** Display rows for an id list the caller already ordered. */
  getTracksByIds(query: GetTracksByIdsQuery): Promise<Track[]>
  /** The album and album-artist a track sits in — the Tags pane's batch scope. */
  trackFacets(trackId: number): Promise<TrackFacets>
  /**
   * The metadata editor's prefill for a batch of tracks — **W16 (editor)**.
   *
   * Each field's effective value across the selection, folded to a shared value
   * or "mixed", plus whether a correction already stands on it.
   */
  getOverrideEditState(trackIds: readonly number[]): Promise<OverrideEditState>
  /**
   * Applies a metadata edit — D7's correction layer, made live.
   *
   * Materialises each changed field into the display rows (so the edit shows at
   * once, and a corrected artist/album re-groups and re-facets the browse) and
   * records it in `track_overrides` for the write-back review and flush. Never
   * touches a file.
   */
  setOverrides(request: { trackIds: readonly number[]; patch: OverridePatch }): Promise<void>
  /** Reverts the named fields on a batch to what the files currently hold. */
  clearOverrides(request: {
    trackIds: readonly number[]
    fields: readonly OverrideField[]
  }): Promise<void>
  /** The tracks with an unwritten correction — the write-back's pending set (W16). */
  pendingWritebackTrackIds(): Promise<number[]>
  /** Reverts every edit the review offers on these tracks — the "discard all" gate (W16). */
  discardOverrides(trackIds: readonly number[]): Promise<void>
  /**
   * Applies a generic tag edit to a batch — **W16-15**. Records each field in
   * `track_tag_overrides` (a value sets, `null` clears the frame on flush) and
   * touches nothing else: no display row, no browse re-key, no file.
   */
  setTagOverrides(request: { trackIds: readonly number[]; patch: TagFieldPatch }): Promise<void>
  /** Drops the named generic corrections on a batch — back to each file's value. */
  revertTagOverrides(request: {
    trackIds: readonly number[]
    fields: readonly TagFieldKey[]
  }): Promise<void>
  /**
   * The generic fields' prefill for a batch — **W16-17**. Reads every admitted
   * field from each file through taglib (nothing generic is indexed), overlays
   * the corrections, and folds the batch. Bounded by the caller.
   */
  getTagFieldEditState(trackIds: readonly number[]): Promise<TagFieldEditState>
  /** Retires a track's just-flushed override columns after a write-back (W16-6/7). */
  retireWrittenOverrides(
    trackId: number,
    fields: readonly WritebackField[],
    readAt?: number
  ): Promise<void>
  /**
   * Ingests a cover the operator picks from a native dialog — **W16-10**.
   *
   * Opens the OS image picker, reads the chosen file, validates and stores it,
   * and writes one `set` override per track (Decision C). `null` when the
   * operator cancels the dialog; a typed error when the file is not a usable
   * image. No image bytes ever reach the renderer.
   */
  setArtworkFromDialog(trackIds: readonly number[]): Promise<ArtworkRef | null>
  /**
   * Ingests operator-supplied image bytes from a drag/drop/paste gesture —
   * **W16-10**. The identical validate-store-fan-out path as the dialog; the
   * declared `mime` is advisory and re-sniffed from the bytes in main.
   */
  setArtworkFromBytes(
    trackIds: readonly number[],
    bytes: Uint8Array,
    mime: string
  ): Promise<ArtworkRef>
  /** Sets the tri-state clear (cover removed on flush) on a batch — **W16-10**. */
  clearArtwork(trackIds: readonly number[]): Promise<void>
  /** Drops the artwork override on a batch — back to the file's cover (W16-10). */
  revertArtwork(trackIds: readonly number[]): Promise<void>
  /**
   * Albums by arrival, newest first — the Quick Menu's Recent Additions
   * (**D25/D26**). Ordered by `MAX(indexed_at)` over each album's tracks and
   * never by `mtime`, so a rescan does not reorder the list. A bare capped array
   * computed on open, not a paged collection.
   */
  recentlyAddedAlbums(limit: number): Promise<AlbumCard[]>
  /**
   * Catalog and neighbourhood relations for one track (W7-5).
   *
   * `null` means the seed track is gone; a result with no sections means it is
   * present and genuinely relates to nothing, which the pane renders
   * differently. Local index only — this channel reaches no network, and in
   * phase 1 there is none to reach.
   */
  getRelated(query: RelatedQuery): Promise<RelatedResult | null>
  /**
   * Today's Discover shelves — named local recipes over the library and the
   * listens log (**D20**). Clock is main's; tests call `compose` with `nowMs`
   * directly.
   */
  discoverShelves(): Promise<DiscoverShelvesResult>
  /**
   * Snapshot one shelf from the last `discover.shelves` result as a name and
   * an ordered track-id list — **D20**. Does not write a playlist; the IPC
   * handler hands those to `playlists.create` / `playlists.addTracks`.
   */
  discoverSaveShelf(recipeId: DiscoverRecipeId): Promise<{ name: string; trackIds: number[] }>
  /** Metadata-only lookup used by the renderer's pre-fetch R1 admission guard. */
  getTrackAudioMetadata(trackId: number): Promise<TrackAudioMetadata | null>
  /**
   * Re-reads one file's format block for the signal readout.
   *
   * Goes to the file rather than to the index because these fields are not
   * indexed — see `TrackFormatDetail`. `null` means the track is no longer in
   * the library; a file that is indexed but unreadable rejects, because those
   * are different states and the pane says so.
   */
  getTrackFormatDetail(trackId: number): Promise<TrackFormatDetail | null>
  /**
   * Resolves one track's lyrics through the tier chain (sidecar, embedded, and
   * later network). `null` means no tier had lyrics — or the track is no longer
   * in the library. Never rejects for a missing or moved file; that is "no
   * lyrics", not an error.
   */
  getLyrics(trackId: number): Promise<LyricsDocument | null>
  /**
   * Absolute path for a track id, or `null` if unknown.
   *
   * Only ever called inside main — by the `oscine://` protocol handler. The
   * return value never crosses IPC.
   */
  resolveTrackPath(trackId: number): Promise<string | null>
  /**
   * Queues a ReplayGain job — the whole library, or (W25-7) the named tracks
   * and whole albums, optionally forced over existing values.
   */
  startReplayGain(request?: ReplayGainStartRequest): Promise<ReplayGainJobProgress>
  getReplayGainJob(): Promise<ReplayGainJobProgress | null>
  getReplayGainSummary(): Promise<ReplayGainSummary>
  cancelReplayGain(jobId: number): Promise<ReplayGainJobProgress>
  resumeReplayGain(jobId: number): Promise<ReplayGainJobProgress>
  /**
   * Stages computed ReplayGain into `track_tag_overrides` for the write-back
   * review — **W25-4**, `oscine-replaygain` Decisions C, D, F. No `albumIds`
   * means every eligible album plus every computed single.
   */
  stageComputedReplayGain(request: { albumIds?: readonly number[] }): Promise<ReplayGainStageResult>
}
