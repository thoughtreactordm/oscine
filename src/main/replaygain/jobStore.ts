import type Database from 'better-sqlite3'
import { OscineError } from '@shared/errors'
import type {
  ReplayGainJobProgress,
  ReplayGainJobState,
  ReplayGainStartRequest,
  ReplayGainSummary
} from '@shared/library'
import { REPLAYGAIN_TAG_KEYS } from '@shared/tagFields'
import { toAbsPath } from '../db/paths'
import {
  gainFromHistogram,
  mergeHistograms,
  type LoudnessHistogram,
  type ReplayGainAnalysis
} from './loudness'

export interface ReplayGainWorkItem {
  jobId: number
  trackId: number
  title: string
  path: string | null
  /** The job's `forced` flag: the result may overwrite a `'tag'` or `'computed'` value. */
  forced: boolean
}

interface JobRow {
  id: number
  state: ReplayGainJobState
  createdAt: number
  updatedAt: number
}

interface ProgressRow extends JobRow {
  total: number
  completed: number
  failed: number
  pending: number
}

/** `IN (...)` over the four ReplayGain override keys, as literal SQL. */
const RG_KEYS_SQL = REPLAYGAIN_TAG_KEYS.map((key) => `'${key}'`).join(', ')

/**
 * That item `i` is a failure no later job has answered.
 *
 * Any job can be about a few tracks only, so the latest one says nothing about
 * the rest. A later attempt that is queued in a job still to be worked through
 * counts as an answer, because the track is being retried; one left pending by
 * a job that has ended does not.
 *
 * `CROSS JOIN` here and where this is used, because SQLite takes it as the order
 * to join in: jobs first, then one seek per job. Left to choose, it reads every
 * item of every later job for each failure, which is seconds on a large library.
 */
export const STANDING_FAILURE_SQL = `
  i.status = 'failed' AND NOT EXISTS (
    SELECT 1 FROM replaygain_job_items again
    JOIN replaygain_jobs later ON later.id = again.job_id
    WHERE again.track_id = i.track_id
      AND again.job_id > i.job_id
      AND (again.status <> 'pending' OR later.state NOT IN ('cancelled', 'completed')))
`

const PROGRESS_SQL = `
  SELECT j.id AS id, j.state AS state, j.created_at AS createdAt,
         j.updated_at AS updatedAt,
         count(i.track_id) AS total,
         coalesce(sum(i.status = 'completed'), 0) AS completed,
         coalesce(sum(i.status = 'failed'), 0) AS failed,
         coalesce(sum(i.status IN ('pending', 'running')), 0) AS pending
  FROM replaygain_jobs j
  LEFT JOIN replaygain_job_items i ON i.job_id = j.id
`

export class ReplayGainJobStore {
  constructor(private readonly db: Database.Database) {}

  recoverInterrupted(): void {
    this.db.transaction(() => {
      this.db
        .prepare(
          "UPDATE replaygain_job_items SET status = 'pending' WHERE status = 'running' AND job_id IN (SELECT id FROM replaygain_jobs WHERE state IN ('running', 'cancelling'))"
        )
        .run()
      this.db
        .prepare(
          "UPDATE replaygain_jobs SET state = 'paused', updated_at = ? WHERE state IN ('running', 'cancelling')"
        )
        .run(Date.now())
    })()
  }

  /**
   * Queues a job. Unscoped (no ids) it covers the library; scoped, it covers the
   * named tracks plus every track of the named albums (W25-7).
   *
   * Only the latest job can be resumed — it is the one every surface shows. An
   * unscoped start refuses while that job is resumable, so a library-wide run is
   * resumed rather than restarted. A scoped start is the operator asking for
   * specific tracks now: it refuses only an active job, and supersedes a paused
   * or canceled one by retiring it as canceled. Nothing measured is lost by
   * that — finished tracks are already on `tracks`, and the next library-wide
   * start re-queues whatever is still unmeasured.
   */
  createJob(request: ReplayGainStartRequest = {}): ReplayGainJobProgress {
    const scoped = request.trackIds !== undefined || request.albumIds !== undefined
    const forced = request.force === true
    const latest = this.db
      .prepare('SELECT id, state FROM replaygain_jobs ORDER BY id DESC LIMIT 1')
      .get() as { id: number; state: ReplayGainJobState } | undefined
    if (latest && (latest.state === 'running' || latest.state === 'cancelling')) {
      throw new OscineError('conflict', 'A ReplayGain job is already running.')
    }
    const resumable = latest && (latest.state === 'paused' || latest.state === 'cancelled')
    if (resumable && !scoped) {
      throw new OscineError(
        'conflict',
        `ReplayGain job ${latest.id} can be resumed instead of starting another.`
      )
    }

    const now = Date.now()
    const id = this.db.transaction(() => {
      if (resumable && latest.state === 'paused') {
        this.db
          .prepare("UPDATE replaygain_jobs SET state = 'cancelled', updated_at = ? WHERE id = ?")
          .run(now, latest.id)
      }
      const jobId = Number(
        this.db
          .prepare(
            "INSERT INTO replaygain_jobs (state, forced, created_at, updated_at) VALUES ('running', ?, ?, ?)"
          )
          .run(forced ? 1 : 0, now, now).lastInsertRowid
      )
      this.db
        .prepare(
          `INSERT INTO replaygain_job_items (job_id, track_id, status)
           SELECT @jobId, id, 'pending'
           FROM tracks
           WHERE (@forced = 1 OR rg_source IS NULL)
             AND (@scoped = 0
               OR id IN (SELECT value FROM json_each(@trackIds))
               OR album_id IN (SELECT value FROM json_each(@albumIds)))
           ORDER BY id`
        )
        .run({
          jobId,
          forced: forced ? 1 : 0,
          scoped: scoped ? 1 : 0,
          trackIds: JSON.stringify(request.trackIds ?? []),
          albumIds: JSON.stringify(request.albumIds ?? [])
        })
      return jobId
    })()
    return this.progress(id)
  }

  hasActiveJob(): boolean {
    return (
      this.db
        .prepare("SELECT 1 FROM replaygain_jobs WHERE state IN ('running', 'cancelling') LIMIT 1")
        .get() !== undefined
    )
  }

  latestProgress(): ReplayGainJobProgress | null {
    const row = this.db
      .prepare(`${PROGRESS_SQL} GROUP BY j.id ORDER BY j.id DESC LIMIT 1`)
      .get() as ProgressRow | undefined
    return row ? toProgress(row) : null
  }

  /**
   * Library-wide counts for the Measure control.
   *
   * One pass over `tracks` for the three buckets, and a failure counts until a
   * later job has tried the track again (`STANDING_FAILURE_SQL`).
   * The `rg_source IS NULL` join drops a failure a rescan has since resolved
   * with a real tag.
   */
  summary(): ReplayGainSummary {
    const buckets = this.db
      .prepare(
        `SELECT coalesce(sum(rg_source = 'tag'), 0) AS tagged,
                coalesce(sum(rg_source = 'computed'), 0) AS computed,
                coalesce(sum(rg_source IS NULL), 0) AS missing
         FROM tracks`
      )
      .get() as { tagged: number; computed: number; missing: number }
    const failed = this.db
      .prepare(
        `SELECT count(*) AS n
         FROM replaygain_jobs j
         CROSS JOIN replaygain_job_items i ON i.job_id = j.id
         CROSS JOIN tracks t ON t.id = i.track_id
         WHERE ${STANDING_FAILURE_SQL} AND t.rg_source IS NULL`
      )
      .get() as { n: number }
    return { ...buckets, failed: failed.n }
  }

  progress(jobId: number, currentTitle: string | null = null): ReplayGainJobProgress {
    const row = this.db.prepare(`${PROGRESS_SQL} WHERE j.id = ? GROUP BY j.id`).get(jobId) as
      ProgressRow | undefined
    if (!row) throw new OscineError('not-found', 'That ReplayGain job no longer exists.')
    return toProgress(row, currentTitle)
  }

  state(jobId: number): ReplayGainJobState {
    const row = this.db.prepare('SELECT state FROM replaygain_jobs WHERE id = ?').get(jobId) as
      { state: ReplayGainJobState } | undefined
    if (!row) throw new OscineError('not-found', 'That ReplayGain job no longer exists.')
    return row.state
  }

  setState(jobId: number, state: ReplayGainJobState): void {
    const changed = this.db
      .prepare('UPDATE replaygain_jobs SET state = ?, updated_at = ? WHERE id = ?')
      .run(state, Date.now(), jobId).changes
    if (changed === 0) {
      throw new OscineError('not-found', 'That ReplayGain job no longer exists.')
    }
  }

  pause(jobId: number): void {
    this.db.transaction(() => {
      this.db
        .prepare(
          "UPDATE replaygain_job_items SET status = 'pending' WHERE job_id = ? AND status = 'running'"
        )
        .run(jobId)
      this.setState(jobId, 'paused')
    })()
  }

  claimNext(jobId: number): ReplayGainWorkItem | null {
    return this.db.transaction(() => {
      const row = this.db
        .prepare(
          `SELECT i.track_id AS trackId, t.title AS title,
                  r.path AS rootPath, t.rel_path AS relPath, j.forced AS forced
           FROM replaygain_job_items i
           JOIN replaygain_jobs j ON j.id = i.job_id
           JOIN tracks t ON t.id = i.track_id
           JOIN roots r ON r.id = t.root_id
           WHERE i.job_id = ? AND i.status = 'pending'
           ORDER BY i.track_id
           LIMIT 1`
        )
        .get(jobId) as
        | {
            trackId: number
            title: string | null
            rootPath: string
            relPath: string
            forced: number
          }
        | undefined
      if (!row) return null
      this.db
        .prepare(
          "UPDATE replaygain_job_items SET status = 'running' WHERE job_id = ? AND track_id = ?"
        )
        .run(jobId, row.trackId)
      return {
        jobId,
        trackId: row.trackId,
        title: row.title ?? '',
        path: toAbsPath(row.rootPath, row.relPath),
        forced: row.forced === 1
      }
    })()
  }

  /**
   * Checkpoints one finished track. Returns whether staged ReplayGain rows were
   * dropped (Decision F), so the caller can tell the renderer.
   */
  complete(item: ReplayGainWorkItem, result: ReplayGainAnalysis): boolean {
    return this.db.transaction(() => {
      // The guard is the tagged-value race rule. If a rescan found real tags
      // while analysis was running, the worker result loses without touching a
      // byte of authoritative ReplayGain data. A forced job (W25-7) is the
      // operator asking for exactly that overwrite — in the database only.
      const measured = this.db
        .prepare(
          `UPDATE tracks
           SET rg_track_gain = ?, rg_track_peak = ?, rg_source = 'computed'
           WHERE id = ? AND (? = 1 OR rg_source IS NULL)`
        )
        .run(result.trackGainDb, result.trackPeak, item.trackId, item.forced ? 1 : 0).changes
      // Decision F: staged ReplayGain is a snapshot of the previous measurement.
      // A new one lands with the old rows gone, so a review never offers it.
      let cleared = 0
      if (measured > 0) {
        cleared = this.db
          .prepare(
            `DELETE FROM track_tag_overrides WHERE track_id = ? AND field IN (${RG_KEYS_SQL})`
          )
          .run(item.trackId).changes
      }
      this.db
        .prepare(
          `UPDATE replaygain_job_items
           SET status = 'completed', loudness_histogram = ?, peak = ?, error = NULL
           WHERE job_id = ? AND track_id = ?`
        )
        .run(JSON.stringify(result.histogram), result.trackPeak, item.jobId, item.trackId)
      this.touch(item.jobId)
      return cleared > 0
    })()
  }

  fail(item: ReplayGainWorkItem, safeError: string): void {
    this.db
      .prepare(
        `UPDATE replaygain_job_items
         SET status = 'failed', error = ?
         WHERE job_id = ? AND track_id = ?`
      )
      .run(safeError, item.jobId, item.trackId)
    this.touch(item.jobId)
  }

  returnToPending(item: ReplayGainWorkItem): void {
    this.db
      .prepare(
        "UPDATE replaygain_job_items SET status = 'pending' WHERE job_id = ? AND track_id = ? AND status = 'running'"
      )
      .run(item.jobId, item.trackId)
    this.touch(item.jobId)
  }

  /**
   * Finishes albums that are measured throughout and still have no album gain.
   *
   * Earlier versions finalized only when a job ran to its end, so albums
   * measured by one that was canceled and then replaced were left like this,
   * and no later job had a reason to visit them. The histograms are still here.
   *
   * An album with gains staged for writing is left as it is. Finishing it would
   * unstage them, which at a launch nobody is there to be told about.
   */
  finalizeMissedAlbums(): void {
    const albums = this.db
      .prepare(
        `SELECT DISTINCT t.album_id AS albumId
         FROM tracks t
         WHERE t.rg_source = 'computed' AND t.rg_album_gain IS NULL AND t.album_id IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM tracks m WHERE m.album_id = t.album_id AND m.rg_source IS NULL)
           AND NOT EXISTS (
             SELECT 1 FROM tracks m JOIN track_tag_overrides o ON o.track_id = m.id
             WHERE m.album_id = t.album_id AND o.field IN (${RG_KEYS_SQL}))`
      )
      .all() as Array<{ albumId: number }>
    for (const { albumId } of albums) this.finalizeAlbum(albumId)
  }

  /** Returns the tracks whose staged ReplayGain rows a re-finalized album dropped. */
  finalizeAlbums(jobId: number): number[] {
    const albumIds = this.db
      .prepare(
        `SELECT DISTINCT t.album_id AS albumId
         FROM replaygain_job_items i
         JOIN tracks t ON t.id = i.track_id
         WHERE i.job_id = ? AND t.album_id IS NOT NULL AND i.status = 'completed'`
      )
      .all(jobId) as Array<{ albumId: number }>

    return albumIds.flatMap(({ albumId }) => this.finalizeAlbum(albumId))
  }

  private finalizeAlbum(albumId: number): number[] {
    const rows = this.db
      .prepare(
        `SELECT t.id AS trackId, t.rg_source AS source,
                t.rg_track_gain AS trackGain, t.rg_track_peak AS trackPeak,
                t.duration_ms AS durationMs,
                (SELECT i.loudness_histogram
                   FROM replaygain_job_items i
                  WHERE i.track_id = t.id AND i.status = 'completed'
                    AND i.loudness_histogram IS NOT NULL
                  ORDER BY i.job_id DESC LIMIT 1) AS histogram
         FROM tracks t
         WHERE t.album_id = ?`
      )
      .all(albumId) as Array<{
      trackId: number
      source: 'tag' | 'computed' | null
      trackGain: number | null
      trackPeak: number | null
      durationMs: number | null
      histogram: string | null
    }>

    if (
      rows.length === 0 ||
      rows.some(
        (row) =>
          row.source === null ||
          row.trackGain === null ||
          (row.source === 'computed' && row.histogram === null)
      )
    ) {
      return []
    }

    const histograms: LoudnessHistogram[] = []
    for (const row of rows) {
      if (row.source === 'computed' && row.histogram) {
        try {
          histograms.push(JSON.parse(row.histogram) as LoudnessHistogram)
          continue
        } catch {
          return []
        }
      }
      // Tagged tracks were intentionally not decoded. Their gain still gives
      // their integrated loudness, represented as one weighted histogram bin.
      const durationBlocks =
        row.durationMs === null
          ? 1
          : Math.max(1, Math.floor((Math.max(400, row.durationMs) - 400) / 100) + 1)
      histograms.push([[Math.round((-18 - row.trackGain!) * 10), durationBlocks]])
    }
    const albumGain = gainFromHistogram(mergeHistograms(histograms))
    if (albumGain === null) return []
    const albumPeak = Math.max(...rows.map((row) => row.trackPeak ?? 0))
    return this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE tracks
           SET rg_album_gain = ?, rg_album_peak = ?
           WHERE album_id = ? AND rg_source = 'computed'`
        )
        .run(albumGain, albumPeak, albumId)
      // Decision F, album-wide: a re-finalized album gain makes every staged row
      // of the album stale — the tagged tracks' filled-in album gain included —
      // and Decision C stages albums whole, so the album is re-staged whole.
      const cleared = this.db
        .prepare(
          `DELETE FROM track_tag_overrides
           WHERE field IN (${RG_KEYS_SQL})
             AND track_id IN (SELECT id FROM tracks WHERE album_id = ?)
           RETURNING track_id AS trackId`
        )
        .all(albumId) as Array<{ trackId: number }>
      return [...new Set(cleared.map((row) => row.trackId))]
    })()
  }

  private touch(jobId: number): void {
    this.db.prepare('UPDATE replaygain_jobs SET updated_at = ? WHERE id = ?').run(Date.now(), jobId)
  }
}

function toProgress(row: ProgressRow, currentTitle: string | null = null): ReplayGainJobProgress {
  return {
    jobId: row.id,
    state: row.state,
    total: row.total,
    completed: row.completed,
    failed: row.failed,
    pending: row.pending,
    currentTitle,
    updatedAt: new Date(row.updatedAt).toISOString(),
    done: row.state === 'cancelled' || row.state === 'completed'
  }
}
