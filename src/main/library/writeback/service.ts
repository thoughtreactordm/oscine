import { basename } from 'node:path'
import type Database from 'better-sqlite3'
import { OscineError } from '@shared/errors'
import {
  isGroupedWritebackField,
  reviewedDiff,
  writebackFieldDiff,
  type AgentProvenance,
  type PendingWrite,
  type WritebackField,
  type WritebackOutcome,
  type WritebackProgress,
  type WritebackReport,
  type WritebackSelection
} from '@shared/tagWriteback'
import { toAbsPath } from '../../db/paths'
import { artworkHash } from '../derivedArtwork'
import type { GenreCanonicalizer } from './diff'
import { writeTags, type WriteOutcome } from './engine'
import { refusedTagField } from './genericFields'
import {
  selectionChangesFile,
  writableTagsFromSelection,
  type ArtworkWriteIntent,
  type WritableTags
} from './writer'

/**
 * The staged review's main-process orchestrator — **W16-6**, design authority
 * D28 → "Staged review UI". Sits between the renderer's review surface and the
 * two halves of the engine below it: the differ that mints a {@link PendingWrite}
 * (W16-1) and the atomic writer that flushes one (W16-2/W16-4).
 *
 * ## Preview reads fresh; apply re-derives fresh
 *
 * Both entry points read each file live rather than trusting the cached `tracks`
 * row — that is R7. Preview does it to show a true before/after; apply does it
 * *again*, so the bytes it writes are computed against the file as it stands at
 * flush time, not as it stood when the operator opened the review. A field
 * another tool changed out-of-band in between is reconciled, never clobbered.
 *
 * What it will not do is write something the operator never saw. Each approved
 * field arrives with a fingerprint of the diff the review drew, and a field that
 * still changes the file but no longer matches it — the correction was edited since,
 * or the file was — refuses the whole row as `changed`. A field the file has caught
 * up with needs no approval, and is skipped as before.
 *
 * The renderer never sends tag *values* back — only which fields it approved, by
 * key. Main is the sole authority on what a file ends up holding: it re-derives
 * the diff, writes `proposed` for the selected fields that change the file, and
 * leaves every other tag as the file holds it. A compromised renderer can choose
 * *which* corrections to flush but cannot fabricate one.
 *
 * ## Never leak a path
 *
 * The engine's {@link WriteOutcome} carries the absolute path and a raw error
 * reason; the renderer sees neither, by standing invariant. Every failure is
 * mapped to a {@link WritebackOutcome} of `{ trackId, code }` and the detail is
 * logged here, in main.
 */

/** The differ seam the service flushes through — {@link TagWritebackDiffer}'s shape. */
export interface PendingWriteSource {
  pendingWrite(trackId: number, canonicalize?: GenreCanonicalizer): Promise<PendingWrite | null>
}

/** The atomic write seam, defaulting to the real {@link writeTags}. */
export type WriteFn = (absPath: string, desired: WritableTags) => Promise<WriteOutcome>

/** Everything the service orchestrates over — all of it injectable for tests. */
export interface TagWritebackServiceDeps {
  /** Mints one track's pending write from a fresh file read (R7). */
  readonly differ: PendingWriteSource
  /** Resolves a track id to its absolute path, or `null` if it no longer resolves. */
  readonly resolvePath: (trackId: number) => string | null
  /** The atomic tag write. Defaults to {@link writeTags}. */
  readonly write?: WriteFn
  /** All tracks with an unwritten correction — the pending set. Defaults to none. */
  readonly pendingTrackIds?: () => readonly number[] | Promise<readonly number[]>
  /**
   * Retires a track's just-flushed override columns, leaving any corrected again
   * after `readAt`, when the flush read them. Defaults to a no-op.
   */
  readonly retire?: (
    trackId: number,
    fields: readonly WritebackField[],
    readAt: number
  ) => void | Promise<void>
  /** Genre canonicalization (W16-5), applied identically to preview and apply. */
  readonly canonicalize?: GenreCanonicalizer
  /**
   * Artwork intent, resolved fresh from the W16-9 override store at apply time
   * (R7) *and only when the operator selected the `artwork` field*. Absent, or
   * a flush whose selection omitted artwork, is `unchanged` for pictures — the
   * engine default, and what a test that is not exercising artwork wants. A
   * deselected cover is left on the file even when an override stands.
   */
  readonly resolveArtwork?: (trackId: number) => Promise<ArtworkWriteIntent>
  /**
   * Holds the `library.changed` announcements the per-file {@link retire} calls
   * make and sends them as one when the flush settles (D36.9) — a thousand-file
   * apply is one event, not a thousand. Defaults to running the flush as is.
   */
  readonly batch?: <T>(fn: () => Promise<T>) => Promise<T>
  /**
   * Which loaded rows' corrections an agent made (W24-8, D36.6), joined from
   * the agent journal as the review loads. Absent, no row carries `agent`.
   */
  readonly provenance?: (trackIds: readonly number[]) => ReadonlyMap<number, AgentProvenance>
  /**
   * The album each loaded row belongs to (W25-6, `oscine-replaygain` R21),
   * asked only for rows whose staged ReplayGain album gain changes the file,
   * so the review can warn when a selection splits an album. Absent, no row
   * carries `replayGain`.
   */
  readonly albumOf?: (trackIds: readonly number[]) => ReadonlyMap<number, number>
  /** Clock for progress throttling. Defaults to `Date.now`. */
  readonly now?: () => number
  /** Minimum gap between progress emissions, in ms. Defaults to 50. */
  readonly throttleMs?: number
}

/** The default gap between coalesced progress events — a comfortable ~20/sec ceiling. */
const PROGRESS_THROTTLE_MS = 50

/**
 * Builds a `trackId -> absolute path` resolver over a database.
 *
 * The same `roots ⋈ tracks` join the differ resolves its read path through, and
 * the same {@link toAbsPath} rejoin — so the write targets exactly the file the
 * diff was computed against, and the relative-path/root invariant is honoured on
 * this read the way it is on every other.
 */
export function trackPathResolver(db: Database.Database): (trackId: number) => string | null {
  const statement = db.prepare(`
    SELECT r.path AS rootPath, t.rel_path AS relPath
    FROM tracks t
    JOIN roots r ON r.id = t.root_id
    WHERE t.id = ?
  `)
  return (trackId: number): string | null => {
    const row = statement.get(trackId) as { rootPath: string; relPath: string } | undefined
    return row ? toAbsPath(row.rootPath, row.relPath) : null
  }
}

/**
 * Builds the review's `trackId -> albumId` lookup (W25-6, R21) over a database.
 * One statement for the whole set through `json_each`, so a large review does
 * not bind a parameter per id. Singles have no album and are left out.
 */
export function trackAlbumResolver(
  db: Database.Database
): (trackIds: readonly number[]) => ReadonlyMap<number, number> {
  const statement = db.prepare(`
    SELECT t.id AS trackId, t.album_id AS albumId
    FROM json_each(?) j
    JOIN tracks t ON t.id = j.value
    WHERE t.album_id IS NOT NULL
  `)
  return (trackIds) => {
    const rows = statement.all(JSON.stringify(trackIds)) as Array<{
      trackId: number
      albumId: number
    }>
    return new Map(rows.map((row) => [row.trackId, row.albumId]))
  }
}

export class TagWritebackService {
  private readonly differ: PendingWriteSource
  private readonly resolvePath: (trackId: number) => string | null
  private readonly write: WriteFn
  private readonly pendingTrackIds: () => readonly number[] | Promise<readonly number[]>
  private readonly retire: (
    trackId: number,
    fields: readonly WritebackField[],
    readAt: number
  ) => void | Promise<void>
  private readonly canonicalize?: GenreCanonicalizer
  private readonly resolveArtwork?: (trackId: number) => Promise<ArtworkWriteIntent>
  private readonly now: () => number
  private readonly throttleMs: number
  private readonly batch: <T>(fn: () => Promise<T>) => Promise<T>
  private readonly provenance?: (
    trackIds: readonly number[]
  ) => ReadonlyMap<number, AgentProvenance>
  private readonly albumOf?: (trackIds: readonly number[]) => ReadonlyMap<number, number>

  /** Set for the lifetime of one flush; its `aborted` flag is what cancel flips. */
  private inFlight: { aborted: boolean; settled: Promise<void> } | null = null
  private closed = false

  constructor(deps: TagWritebackServiceDeps) {
    this.differ = deps.differ
    this.resolvePath = deps.resolvePath
    this.write = deps.write ?? writeTags
    this.pendingTrackIds = deps.pendingTrackIds ?? (() => [])
    this.retire = deps.retire ?? (() => {})
    this.canonicalize = deps.canonicalize
    this.resolveArtwork = deps.resolveArtwork
    this.now = deps.now ?? Date.now
    this.throttleMs = deps.throttleMs ?? PROGRESS_THROTTLE_MS
    this.batch = deps.batch ?? ((fn) => fn())
    this.provenance = deps.provenance
    this.albumOf = deps.albumOf
  }

  /**
   * The pending writes worth reviewing across the whole library — **W16-6**.
   *
   * The write-back's default: every track with an unwritten correction, so the
   * review is the accumulated set of edits rather than a scope the operator has
   * to assemble by hand. Changed-only, like {@link preview}.
   */
  async previewPending(): Promise<PendingWrite[]> {
    return this.preview(await this.pendingTrackIds())
  }

  /**
   * The pending writes worth reviewing for a set of tracks — changed only.
   *
   * One fresh read per track. A track whose file already matches its corrections
   * is dropped (nothing to review), and one whose file cannot be read is dropped
   * too: there is no before/after to show, and if the operator flushes it anyway
   * it surfaces as a per-file failure then, not as a broken preview now.
   */
  async preview(trackIds: readonly number[]): Promise<PendingWrite[]> {
    const out: PendingWrite[] = []
    for (const trackId of trackIds) {
      let pending: PendingWrite | null
      try {
        pending = await this.differ.pendingWrite(trackId, this.canonicalize)
      } catch (error) {
        console.warn(`[writeback] preview skipped track ${trackId}:`, error)
        continue
      }
      if (pending !== null && pending.hasChanges) out.push(pending)
    }
    if (out.length === 0) return out
    const agent = this.provenance?.(out.map((pending) => pending.trackId))
    const rgIds = out
      .filter((pending) => pending.fields.replayGainAlbumGain?.changed === true)
      .map((pending) => pending.trackId)
    const albums = this.albumOf !== undefined && rgIds.length > 0 ? this.albumOf(rgIds) : undefined
    if (agent === undefined && albums === undefined) return out
    return out.map((pending) => {
      const found = agent?.get(pending.trackId)
      const albumId = pending.fields.replayGainAlbumGain?.changed
        ? albums?.get(pending.trackId)
        : undefined
      if (found === undefined && albumId === undefined) return pending
      return {
        ...pending,
        ...(found === undefined ? {} : { agent: found }),
        ...(albumId === undefined ? {} : { replayGain: { albumId } })
      }
    })
  }

  /**
   * Flushes the reviewed batch, one file at a time, reporting each.
   *
   * Sequential and cooperative: the loop checks the cancel flag between files, so
   * a stop lands at a file boundary and never mid-write — the atomic engine below
   * always leaves a whole file, backup and all. One file's failure is reported
   * and the batch continues. Progress is coalesced to {@link throttleMs} so a
   * multi-thousand batch cannot flood the renderer.
   */
  async apply(
    selections: readonly WritebackSelection[],
    onProgress: (progress: WritebackProgress) => void
  ): Promise<WritebackReport> {
    if (this.inFlight !== null) {
      throw new OscineError('conflict', 'A tag write-back is already running.')
    }
    if (this.closed) throw new OscineError('conflict', 'Oscine is closing.')
    let settle = (): void => {}
    const token = {
      aborted: false,
      settled: new Promise<void>((resolve) => (settle = resolve))
    }
    this.inFlight = token

    const total = selections.length
    const outcomes: WritebackOutcome[] = []
    let written = 0
    let skipped = 0
    let failed = 0
    let lastEmit = 0

    const emitProgress = (force: boolean): void => {
      const now = this.now()
      if (!force && now - lastEmit < this.throttleMs) return
      lastEmit = now
      onProgress({ done: written + skipped + failed, total, written, skipped, failed })
    }

    try {
      await this.batch(async () => {
        for (const selection of selections) {
          if (token.aborted) break
          const { outcome, readAt } = await this.flushOne(selection)
          outcomes.push(outcome)
          if (outcome.status === 'written') written += 1
          else if (outcome.status === 'skipped') skipped += 1
          else failed += 1
          // Written or skipped means the file now holds the selected fields, so
          // their overrides have done their job and are retired — the track leaves
          // the pending list and loses its "modified" mark. A failure keeps them.
          if (outcome.status !== 'failed') {
            await this.retire(selection.trackId, selection.fields, readAt)
          }
          emitProgress(false)
        }
      })
    } finally {
      this.inFlight = null
      settle()
    }

    emitProgress(true)
    return { total, written, skipped, failed, cancelled: token.aborted, outcomes }
  }

  /** Stops the running flush between files. A no-op when nothing is running. */
  cancel(): void {
    if (this.inFlight !== null) this.inFlight.aborted = true
  }

  /**
   * Stops for good: no new flush starts, and this resolves once the file being
   * written is finished and its corrections are retired. The quit waits for it
   * before the database closes, or that file would hold the new tags while the
   * library still listed them as unwritten.
   */
  async close(): Promise<void> {
    this.closed = true
    this.cancel()
    await this.inFlight?.settled
  }

  /**
   * Flushes one track's approved fields, mapping the engine's outcome to the
   * renderer-safe one.
   *
   * Re-derives the diff fresh (R7), skips a track whose selected fields no longer
   * change the bytes, and drops every path and raw reason on the way out — the
   * report is `{ trackId, code }` and the detail is logged here.
   */
  private async flushOne(
    selection: WritebackSelection
  ): Promise<{ outcome: WritebackOutcome; readAt: number }> {
    const { trackId } = selection
    const done = (outcome: WritebackOutcome, readAt = this.now()) => ({ outcome, readAt })

    // A held generic key is refused for the whole file, not dropped:
    // dropping it could leave the rest a no-op, and a skipped file retires its
    // selected fields — which would delete a correction that was never written.
    const refused = refusedTagField(
      selection.fields.filter((field) => !isGroupedWritebackField(field))
    )
    if (refused !== null) {
      console.warn(`[writeback] track ${trackId} selection names unflushable field ${refused}`)
      return done({ trackId, status: 'failed', code: 'write-failed' })
    }

    const absPath = this.resolvePath(trackId)
    if (absPath === null) {
      console.warn(`[writeback] track ${trackId} no longer resolves to a file`)
      return done({ trackId, status: 'failed', code: 'write-failed' })
    }

    let pending: PendingWrite | null
    try {
      pending = await this.differ.pendingWrite(trackId, this.canonicalize)
    } catch (error) {
      console.warn(`[writeback] track ${trackId} could not be re-read for flush:`, error)
      return done({ trackId, status: 'failed', code: 'write-failed' })
    }
    // Captured right after `pendingWrite` read the override rows from SQLite so
    // an edit made while `readTags` awaited disk I/O is properly retired, while
    // any edit committed during the subsequent write is preserved.
    const readAt = this.now()
    if (pending === null) {
      console.warn(`[writeback] track ${trackId} vanished before flush`)
      return done({ trackId, status: 'failed', code: 'write-failed' }, readAt)
    }

    const { reviewed } = selection
    if (reviewed !== undefined) {
      const fresh = pending
      const stale = selection.fields.filter(
        (field) =>
          writebackFieldDiff(fresh, field)?.changed === true &&
          reviewed[field] !== reviewedDiff(fresh, field)
      )
      if (stale.length > 0) {
        console.info(`[writeback] track ${trackId} changed since its review: ${stale.join(', ')}`)
        return done({ trackId, status: 'failed', code: 'changed' }, readAt)
      }
    }

    const selected = new Set(selection.fields)

    let artwork: ArtworkWriteIntent = { kind: 'unchanged' }
    if (selected.has('artwork') && pending.artwork.changed) {
      try {
        artwork = this.resolveArtwork ? await this.resolveArtwork(trackId) : { kind: 'unchanged' }
      } catch (error) {
        console.warn(`[writeback] track ${trackId} could not resolve artwork for flush:`, error)
        return done({ trackId, status: 'failed', code: 'write-failed' }, readAt)
      }
      // Resolved a moment after the diff was: the artwork override may have been
      // reverted (`unchanged`) or swapped to a different cover since `pendingWrite`.
      if (this.resolveArtwork !== undefined) {
        if (artwork.kind === 'unchanged') {
          return done({ trackId, status: 'failed', code: 'changed' }, readAt)
        }
        const resolved = artwork.kind === 'set' ? artworkHash(artwork.bytes) : null
        if (resolved !== pending.artwork.proposed.hash) {
          return done({ trackId, status: 'failed', code: 'changed' }, readAt)
        }
      }
    }

    const effectiveSelected =
      artwork.kind === 'unchanged' && selected.has('artwork')
        ? new Set([...selected].filter((field) => field !== 'artwork'))
        : selected
    if (!selectionChangesFile(pending, effectiveSelected) && artwork.kind === 'unchanged') {
      return done({ trackId, status: 'skipped' }, readAt)
    }

    const outcome = await this.write(absPath, {
      ...writableTagsFromSelection(pending, selected),
      artwork
    })
    if (outcome.ok) return done({ trackId, status: 'written' }, readAt)

    console.warn(`[writeback] track ${trackId} failed (${outcome.code}): ${outcome.reason}`)
    return done(
      {
        trackId,
        status: 'failed',
        code: outcome.code,
        ...(outcome.backup === undefined ? {} : { keptAs: basename(outcome.backup) })
      },
      readAt
    )
  }
}
