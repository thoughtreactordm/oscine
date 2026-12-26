import type Database from 'better-sqlite3'
import { readFile, stat } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'
import { OscineError } from '@shared/errors'
import type { ArtworkRef } from '@shared/artwork'
import {
  MAX_TRACK_ID_PAGE,
  type GetTracksByIdsQuery,
  type LibraryNotice,
  type LibraryOverview,
  type LibraryRoot,
  type LibraryWatchMode,
  type ListAlbumsResult,
  type ListArtistsResult,
  type ListFacetIdsQuery,
  type ListFacetIdsResult,
  type ListFacetsQuery,
  type ListTagFacetsQuery,
  type ListTrackGroupsQuery,
  type ListTrackGroupsResult,
  type ListTrackIdsQuery,
  type ListTrackIdsResult,
  type ListTracksQuery,
  type ListTracksResult,
  type OrderTrackIdsQuery,
  type ReplayGainJobProgress,
  type ReplayGainStageResult,
  type ReplayGainStartRequest,
  type ReplayGainSummary,
  type ScanProgress,
  type ScanSummary,
  type TagFacet,
  type Track,
  type TrackAudioMetadata,
  type TrackFacets,
  type TrackFormatDetail
} from '@shared/library'
import type { LyricsDocument } from '@shared/lyrics'
import type { RelatedQuery, RelatedResult } from '@shared/related'
import type { AlbumCard } from '@shared/albums'
import type { DiscoverRecipeId, DiscoverShelvesResult } from '@shared/discover'
import {
  OVERRIDE_FIELDS,
  type OverrideEditState,
  type OverrideField,
  type OverridePatch
} from '@shared/overrides'
import {
  isEditableTagField,
  isFlushableTagField,
  prefillTagFieldKeys,
  REPLAYGAIN_TAG_KEYS,
  TAG_FIELDS,
  tagField,
  type TagFieldEditState,
  type TagFieldKey,
  type TagFieldPatch
} from '@shared/tagFields'
import { isGroupedWritebackField, type WritebackField } from '@shared/tagWriteback'
import { buildRelated } from './related'
import { DiscoverEngine, expandShelfTrackIds, snapshotShelf } from './discover'
import {
  readTrackFormatDetail,
  readTrackTags,
  type FormatDetailReader,
  type MetadataReader,
  type TrackTags
} from './metadata'
import type { EmbeddedArtworkReader } from './metadata'
import { readSidecarLyrics } from './lyrics/sidecar'
import { resolveLyrics } from './lyrics/service'
import type { LyricsNetworkService } from './lyrics/network'
import { reconcilePaths, scanRoot } from './scanner'
import { LibraryStore, type RootConflict, type RootRow } from './store'
import { TagOverrideStore } from './overrides/tagOverrides'
import {
  buildTagFieldEditState,
  tagFieldEditRow,
  type TagFieldEditRow
} from './overrides/editState'
import { readTagFields, type TagFieldReader } from './writeback/genericFields'
import { ArtworkCacheService, isArtworkSidecarPath } from './artwork'
import { createArtworkOriginalsStore, type ArtworkOriginalsStore } from './artworkOriginals'
import type { ArtworkImageProcessor } from './artworkProcessor'
import { resolveArtworkIntent, type ArtworkWriteIntent } from './writeback/writer'
import { RootDirectoryWatcher, type DirectoryWatchAdapter, type WatchMode } from './watcher'
import type { LibraryService } from './service'
import type { ReplayGainAnalyzer } from '../replaygain/analyzer'
import { ReplayGainJobService } from '../replaygain/jobService'
import { ReplayGainStagingService } from '../replaygain/staging'
import { applyFlushedReplayGain } from '../replaygain/afterFlush'
import { ingestRippedTracks } from '../cdrip/ingest'
import { toRelPath } from '../db/paths'
import { NO_LIBRARY_CHANGES, type LibraryChangeNotifier } from './changes'
import {
  AgentReadStore,
  type AgentAlbum,
  type AgentAlbumQuery,
  type AgentArtist,
  type AgentArtistQuery,
  type AgentTrack,
  type AgentTrackField,
  type AgentTrackQuery,
  type IssueCheck,
  type IssueGroups,
  type IssueSummary,
  type Page
} from './agentReads'

/**
 * The database-backed library.
 *
 * Electron appears nowhere in this file. The two things that genuinely need it —
 * the folder picker and the channel progress travels down — arrive as functions,
 * so the whole add-root-and-scan flow can be driven from a test with a temp
 * directory and no application. `src/main/index.ts` supplies the real ones.
 */
export interface SqliteLibraryDeps {
  db: Database.Database
  /** Opens the OS folder picker. Resolves `null` when the user cancels. */
  pickFolder: () => Promise<string | null>
  /**
   * Opens the OS image picker for a cover ingest — **W16-10**. Resolves the
   * chosen absolute path, or `null` when the operator cancels. Injected like
   * `pickFolder` so this file stays Electron-free and testable against a temp
   * directory; `src/main/index.ts` supplies the real one.
   */
  pickImageFile?: () => Promise<string | null>
  /** Pushes a progress event at the renderer. */
  onProgress: (progress: ScanProgress) => void
  /** Pushes durable ReplayGain job progress at the renderer. */
  onReplayGainProgress?: (progress: ReplayGainJobProgress) => void
  /** Pushes actionable lifecycle findings at the renderer. */
  onNotice?: (notice: LibraryNotice) => void
  /** Overridable so tests need no audio files. */
  readMetadata?: MetadataReader
  /** The same, for the readout pane's on-demand format lookup. */
  readFormatDetail?: FormatDetailReader
  /** The generic fields' on-demand taglib read (W16-17), for the editor's prefill. */
  readTagFields?: TagFieldReader
  /**
   * Tier 1 of the lyrics chain: the sidecar `.lrc` reader. Overridable so lyrics
   * tests need no files on disk; production uses the fs-backed reader.
   */
  readSidecarLyrics?: (audioAbsPath: string) => Promise<LyricsDocument | null>
  /**
   * Tier 2 of the lyrics chain: the file's embedded lyrics as raw text.
   * Defaults to reusing {@link readMetadata} — the same on-demand `parseFile`,
   * whose `TrackTags.lyrics` is exactly this field — so no second reader or scan
   * column is introduced. Overridable for tests.
   */
  readEmbeddedLyrics?: (audioAbsPath: string) => Promise<string | null>
  /**
   * Tier 3 of the lyrics chain: the cache-wrapped LRCLIB lookup (W17-4).
   * Assembled once in `index.ts` with the shared net client and cache, and
   * injected so the local tiers stay testable without a socket. Omitted and the
   * chain ends after the two local tiers, exactly as it did before W17-4.
   */
  lyricsNetwork?: LyricsNetworkService
  /** Enables the derived artwork service. Omitted by tests that do not exercise it. */
  artworkCacheDir?: string
  /**
   * Enables W16-9's override-originals store, held alongside the reconcile pass
   * so a satisfied artwork override retires and its bytes are GC'd. Omitted and
   * the artwork override reconcile is skipped.
   */
  artworkOriginalsDir?: string
  readArtwork?: EmbeddedArtworkReader
  artworkProcessor?: ArtworkImageProcessor
  /**
   * Thumbnail hashes referenced from outside `library.db`.
   *
   * W7-13's artist photographs share the artwork directory but are referenced
   * from `cache.db`, so the prune has to be told about them or it deletes them
   * on the next reconcile. Passed straight through; see `ArtworkCacheDeps`.
   */
  externalArtworkReferences?: () => Iterable<string>
  /** Cross-platform watcher test seam. */
  watchAdapter?: DirectoryWatchAdapter
  watchDebounceMs?: number
  watchSettleMs?: number
  /** Test seam; production uses the packaged worker-thread adapter. */
  createReplayGainAnalyzer?: () => ReplayGainAnalyzer
  /**
   * Reads `audio.replayGainComputeWhenMissing`.
   *
   * A predicate rather than the settings service, so this stays a library
   * service that happens to be told one thing rather than one that can reach
   * every key. Omitting it means the job is always allowed, which is what the
   * tests want.
   */
  canComputeReplayGain?: () => boolean
  /**
   * Announces each committed correction write as `library.changed` (D36.9).
   * Silent when omitted, which is what most tests want.
   */
  changes?: LibraryChangeNotifier
}

function conflictMessage(conflict: RootConflict): string {
  switch (conflict.relation) {
    case 'same':
      return 'That folder is already in your library.'
    // Both nesting cases would index the same files under two roots, giving
    // every affected track two ids and two rows in every list.
    case 'inside':
      return 'That folder is inside one already in your library.'
    case 'contains':
      return 'That folder contains one already in your library. Remove the inner folder first.'
  }
}

function toLibraryRoot(row: RootRow, watchMode: LibraryWatchMode): LibraryRoot {
  return {
    id: row.id,
    path: row.path,
    addedAt: new Date(row.addedAt).toISOString(),
    trackCount: row.trackCount,
    watchMode
  }
}

export class SqliteLibraryService implements LibraryService {
  private readonly store: LibraryStore
  private readonly agentReads: AgentReadStore
  private readonly tagOverrides: TagOverrideStore
  private readonly readMetadata: MetadataReader
  private readonly readFormatDetail: FormatDetailReader
  private readonly readTagFields: TagFieldReader
  private readonly readSidecarLyrics: (audioAbsPath: string) => Promise<LyricsDocument | null>
  private readonly readEmbeddedLyrics: (audioAbsPath: string) => Promise<string | null>
  private readonly lyricsNetwork: LyricsNetworkService | null
  private readonly replayGain: ReplayGainJobService
  private readonly replayGainStaging: ReplayGainStagingService
  private readonly watcher: RootDirectoryWatcher
  private readonly artwork: ArtworkCacheService | null
  private readonly originals: ArtworkOriginalsStore | null
  private readonly discover: DiscoverEngine
  private readonly changes: LibraryChangeNotifier
  private readonly watchModes = new Map<number, LibraryWatchMode>()
  private readonly degradedRoots = new Set<number>()
  private readonly watchQueues = new Map<number, Promise<void>>()
  private artworkQueue: Promise<void> = Promise.resolve()
  private initialized = false
  private closing = false

  /**
   * Scans currently running, keyed by root.
   *
   * Two scans of one root would race on the same rows for no benefit, and the
   * flow makes it easy to ask for: `addRoot` starts one in the background, and
   * nothing stops the renderer calling `scanRoot` on it a moment later. Sharing
   * the in-flight promise makes the second call wait for the first rather than
   * duplicating it.
   */
  private readonly inFlight = new Map<number, Promise<ScanSummary>>()

  constructor(private readonly deps: SqliteLibraryDeps) {
    this.store = new LibraryStore(deps.db)
    this.agentReads = new AgentReadStore(deps.db)
    this.tagOverrides = new TagOverrideStore(deps.db)
    this.discover = new DiscoverEngine(deps.db)
    this.changes = deps.changes ?? NO_LIBRARY_CHANGES
    this.readMetadata = deps.readMetadata ?? readTrackTags
    this.readFormatDetail = deps.readFormatDetail ?? readTrackFormatDetail
    this.readTagFields = deps.readTagFields ?? readTagFields
    this.readSidecarLyrics = deps.readSidecarLyrics ?? ((path) => readSidecarLyrics(path))
    // The embedded tier reuses the metadata reader: `TrackTags.lyrics` is the
    // file's embedded lyrics, so there is one on-demand `parseFile`, not two.
    this.readEmbeddedLyrics =
      deps.readEmbeddedLyrics ?? (async (path) => (await this.readMetadata(path)).lyrics)
    this.lyricsNetwork = deps.lyricsNetwork ?? null
    this.originals = deps.artworkOriginalsDir
      ? createArtworkOriginalsStore({ dir: deps.artworkOriginalsDir })
      : null
    this.artwork = deps.artworkCacheDir
      ? new ArtworkCacheService({
          store: this.store,
          cacheDir: deps.artworkCacheDir,
          ...(this.originals ? { originals: this.originals } : {}),
          ...(deps.readArtwork ? { readArtwork: deps.readArtwork } : {}),
          ...(deps.artworkProcessor ? { processor: deps.artworkProcessor } : {}),
          ...(deps.externalArtworkReferences
            ? { externalReferences: deps.externalArtworkReferences }
            : {})
        })
      : null
    this.replayGain = new ReplayGainJobService({
      db: deps.db,
      onProgress: deps.onReplayGainProgress ?? (() => {}),
      onStagedCleared: (trackIds) => this.changes.notify({ tagOverrides: trackIds }),
      ...(deps.createReplayGainAnalyzer ? { createAnalyzer: deps.createReplayGainAnalyzer } : {}),
      ...(deps.canComputeReplayGain ? { canCompute: deps.canComputeReplayGain } : {})
    })
    this.replayGainStaging = new ReplayGainStagingService(deps.db)
    this.watcher = new RootDirectoryWatcher({
      ...(deps.watchAdapter ? { adapter: deps.watchAdapter } : {}),
      ...(deps.watchDebounceMs !== undefined ? { debounceMs: deps.watchDebounceMs } : {}),
      ...(deps.watchSettleMs !== undefined ? { settleMs: deps.watchSettleMs } : {}),
      onPaths: (rootId, paths) => this.queueWatchReconcile(rootId, paths),
      onModeChange: (rootId, mode, error) => this.setWatchMode(rootId, mode, error),
      onFinding: ({ rootId, path, error }) => {
        console.warn(`[watch] root ${rootId} skipped ${path}:`, error)
      }
    })
  }

  /**
   * Performs the cheap startup reconciliation, then attaches live watchers.
   * Idempotent so application lifecycle wiring cannot duplicate subscriptions.
   */
  async initialize(): Promise<void> {
    if (this.initialized) return
    this.initialized = true
    await Promise.all(
      this.store.listRoots().map(async (root) => {
        this.watchModes.set(root.id, 'starting')
        await this.startScan(root.id, true)
      })
    )
  }

  async addRoot(): Promise<LibraryRoot | null> {
    const picked = await this.deps.pickFolder()
    if (picked === null) return null

    // Normalised before it is compared or stored, so `.` and `..` segments and
    // a trailing separator cannot make one folder look like two.
    const path = resolve(picked)

    try {
      const info = await stat(path)
      if (!info.isDirectory()) {
        throw new OscineError('invalid-request', 'That is not a folder.')
      }
    } catch (error) {
      if (error instanceof OscineError) throw error
      throw new OscineError('io-error', 'That folder could not be opened.')
    }

    const conflict = this.store.findRootConflict(path)
    if (conflict) throw new OscineError('conflict', conflictMessage(conflict))

    // `basename` is empty for a drive root such as `C:\`, where the path itself
    // is the only sensible label.
    const root = this.store.insertRoot(path, basename(path) || path, Date.now())

    // Deliberately not awaited: a scan of a real library takes minutes, and the
    // renderer is waiting on this call to render the new root. Progress arrives
    // on `library.scanProgress`, and the final event carries `done`.
    void this.startScan(root.id).catch((error: unknown) => {
      console.error(`[scan] root ${root.id} failed:`, error)
    })

    return toLibraryRoot(root, 'starting')
  }

  async listRoots(): Promise<LibraryRoot[]> {
    return this.store
      .listRoots()
      .map((root) => toLibraryRoot(root, this.watchModes.get(root.id) ?? 'starting'))
  }

  async overview(): Promise<LibraryOverview> {
    return this.store.libraryOverview()
  }

  async findTracks(query: AgentTrackQuery): Promise<Page<AgentTrack>> {
    return this.agentReads.findTracks(query)
  }

  async getAgentTracks(
    ids: readonly number[],
    fields: readonly AgentTrackField[]
  ): Promise<AgentTrack[]> {
    return this.agentReads.getTracks(ids, fields)
  }

  async findAlbums(query: AgentAlbumQuery): Promise<Page<AgentAlbum>> {
    return this.agentReads.findAlbums(query)
  }

  async findArtists(query: AgentArtistQuery): Promise<Page<AgentArtist>> {
    return this.agentReads.findArtists(query)
  }

  async issueSummary(): Promise<IssueSummary> {
    return this.agentReads.issueSummary()
  }

  async findIssues<C extends IssueCheck>(check: C): Promise<IssueGroups[C][]> {
    return this.agentReads.issues(check)
  }

  async scanRoot(rootId: number): Promise<ScanSummary> {
    return this.startScan(rootId)
  }

  /**
   * Index files a rip just renamed into this root — **W18-6**.
   *
   * Serialized on the same per-root queue as the watcher, so a burst for the
   * same paths waits and then no-ops. Artwork follows the rows, same as a
   * watch reconcile. Returns track ids in `absPaths` order.
   */
  async ingestRippedFiles(rootId: number, absPaths: readonly string[]): Promise<number[]> {
    if (absPaths.length === 0) return []
    const previous = this.watchQueues.get(rootId) ?? Promise.resolve()
    let result: number[] = []
    const next = previous
      .catch(() => {})
      .then(async () => {
        const running = this.inFlight.get(rootId)
        if (running) await running
        const root = this.store.getRoot(rootId)
        if (!root || this.closing) return
        const changedAlbums = new Set<number>()
        result = await ingestRippedTracks(this.store, root, absPaths, {
          readMetadata: this.readMetadata,
          onAlbumsChanged: (albumIds) => {
            for (const albumId of albumIds) changedAlbums.add(albumId)
          }
        })
        await this.queueArtwork([...changedAlbums], true)
      })
      .finally(() => {
        if (this.watchQueues.get(rootId) === next) this.watchQueues.delete(rootId)
      })
    this.watchQueues.set(rootId, next)
    await next
    return result
  }

  async listTracks(query: ListTracksQuery): Promise<ListTracksResult> {
    return this.store.listTracks(query)
  }

  async listTrackIds(query: ListTrackIdsQuery): Promise<ListTrackIdsResult> {
    return this.store.listTrackIds(query)
  }

  async listTrackGroups(query: ListTrackGroupsQuery): Promise<ListTrackGroupsResult> {
    return this.store.listTrackGroups(query)
  }

  async orderTrackIds(query: OrderTrackIdsQuery): Promise<number[]> {
    return this.store.orderTrackIds(query)
  }

  async getTracksByIds(query: GetTracksByIdsQuery): Promise<Track[]> {
    return this.store.getTracksByIds(query)
  }

  async trackFacets(trackId: number): Promise<TrackFacets> {
    return this.store.trackFacets(trackId)
  }

  async getOverrideEditState(trackIds: readonly number[]): Promise<OverrideEditState> {
    return this.store.overrideEditState(trackIds)
  }

  async setOverrides(request: {
    trackIds: readonly number[]
    patch: OverridePatch
  }): Promise<void> {
    this.store.setOverrides(request.trackIds, request.patch, Date.now())
    if (Object.keys(request.patch).length > 0) this.changes.notify({ overrides: request.trackIds })
  }

  async clearOverrides(request: {
    trackIds: readonly number[]
    fields: readonly OverrideField[]
  }): Promise<void> {
    const entries = await this.readForRevert(request.trackIds)
    this.store.revertOverrides(entries, request.fields, Date.now())
    this.changes.notify({ overrides: entries.map((entry) => entry.trackId) })
  }

  /**
   * The files' own tags, which is what a revert puts back; the store does not read
   * files. A track whose file cannot be read is left out and keeps its correction.
   */
  private async readForRevert(
    trackIds: readonly number[]
  ): Promise<{ trackId: number; file: TrackTags }[]> {
    const entries: { trackId: number; file: TrackTags }[] = []
    for (const trackId of new Set(trackIds)) {
      const absPath = this.store.resolveTrackPath(trackId)
      if (absPath === null) continue
      try {
        entries.push({ trackId, file: await this.readMetadata(absPath) })
      } catch {
        // Unreadable file — leave its override in place rather than guess a revert.
      }
    }
    return entries
  }

  async pendingWritebackTrackIds(): Promise<number[]> {
    return this.store.pendingWritebackTrackIds()
  }

  async discardOverrides(trackIds: readonly number[]): Promise<void> {
    // Reverting every field of every track named re-reads each file and restores
    // it — a deliberate, bounded cost for a deliberate destructive action. A file
    // that has become unreadable since the review keeps all of its corrections.
    const entries = await this.readForRevert(trackIds)
    if (entries.length === 0) return
    const reverted = entries.map((entry) => entry.trackId)
    this.store.revertOverrides(entries, OVERRIDE_FIELDS, Date.now())
    this.store.removeArtworkOverrides(reverted)
    // A held field is not in the review, so it is not in what was confirmed.
    const offered = TAG_FIELDS.filter(isFlushableTagField).map((field) => field.key)
    this.tagOverrides.revert(reverted, offered)
    this.changes.notify({ overrides: reverted, tagOverrides: reverted })
    await this.gcArtworkOriginals()
  }

  async setTagOverrides(request: {
    trackIds: readonly number[]
    patch: TagFieldPatch
  }): Promise<void> {
    // The hand-edit sink `tagOverrides.set` and MCP `stage_tag_changes` share.
    // Both validate first; this is the backstop that keeps a hand-typed gain out
    // of `track_tag_overrides` whoever calls it (D37 Decision B). ReplayGain
    // staging writes through its own path, never this one.
    for (const key of Object.keys(request.patch)) {
      const field = tagField(key)
      if (field === undefined || !isEditableTagField(field)) {
        throw new OscineError('invalid-request', `${key} is not a hand-editable tag field.`)
      }
    }
    this.tagOverrides.set(request.trackIds, request.patch, Date.now())
    if (Object.keys(request.patch).length > 0) {
      this.changes.notify({ tagOverrides: request.trackIds })
    }
  }

  async revertTagOverrides(request: {
    trackIds: readonly number[]
    fields: readonly TagFieldKey[]
  }): Promise<void> {
    this.tagOverrides.revert(request.trackIds, request.fields)
    if (request.fields.length > 0) this.changes.notify({ tagOverrides: request.trackIds })
  }

  async getTagFieldEditState(trackIds: readonly number[]): Promise<TagFieldEditState> {
    const keys = prefillTagFieldKeys()
    const corrections = this.tagOverrides.getMany(trackIds)
    const rows: TagFieldEditRow[] = []
    for (const [trackId, overrides] of corrections) {
      const absPath = this.store.resolveTrackPath(trackId)
      if (absPath === null) continue
      try {
        rows.push(tagFieldEditRow(await this.readTagFields(absPath, keys), overrides))
      } catch (error) {
        // Unreadable file: leave it out of the fold rather than prefill a guess.
        console.warn(`[overrides] generic prefill skipped track ${trackId}:`, error)
      }
    }
    return buildTagFieldEditState(rows, keys)
  }

  async retireWrittenOverrides(
    trackId: number,
    fields: readonly WritebackField[],
    readAt: number = Date.now()
  ): Promise<void> {
    // A verified write proves `file == override` for every flushed key, so the
    // generic rows go too (W16-17) — the rescan never reads these fields, and
    // this is the only thing that retires them.
    const grouped = fields.filter(isGroupedWritebackField)
    const generic = fields.filter((field): field is TagFieldKey => !isGroupedWritebackField(field))
    this.store.retireWrittenOverrides(trackId, grouped, Date.now(), readAt)
    this.tagOverrides.retire(trackId, generic, readAt)
    // W25-6 (oscine-replaygain OQ5): a flush does not re-index, so a written
    // ReplayGain value is re-read here and the track takes what the file holds.
    if (generic.some((field) => (REPLAYGAIN_TAG_KEYS as readonly string[]).includes(field))) {
      await this.refreshReplayGainFromFile(trackId)
    }
    this.changes.notify({
      ...(grouped.length > 0 ? { overrides: [trackId] } : {}),
      ...(generic.length > 0 ? { tagOverrides: [trackId] } : {})
    })
    if (fields.includes('artwork')) await this.gcArtworkOriginals()
  }

  /**
   * Re-reads a just-flushed file's ReplayGain into the track row (W25-6). A
   * file that cannot be read keeps the row as it was: the write was verified,
   * and the next scan reads it anyway.
   */
  private async refreshReplayGainFromFile(trackId: number): Promise<void> {
    const absPath = this.store.resolveTrackPath(trackId)
    if (absPath === null) return
    try {
      applyFlushedReplayGain(this.deps.db, trackId, (await this.readMetadata(absPath)).replayGain)
    } catch (error) {
      console.warn(`[writeback] track ${trackId} ReplayGain re-read failed:`, error)
    }
  }

  /** Releases originals no live artwork override still names (R8). */
  private async gcArtworkOriginals(): Promise<void> {
    if (!this.originals) return
    await this.originals.gc(() => this.store.listReferencedOverrideImageHashes())
  }

  /**
   * The front-cover intent a flush should write, resolved from the override
   * store and the originals bytes *now* — **W16-11**, R7. No override is
   * `unchanged`; a missing originals store (tests that never wired one) is the
   * same, so a scalar flush cannot fail for want of a cover it cannot load.
   */
  async artworkWriteIntent(trackId: number): Promise<ArtworkWriteIntent> {
    const originals = this.originals
    if (originals === null) return { kind: 'unchanged' }
    return resolveArtworkIntent({
      override: this.store.getArtworkOverride(trackId),
      readOriginal: (hash) => originals.read(hash)
    })
  }

  async setArtworkFromDialog(trackIds: readonly number[]): Promise<ArtworkRef | null> {
    const artwork = this.requireArtwork()
    const picked = this.deps.pickImageFile ? await this.deps.pickImageFile() : null
    // Cancelling is an ordinary outcome, not an error — the contract says so.
    if (picked === null) return null
    let bytes: Uint8Array
    try {
      bytes = await readFile(picked)
    } catch {
      // The abs path never crosses the wire (renderer-never-sees-abs-path); the
      // detail is dropped here and the operator gets a safe, generic message.
      throw new OscineError('io-error', 'That image could not be read.')
    }
    const ref = await artwork.setCover(trackIds, bytes)
    this.changes.notify({ overrides: trackIds })
    return ref
  }

  async setArtworkFromBytes(
    trackIds: readonly number[],
    bytes: Uint8Array,
    // The renderer's declared type is advisory: `setCover` re-sniffs the real
    // one from the bytes and never trusts this. Kept on the signature so the
    // one-way drag/drop/paste payload matches the bridge surface.
    _mime: string
  ): Promise<ArtworkRef> {
    const ref = await this.requireArtwork().setCover(trackIds, bytes)
    this.changes.notify({ overrides: trackIds })
    return ref
  }

  async clearArtwork(trackIds: readonly number[]): Promise<void> {
    await this.requireArtwork().clearCover(trackIds)
    this.changes.notify({ overrides: trackIds })
  }

  async revertArtwork(trackIds: readonly number[]): Promise<void> {
    await this.requireArtwork().revertCover(trackIds)
    this.changes.notify({ overrides: trackIds })
  }

  /** The artwork service, or a typed failure on a library wired without one. */
  private requireArtwork(): ArtworkCacheService {
    if (!this.artwork) {
      throw new OscineError('internal', 'Artwork is unavailable on this library.')
    }
    return this.artwork
  }

  async recentlyAddedAlbums(limit: number): Promise<AlbumCard[]> {
    return this.store.recentlyAddedAlbums(limit)
  }

  /**
   * W7-5. Composition and strategy live in `./related`; this is the wiring.
   *
   * The default neighbourhood strategy is applied by `buildRelated` rather than
   * named here, so the day a better one lands there is one call site to change
   * and it is not this one. W10-9's bias is forwarded rather than defaulted here
   * for the same reason: `undefined` means `ignore`, and `buildRelated` is the
   * one place that says so.
   */
  async getRelated(query: RelatedQuery): Promise<RelatedResult | null> {
    return buildRelated(this.store.relatedQueries(), query.trackId, {
      favorites: query.favorites
    })
  }

  async discoverShelves(): Promise<DiscoverShelvesResult> {
    return this.discover.shelves()
  }

  /**
   * The last `shelves` result, expanded to track ids in Library album order.
   *
   * Does not re-compose. A subsequent `compose` that would have picked
   * differently does not change this snapshot — that is the whole of what
   * "save what you are looking at" means.
   */
  async discoverSaveShelf(
    recipeId: DiscoverRecipeId
  ): Promise<{ name: string; trackIds: number[] }> {
    const snapshot = snapshotShelf(this.discover.lastResult(), recipeId)
    const expanded = expandShelfTrackIds(snapshot.items, (albumId) => this.albumTrackIds(albumId))
    // Hydrate drops ids the library no longer has, in the order given, so a
    // track-grain card whose file vanished between the wall and the click
    // does not blow the playlist write on a foreign key.
    const trackIds = this.store.getTracksByIds({ ids: expanded }).map((track) => track.id)
    return { name: snapshot.name, trackIds }
  }

  /**
   * Every track on an album, disc / track / id — the same `trackNo` sort a
   * Collections album activation uses. Paged against the id ceiling, not because
   * a Discover album will reach it, but because `listTrackIds` will refuse a
   * larger `limit` and a truncated expansion would be the wrong playlist.
   */
  private albumTrackIds(albumId: number): number[] {
    const ids: number[] = []
    for (;;) {
      const page = this.store.listTrackIds({
        albumIds: [albumId],
        sort: 'trackNo',
        direction: 'asc',
        offset: ids.length,
        limit: MAX_TRACK_ID_PAGE
      })
      if (page.ids.length === 0) return ids
      ids.push(...page.ids)
      if (ids.length >= page.total) return ids
    }
  }

  async listArtists(query: ListFacetsQuery): Promise<ListArtistsResult> {
    return this.store.listArtists(query)
  }

  async listAlbums(query: ListFacetsQuery): Promise<ListAlbumsResult> {
    return this.store.listAlbums(query)
  }

  async listTagFacets(query: ListTagFacetsQuery): Promise<TagFacet[]> {
    return this.store.listTagFacets(query)
  }

  async listArtistIds(query: ListFacetIdsQuery): Promise<ListFacetIdsResult> {
    return this.store.listArtistIds(query)
  }

  async listAlbumIds(query: ListFacetIdsQuery): Promise<ListFacetIdsResult> {
    return this.store.listAlbumIds(query)
  }

  async getTrackAudioMetadata(trackId: number): Promise<TrackAudioMetadata | null> {
    return this.store.getTrackAudioMetadata(trackId)
  }

  async getTrackFormatDetail(trackId: number): Promise<TrackFormatDetail | null> {
    // The path is resolved here and dropped here. It reaches the parser and
    // nothing else, which is the same arrangement `registerTrackProtocol` uses
    // and for the same reason: the renderer asked with an id and gets back
    // format facts, never a location.
    const absPath = this.store.resolveTrackPath(trackId)
    if (absPath === null) return null
    return this.readFormatDetail(absPath)
  }

  async getLyrics(trackId: number): Promise<LyricsDocument | null> {
    // The path is resolved here and reaches the tier readers and nothing else —
    // the same arrangement as `getTrackFormatDetail`. A track that is no longer
    // indexed is `null`; a file that moved after indexing is handled inside the
    // resolver, which treats an unreadable tier as "no lyrics" rather than an
    // error, so this returns `null` there too instead of rejecting.
    const absPath = this.store.resolveTrackPath(trackId)
    if (absPath === null) return null

    // Tier 3 matches on the track's corrected tags and duration, not the path, so
    // it is wired from the live projection rather than the file — and only when a
    // network service was injected (the local-only tests leave it null). Built
    // per call so it reads the current override state, and the query is resolved
    // lazily inside the closure so the two local tiers cost no track lookup.
    const network = this.lyricsNetwork
    const fetchNetworkLyrics = network
      ? async (): Promise<LyricsDocument | null> => {
          const track = this.store.getTracksByIds({ ids: [trackId] })[0]
          if (track === undefined) return null
          return network.fetch({
            artist: track.artist ?? track.albumArtist ?? '',
            title: track.title,
            album: track.album,
            durationSec: track.durationSec
          })
        }
      : undefined

    return resolveLyrics(absPath, {
      readSidecar: this.readSidecarLyrics,
      readEmbeddedLyrics: this.readEmbeddedLyrics,
      fetchNetworkLyrics
    })
  }

  async resolveTrackPath(trackId: number): Promise<string | null> {
    return this.store.resolveTrackPath(trackId)
  }

  async startReplayGain(request: ReplayGainStartRequest = {}): Promise<ReplayGainJobProgress> {
    return this.replayGain.start(request)
  }

  async getReplayGainJob(): Promise<ReplayGainJobProgress | null> {
    return this.replayGain.get()
  }

  async getReplayGainSummary(): Promise<ReplayGainSummary> {
    return this.replayGain.summary()
  }

  async cancelReplayGain(jobId: number): Promise<ReplayGainJobProgress> {
    return this.replayGain.cancel(jobId)
  }

  async resumeReplayGain(jobId: number): Promise<ReplayGainJobProgress> {
    return this.replayGain.resume(jobId)
  }

  async stageComputedReplayGain(request: {
    albumIds?: readonly number[]
  }): Promise<ReplayGainStageResult> {
    const { trackIds, ...result } = this.replayGainStaging.stage(request)
    if (trackIds.length > 0) this.changes.notify({ tagOverrides: trackIds })
    return result
  }

  /**
   * Forgets a library folder. The files on disk are never touched.
   *
   * Ordered the way it is because each step depends on the one before:
   *
   * 1. Stop watching, *before* the rows go. A watcher that fires against a
   *    deleted root would reconcile a folder the library no longer has, and
   *    `queueWatchReconcile` would happily scan it back in.
   * 2. Wait out any scan already running for this root. Deleting rows from
   *    under a scan that is mid-transaction is how a half-removed root
   *    survives a restart — and the wait is bounded, because step 1 means
   *    nothing new can start one.
   * 3. Delete, and prune what the cascade cannot reach (see `store.removeRoot`).
   * 4. Sweep the artwork cache, which is now holding files for albums that no
   *    longer exist.
   *
   * The per-root state maps are cleared last. They are keyed by root id and
   * SQLite reuses ids, so an entry left behind here is one the *next* folder to
   * be added could inherit — a new root starting life marked degraded because
   * the one before it was.
   */
  async removeRoot(rootId: number): Promise<LibraryRoot[]> {
    this.watcher.stopRoot(rootId)

    const running = this.inFlight.get(rootId)
    if (running) await running.catch(() => {})
    const queued = this.watchQueues.get(rootId)
    if (queued) await queued.catch(() => {})

    const removed = this.store.removeRoot(rootId)

    this.watchModes.delete(rootId)
    this.degradedRoots.delete(rootId)
    this.watchQueues.delete(rootId)
    this.inFlight.delete(rootId)

    // Only when something actually went: a no-op removal has created no
    // unreferenced files, and sweeping the cache is a directory walk.
    if (removed) await this.artwork?.sweep()

    return this.listRoots()
  }

  async close(): Promise<void> {
    this.closing = true
    this.watcher.close()
    const scans = async (): Promise<void> => {
      await Promise.allSettled([...this.inFlight.values(), ...this.watchQueues.values()])
      await this.artworkQueue.catch(() => {})
      await this.artwork?.close()
    }
    // Side by side: a ReplayGain job is paused and its place written down at
    // once, and must not wait for a scan the quit may give up on first.
    const outcomes = await Promise.allSettled([scans(), this.replayGain.close()])
    for (const outcome of outcomes) if (outcome.status === 'rejected') throw outcome.reason
  }

  private startScan(rootId: number, incremental = false): Promise<ScanSummary> {
    const running = this.inFlight.get(rootId)
    if (running) return running

    const root = this.store.getRoot(rootId)
    if (!root) {
      return Promise.reject(
        new OscineError('not-found', 'That folder is no longer in your library.')
      )
    }

    if (this.initialized) {
      this.watcher.stopRoot(rootId)
      this.watchModes.set(rootId, 'starting')
    }

    const changedAlbums = new Set<number>()
    let completedProgress: ScanProgress | null = null
    const run = scanRoot(this.store, root, {
      readMetadata: this.readMetadata,
      // `done` means the renderer may safely refresh all library data. Hold it
      // until derived artwork has caught up with the rows the scan just wrote.
      onProgress: (progress) => {
        if (progress.done) completedProgress = progress
        else this.deps.onProgress(progress)
      },
      incremental,
      onAlbumsChanged: (albumIds) => {
        for (const albumId of albumIds) changedAlbums.add(albumId)
      }
    })
      .then(async (summary) => {
        const artworkAlbums = incremental
          ? this.store.listAlbumIdsUnderDirectories(root.id, [''])
          : changedAlbums
        await this.queueArtwork([...artworkAlbums], !incremental)
        if (completedProgress) this.deps.onProgress(completedProgress)
        return summary
      })
      .finally(async () => {
        this.inFlight.delete(rootId)
        if (this.initialized && !this.closing) {
          if (this.degradedRoots.has(root.id)) {
            this.watchModes.set(root.id, 'startup-scan-only')
          } else {
            await this.watcher.startRoot(root)
          }
        }
      })

    this.inFlight.set(rootId, run)
    return run
  }

  private queueWatchReconcile(rootId: number, paths: readonly string[]): Promise<void> {
    const previous = this.watchQueues.get(rootId) ?? Promise.resolve()
    const next = previous
      .catch(() => {})
      .then(async () => {
        const running = this.inFlight.get(rootId)
        if (running) await running
        const root = this.store.getRoot(rootId)
        if (!root || this.closing) return
        const changedAlbums = new Set<number>()
        let completedProgress: ScanProgress | null = null
        const sidecarDirectories = paths
          .filter(isArtworkSidecarPath)
          .map((path) => toRelativeDirectory(root.path, dirname(path)))
          .filter((path): path is string => path !== null)
        await reconcilePaths(this.store, root, paths, {
          readMetadata: this.readMetadata,
          onProgress: (progress) => {
            if (progress.done) completedProgress = progress
            else this.deps.onProgress(progress)
          },
          onAlbumsChanged: (albumIds) => {
            for (const albumId of albumIds) changedAlbums.add(albumId)
          }
        })
        for (const albumId of this.store.listAlbumIdsUnderDirectories(rootId, sidecarDirectories)) {
          changedAlbums.add(albumId)
        }
        await this.queueArtwork([...changedAlbums], true)
        if (completedProgress) this.deps.onProgress(completedProgress)
      })
      .finally(() => {
        if (this.watchQueues.get(rootId) === next) this.watchQueues.delete(rootId)
      })
    this.watchQueues.set(rootId, next)
    return next
  }

  private setWatchMode(rootId: number, mode: WatchMode, error?: unknown): void {
    const previous = this.watchModes.get(rootId)
    this.watchModes.set(rootId, mode)
    if (mode !== 'startup-scan-only' || previous === mode) return

    this.degradedRoots.add(rootId)
    console.warn(`[watch] root ${rootId} degraded to startup-scan-only:`, error)
    this.deps.onNotice?.({
      kind: 'watch-degraded',
      rootId,
      code: 'ENOSPC',
      message:
        'Live library updates are unavailable because Linux exhausted its inotify watches. ' +
        'Increase fs.inotify.max_user_watches, then restart Oscine. This folder will still ' +
        'be reconciled at startup.'
    })
  }

  private queueArtwork(albumIds?: readonly number[], force = false): Promise<void> {
    if (!this.artwork || albumIds?.length === 0) return Promise.resolve()
    const next = this.artworkQueue
      .catch(() => {})
      .then(async () => {
        try {
          await this.artwork!.reconcile(albumIds, force)
        } catch (error) {
          // Artwork is derived data. Cache I/O or a worker failure may leave a
          // placeholder temporarily, but must never turn a valid music scan
          // into a failed scan.
          console.warn('[artwork] reconciliation failed:', error)
        }
      })
    this.artworkQueue = next
    return next
  }
}

function toRelativeDirectory(rootPath: string, directory: string): string | null {
  if (resolve(rootPath) === resolve(directory)) return ''
  const relative = toRelPath(rootPath, directory)
  return relative
}
