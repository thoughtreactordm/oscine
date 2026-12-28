import { basename, resolve } from 'node:path'
import { lstat, readdir, stat } from 'node:fs/promises'
import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import type { ScanProgress, ScanSummary } from '@shared/library'
import { toRelPath } from '../db/paths'
import type { MetadataReader, TrackTags } from './metadata'
import type { LibraryStore, RootRow, ScannedTrack } from './store'
import {
  hasSupportedExtension,
  leadsBackInside,
  walkAudioFiles,
  walkAudioFilesFrom,
  type AudioFile
} from './walk'

/**
 * The scan: a folder on disk becomes rows in the database.
 *
 * Runs on the main process rather than in a worker. The card allows either, and
 * a worker would need its own SQLite connection and a second copy of the schema
 * knowledge to write through it — real complexity, bought to solve a problem
 * this shape does not have. Parsing is I/O-bound and already yields; the only
 * genuinely blocking step is better-sqlite3, which is synchronous. So the rule
 * that keeps the window responsive is simply that no uninterrupted span of main
 * is longer than one batch write, and there is an explicit yield between them.
 */

/**
 * Files per write transaction.
 *
 * Large enough that per-transaction overhead disappears against 100k files,
 * small enough that one batch is a few milliseconds of blocked main — an IPC
 * call queued behind it waits imperceptibly.
 */
const BATCH_SIZE = 128

/**
 * Concurrent `parseFile` calls.
 *
 * Tags live in the first and last few KB of a file, so this is a seek-bound
 * workload. Some parallelism hides the latency; too much turns a mechanical
 * disk into a queue of competing seeks and scanning gets slower, not faster.
 */
const PARSE_CONCURRENCY = 8

/** Progress cadence. Faster than this is invisible and just wakes the renderer. */
const PROGRESS_INTERVAL_MS = 120

export interface ScanDeps {
  readMetadata: MetadataReader
  onProgress?: (progress: ScanProgress) => void
  /** Album ids whose candidate tracks changed, for bounded artwork reconciliation. */
  onAlbumsChanged?: (albumIds: ReadonlySet<number>) => void
  /**
   * Skip metadata parsing when the stored mtime/size pair still matches.
   *
   * Startup reconciliation enables this. An explicit user rescan remains a
   * force-reparse operation, which is useful when tags changed on a filesystem
   * whose timestamp resolution did not.
   */
  incremental?: boolean
  /** Injectable so tests can drive the progress throttle deterministically. */
  now?: () => number
  /** Aborts the scan cleanly on shutdown so DB writes stop before `db.close()`. */
  signal?: AbortSignal
}

/**
 * Whether a parse result describes an actual audio stream.
 *
 * `music-metadata` is tolerant by design: handed a renamed text file, or a
 * truncated download whose magic bytes are intact, it resolves with every field
 * empty instead of throwing — proven in `tests/main/library/metadata.test.ts`.
 * A `try`/`catch` around the parser therefore only catches I/O failures, and
 * without this check those files would be indexed as tracks that can never
 * play. Duration or codec is a low bar, and anything real clears it.
 */
function describesAudio(tags: TrackTags): boolean {
  return tags.durationMs !== null || tags.codec !== null
}

/**
 * Runs `fn` over `items`, at most `limit` at a time, preserving input order.
 *
 * `fn` is expected never to reject — the caller turns a parse failure into a
 * value, because one unreadable file must not reject the whole batch.
 */
async function mapPool<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0

  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = next++
      if (index >= items.length) return
      results[index] = await fn(items[index])
    }
  })

  await Promise.all(workers)
  return results
}

/**
 * Indexes every supported file below `root.path`.
 *
 * Resolves with a summary; never rejects for a file-level problem. A file that
 * cannot be read or parsed is counted in `filesSkipped` and logged — the card is
 * explicit that one corrupt file must not cost the whole scan. A database write
 * failure is a different matter and does propagate: at that point the library is
 * not being updated at all, and reporting success would be a lie.
 */
export async function scanRoot(
  store: LibraryStore,
  root: Pick<RootRow, 'id' | 'path'>,
  deps: ScanDeps
): Promise<ScanSummary> {
  const now = deps.now ?? Date.now
  const startedAtMs = now()

  let filesSeen = 0
  let tracksIndexed = 0
  let filesSkipped = 0
  let currentFile: string | null = null
  let lastEmitAt = 0
  const stored = new Map(store.listTrackFiles(root.id).map((file) => [file.relPath, file]))
  const seen = new Set<string>()
  const protectedPrefixes = new Set<string>()

  const report = (done: boolean, force = false): void => {
    if (!deps.onProgress) return
    const at = now()
    // `done` always forces: the final event is what tells the UI to stop
    // showing a scan in progress, and dropping it strands the indicator.
    if (!done && !force && at - lastEmitAt < PROGRESS_INTERVAL_MS) return
    lastEmitAt = at
    deps.onProgress({
      rootId: root.id,
      filesSeen,
      tracksIndexed,
      currentFile: done ? null : currentFile,
      done
    })
  }

  const noteSkipped = (context: string, error: unknown): void => {
    filesSkipped++
    console.warn(`[scan] skipped ${context}: ${describe(error)}`)
  }

  const noteWalkError = (context: string, error: unknown): void => {
    noteSkipped(context, error)
    // A failed directory traversal is not evidence that all of its stored
    // tracks vanished. Protect the affected path (or the whole root) from the
    // deletion pass and let a later startup/event reconcile it.
    const relPath = toRelPath(root.path, context)
    protectedPrefixes.add(relPath ?? '')
  }

  let batch: AudioFile[] = []

  const flush = async (): Promise<void> => {
    if (batch.length === 0) return
    const pending = batch
    batch = []

    const parsed = await mapPool(pending, PARSE_CONCURRENCY, async (file) => {
      currentFile = basename(file.absPath)
      report(false)
      try {
        const tags = await deps.readMetadata(file.absPath)
        if (!describesAudio(tags)) {
          noteSkipped(file.relPath, new Error('no audio stream found'))
          return null
        }
        return { file, tags } satisfies ScannedTrack
      } catch (error) {
        // The card's requirement, and the reason this returns rather than
        // throws: a file locked by another application, a permission change, a
        // disk that went away mid-scan. All are ordinary in a real library.
        noteSkipped(file.relPath, error)
        return null
      }
    })

    const indexed = parsed.filter((entry): entry is ScannedTrack => entry !== null)
    if (deps.signal?.aborted) return
    // D25: one arrival stamp for the whole scan — every track this run first
    // indexes shares the moment the scan began. The upsert ignores it on rescan.
    const changedAlbums = store.writeTracks(root.id, indexed, startedAtMs)
    deps.onAlbumsChanged?.(changedAlbums)
    tracksIndexed += indexed.length

    report(false)

    // The yield that keeps the window responsive. Everything above this line
    // ran without giving the event loop a turn, so IPC replies and window
    // events have been queued behind it since the last batch.
    await yieldToEventLoop()
  }

  try {
    // An immediate first event, so the UI can show that something started
    // before the first batch has finished parsing.
    report(false, true)

    for await (const file of walkAudioFiles(root.path, noteWalkError)) {
      if (deps.signal?.aborted) break
      filesSeen++
      seen.add(file.relPath)
      const previous = stored.get(file.relPath)
      if (
        deps.incremental &&
        previous &&
        previous.mtime === file.mtime &&
        previous.size === file.size
      ) {
        continue
      }
      batch.push(file)
      if (batch.length >= BATCH_SIZE) await flush()
    }
    if (!deps.signal?.aborted) await flush()

    if (deps.signal?.aborted) {
      const finishedAtMs = now()
      return {
        rootId: root.id,
        filesSeen,
        tracksIndexed,
        filesSkipped,
        startedAt: new Date(startedAtMs).toISOString(),
        finishedAt: new Date(finishedAtMs).toISOString()
      }
    }

    if (
      seen.size === 0 &&
      stored.size > 0 &&
      !protectedPrefixes.has('') &&
      (await isRootAway(root.path))
    ) {
      noteWalkError(root.path, new Error(AWAY_REASON))
    }

    const vanished = [...stored.keys()].filter(
      (relPath) => !seen.has(relPath) && !inAnyScope(relPath, protectedPrefixes)
    )
    const changedAlbums = store.deleteTracks(root.id, vanished)
    deps.onAlbumsChanged?.(changedAlbums)

    const finishedAtMs = now()
    store.markScanned(root.id, finishedAtMs)

    return {
      rootId: root.id,
      filesSeen,
      tracksIndexed,
      filesSkipped,
      startedAt: new Date(startedAtMs).toISOString(),
      finishedAt: new Date(finishedAtMs).toISOString()
    }
  } finally {
    // In `finally` so a failed scan still clears the UI's progress indicator.
    // Without it, a scan that throws leaves a spinner running forever.
    report(true)
  }
}

/**
 * Reconciles only paths named by a coalesced watcher burst.
 *
 * A path may be a file, a newly-created directory, or a vanished former file
 * or directory. Directory scopes include their descendants; overlapping
 * scopes are collapsed so a rename storm never parses the same file twice.
 */
export async function reconcilePaths(
  store: LibraryStore,
  root: Pick<RootRow, 'id' | 'path'>,
  absPaths: readonly string[],
  deps: ScanDeps
): Promise<ScanSummary> {
  const now = deps.now ?? Date.now
  const startedAtMs = now()
  let tracksIndexed = 0
  let filesSkipped = 0

  const scopes = collapseScopes(
    absPaths
      .map((absPath) => ({
        absPath,
        relPath: isSamePath(absPath, root.path) ? '' : toRelPath(root.path, absPath)
      }))
      .filter((scope): scope is { absPath: string; relPath: string } => scope.relPath !== null)
  )
  const stored = store.listTrackFiles(root.id)
  const affected = stored.filter((file) =>
    scopes.some((scope) => inScope(file.relPath, scope.relPath))
  )
  const found = new Map<string, AudioFile>()
  const forceParse = new Set<string>()
  const protectedPrefixes = new Set<string>()

  const noteError = (context: string, error: unknown): void => {
    filesSkipped++
    const relPath = isSamePath(context, root.path) ? '' : toRelPath(root.path, context)
    if (relPath !== null) protectedPrefixes.add(relPath)
    console.warn(`[watch] skipped ${context}: ${describe(error)}`)
  }

  // Checked on both sides of inspecting the paths so a drive that drops out
  // and returns mid-burst cannot delete tracks that only read as missing while
  // the mount was away.
  const awayBefore = stored.length > 0 && (await isRootAway(root.path))

  for (const scope of scopes) {
    if (deps.signal?.aborted) break
    try {
      const info = await stat(scope.absPath)
      if (info.isDirectory()) {
        if ((await isLink(scope.absPath)) && (await leadsBackInside(root.path, scope.absPath))) {
          continue
        }
        for await (const file of walkAudioFilesFrom(root.path, scope.absPath, noteError)) {
          if (deps.signal?.aborted) break
          found.set(file.relPath, file)
        }
      } else if (
        info.isFile() &&
        !basename(scope.absPath).startsWith('.') &&
        hasSupportedExtension(scope.absPath)
      ) {
        forceParse.add(scope.relPath)
        found.set(scope.relPath, {
          absPath: scope.absPath,
          relPath: scope.relPath,
          mtime: Math.floor(info.mtimeMs),
          size: info.size
        })
      }
    } catch (error) {
      // ENOENT is the normal delete/rename half of a watcher burst. Any other
      // failure is recoverable and protects the old row until a later event.
      if (!hasErrorCode(error, 'ENOENT')) noteError(scope.absPath, error)
    }
  }

  const missing = affected
    .map((file) => file.relPath)
    .filter((relPath) => !found.has(relPath) && !inAnyScope(relPath, protectedPrefixes))
  if (missing.length > 0 && (awayBefore || (await isRootAway(root.path)))) {
    noteError(root.path, new Error(AWAY_REASON))
  }
  const vanished = missing.filter((relPath) => !inAnyScope(relPath, protectedPrefixes))

  const filesSeen = found.size
  const previous = new Map(stored.map((file) => [file.relPath, file]))
  const changed = [...found.values()].filter((file) => {
    const old = previous.get(file.relPath)
    return (
      forceParse.has(file.relPath) || !old || old.mtime !== file.mtime || old.size !== file.size
    )
  })

  for (let offset = 0; offset < changed.length; offset += BATCH_SIZE) {
    if (deps.signal?.aborted) break
    const pending = changed.slice(offset, offset + BATCH_SIZE)
    const parsed = await mapPool(pending, PARSE_CONCURRENCY, async (file) => {
      try {
        const tags = await deps.readMetadata(file.absPath)
        if (!describesAudio(tags)) {
          filesSkipped++
          console.warn(`[watch] skipped ${file.relPath}: no audio stream found`)
          return null
        }
        return { file, tags } satisfies ScannedTrack
      } catch (error) {
        filesSkipped++
        console.warn(`[watch] skipped ${file.relPath}: ${describe(error)}`)
        return null
      }
    })
    if (deps.signal?.aborted) break
    const indexed = parsed.filter((entry): entry is ScannedTrack => entry !== null)
    // D25: newly-reconciled files arrive as of this reconcile pass; a rescan of
    // an existing row keeps its original stamp because the upsert omits it.
    const changedAlbums = store.writeTracks(root.id, indexed, startedAtMs)
    deps.onAlbumsChanged?.(changedAlbums)
    tracksIndexed += indexed.length
    await yieldToEventLoop()
  }

  if (!deps.signal?.aborted) {
    const changedAlbums = store.deleteTracks(root.id, vanished)
    deps.onAlbumsChanged?.(changedAlbums)
  }

  const finishedAtMs = now()
  const progress: ScanProgress = {
    rootId: root.id,
    filesSeen,
    tracksIndexed,
    currentFile: null,
    done: true
  }
  deps.onProgress?.(progress)
  return {
    rootId: root.id,
    filesSeen,
    tracksIndexed,
    filesSkipped,
    startedAt: new Date(startedAtMs).toISOString(),
    finishedAt: new Date(finishedAtMs).toISOString()
  }
}

function collapseScopes(
  scopes: Array<{ absPath: string; relPath: string }>
): Array<{ absPath: string; relPath: string }> {
  return scopes
    .sort((a, b) => a.relPath.length - b.relPath.length)
    .filter(
      (scope, index, all) =>
        !all.slice(0, index).some((parent) => inScope(scope.relPath, parent.relPath))
    )
}

function inScope(relPath: string, scope: string): boolean {
  return scope === '' || relPath === scope || relPath.startsWith(`${scope}/`)
}

function inAnyScope(relPath: string, scopes: Iterable<string>): boolean {
  for (const scope of scopes) if (inScope(relPath, scope)) return true
  return false
}

const AWAY_REASON = 'folder is empty or unreachable, so its tracks were kept'

/**
 * Whether a library root looks disconnected rather than edited: missing,
 * unreadable, not a directory, or a completely empty directory (such as an
 * unmounted mount point on Linux).
 */
async function isRootAway(rootPath: string): Promise<boolean> {
  try {
    return (await readdir(rootPath)).length === 0
  } catch {
    return true
  }
}

function isSamePath(a: string, b: string): boolean {
  const left = resolve(a)
  const right = resolve(b)
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
}

/** Whether `absPath` is itself a link — true of a dangling one, false of a missing path. */
async function isLink(absPath: string): Promise<boolean> {
  try {
    return (await lstat(absPath)).isSymbolicLink()
  } catch {
    return false
  }
}

function hasErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === code
  )
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
