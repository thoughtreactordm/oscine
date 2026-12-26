import { basename, posix } from 'node:path'
import { lstat, readdir, stat } from 'node:fs/promises'
import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import type { ScanProgress, ScanSummary } from '@shared/library'
import { toAbsPath, toRelPath } from '../db/paths'
import type { MetadataReader, TrackTags } from './metadata'
import type { LibraryStore, RootMounts, RootRow, ScannedTrack } from './store'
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
  /** Which device holds a folder, or `null`. Injectable so tests need no real mount. */
  deviceOf?: DeviceReader
}

type DeviceReader = (absPath: string) => Promise<number | null>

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
    await flush()

    const unseen = [...stored.keys()].filter((relPath) => !seen.has(relPath))
    const missing = unseen.filter((relPath) => !inAnyScope(relPath, protectedPrefixes))
    // Judged by what this walk saw rather than by a second look: a drive that
    // comes back between the two would vouch for files the walk never reached.
    const mounts = store.listMounts(root.id)
    const away = await findAwayPaths(root.path, missing, mounts, (scope) => anyInScope(seen, scope))
    for (const path of away) noteWalkError(path, new Error(AWAY_REASON))
    const vanished = missing.filter((relPath) => !inAnyScope(relPath, protectedPrefixes))

    // Written down before anything is deleted. A mount point already known is
    // kept while its drive is away, and forgotten once no track is left under it
    // or its files are there with no drive mounted: an ordinary folder now.
    const relPaths = new Set(await findMounts(root.path, seen, deps.deviceOf))
    for (const mount of mounts.relPaths) {
      const present = anyInScope(seen, mount) && (await holdsAnyAudio(root.path, mount))
      if (!present && (anyInScope(seen, mount) || anyInScope(unseen, mount))) relPaths.add(mount)
    }
    store.setMounts(root.id, {
      relPaths,
      known: mounts.known || unseen.length === vanished.length
    })
    const changedAlbums = store.deleteTracks(root.id, vanished, startedAtMs)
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
        relPath: absPath === root.path ? '' : toRelPath(root.path, absPath)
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
    const relPath = context === root.path ? '' : toRelPath(root.path, context)
    if (relPath !== null) protectedPrefixes.add(relPath)
    console.warn(`[watch] skipped ${context}: ${describe(error)}`)
  }

  // Asked on both sides of the look at the paths, and before the parsing that
  // follows it, so a drive that comes back part way through cannot vouch for
  // files that only read as deleted because it was gone.
  const mounts = store.listMounts(root.id)
  const holdsAudio = (scope: string) => holdsAnyAudio(root.path, scope)
  const awayBefore = await findAwayPaths(
    root.path,
    scopes.map((scope) => scope.relPath),
    mounts,
    holdsAudio
  )

  for (const scope of scopes) {
    try {
      const info = await stat(scope.absPath)
      if (info.isDirectory()) {
        if ((await isLink(scope.absPath)) && (await leadsBackInside(root.path, scope.absPath))) {
          continue
        }
        for await (const file of walkAudioFilesFrom(root.path, scope.absPath, noteError)) {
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
  if (missing.length > 0) {
    const awayAfter = await findAwayPaths(root.path, missing, mounts, holdsAudio)
    for (const path of new Set([...awayBefore, ...awayAfter])) {
      noteError(path, new Error(AWAY_REASON))
    }
  }
  const vanished = missing.filter((relPath) => !inAnyScope(relPath, protectedPrefixes))

  // A drive mounted since the last scan gets its first tracks this way.
  store.addMounts(root.id, await findMounts(root.path, found.keys(), deps.deviceOf))

  const filesSeen = found.size
  const previous = new Map(stored.map((file) => [file.relPath, file]))
  const changed = [...found.values()].filter((file) => {
    const old = previous.get(file.relPath)
    return (
      forceParse.has(file.relPath) || !old || old.mtime !== file.mtime || old.size !== file.size
    )
  })

  for (let offset = 0; offset < changed.length; offset += BATCH_SIZE) {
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
    const indexed = parsed.filter((entry): entry is ScannedTrack => entry !== null)
    // D25: newly-reconciled files arrive as of this reconcile pass; a rescan of
    // an existing row keeps its original stamp because the upsert omits it.
    const changedAlbums = store.writeTracks(root.id, indexed, startedAtMs)
    deps.onAlbumsChanged?.(changedAlbums)
    tracksIndexed += indexed.length
    await yieldToEventLoop()
  }

  const changedAlbums = store.deleteTracks(root.id, vanished, startedAtMs)
  deps.onAlbumsChanged?.(changedAlbums)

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

function anyInScope(relPaths: Iterable<string>, scope: string): boolean {
  for (const relPath of relPaths) if (inScope(relPath, scope)) return true
  return false
}

const AWAY_REASON = 'no audio files found there, so its tracks were kept'

/**
 * The folders holding `relPaths` whose storage looks away rather than emptied.
 *
 * Deleting a track takes its favorite, playlist entries and play history with
 * it, and a rescan brings back only the row — so a missing file has to be
 * evidence that the file was deleted, not that its drive is gone. An unmounted
 * drive leaves no error to catch: its mount point is still there, an ordinary
 * empty folder. What gives it away is that nothing is left. So each place a
 * different drive can be attached counts as away while no audio file can be found
 * in it, and its tracks stand until it holds one again. Those places are the
 * root, a linked folder inside it, and a folder an earlier scan found another
 * drive mounted on ({@link findMounts}) — that last one even when the folder has
 * gone, because desktops remove `/run/media/…` folders along with the drive.
 *
 * Until a scan has written the mount points down (`mounts.known`), a folder that
 * is completely empty might be one, and counts as away too.
 *
 * The cost is deliberate: such a place whose last track really was deleted keeps
 * listing it until something else is added, or until the operator removes the
 * library folder, which is the explicit way to forget one. An ordinary folder
 * inside the root is not such a place, and emptying it deletes its tracks.
 *
 * `holdsAudio` answers for a scope in {@link inScope}'s terms, where `''` is the
 * whole root. Returns absolute paths, as the walk's own error handler gets.
 */
async function findAwayPaths(
  rootPath: string,
  relPaths: readonly string[],
  mounts: RootMounts,
  holdsAudio: (scope: string) => boolean | Promise<boolean>
): Promise<string[]> {
  if (relPaths.length === 0) return []
  if (!(await holdsAudio(''))) return [rootPath]

  const away: string[] = []
  const checked = new Set<string>(['', '.'])
  for (const relPath of relPaths) {
    for (let scope = relPath; !checked.has(scope); scope = posix.dirname(scope)) {
      checked.add(scope)
      const absPath = toAbsPath(rootPath, scope)
      if (absPath === null) continue
      const detachable =
        mounts.relPaths.has(scope) ||
        ((await isLink(absPath)) && !(await leadsBackInside(rootPath, absPath))) ||
        (!mounts.known && (await isEmptyDirectory(absPath)))
      if (detachable && !(await holdsAudio(scope))) away.push(absPath)
    }
  }
  return away
}

/**
 * The folders above `relPaths` where another filesystem is mounted, relative to
 * the root: the ones whose device differs from their parent's. A link is left
 * out, since it says on its own that its contents live elsewhere.
 */
async function findMounts(
  rootPath: string,
  relPaths: Iterable<string>,
  deviceOf: DeviceReader = readDevice
): Promise<string[]> {
  const folders = new Set<string>()
  for (const relPath of relPaths) {
    for (
      let folder = posix.dirname(relPath);
      folder !== '.' && !folders.has(folder);
      folder = posix.dirname(folder)
    ) {
      folders.add(folder)
    }
  }
  if (folders.size === 0) return []

  const devices = new Map<string, number | null>([['.', await deviceOf(rootPath)]])
  await mapPool([...folders], PARSE_CONCURRENCY, async (folder) => {
    const absPath = toAbsPath(rootPath, folder)
    devices.set(folder, absPath === null ? null : await deviceOf(absPath))
  })

  const mounts: string[] = []
  for (const folder of folders) {
    const device = devices.get(folder)
    const parent = devices.get(posix.dirname(folder))
    if (device == null || parent == null || device === parent) continue
    const absPath = toAbsPath(rootPath, folder)
    if (absPath !== null && !(await isLink(absPath))) mounts.push(folder)
  }
  return mounts
}

async function readDevice(absPath: string): Promise<number | null> {
  try {
    return (await stat(absPath)).dev
  } catch {
    return null
  }
}

async function isEmptyDirectory(absPath: string): Promise<boolean> {
  try {
    return (await readdir(absPath)).length === 0
  } catch {
    return false
  }
}

/** Whether one supported audio file can be reached below `scope`. Stops at the first. */
async function holdsAnyAudio(rootPath: string, scope: string): Promise<boolean> {
  const startPath = scope === '' ? rootPath : toAbsPath(rootPath, scope)
  if (startPath === null) return false
  const first = await walkAudioFilesFrom(rootPath, startPath).next()
  return first.done !== true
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
