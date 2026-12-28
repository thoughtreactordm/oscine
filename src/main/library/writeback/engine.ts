import type { Stats } from 'node:fs'
import {
  chown,
  copyFile,
  link,
  lstat,
  open,
  realpath,
  rename,
  stat,
  unlink,
  utimes
} from 'node:fs/promises'
import { dirname, extname } from 'node:path'
import { File as TagFile } from 'node-taglib-sharp'
import { splitGenres } from '@shared/genre'
import type { TagFieldKey } from '@shared/tagFields'
import type { WritebackFailureCode } from '@shared/tagWriteback'
import { artworkHash } from '../derivedArtwork'
import {
  readEmbeddedArtwork,
  readTrackTags,
  resolveFrontCover,
  type EmbeddedArtwork,
  type EmbeddedArtworkReader,
  type MetadataReader,
  type TrackTags
} from '../metadata'
import {
  readTagFields,
  refusedTagField,
  verifyTagFields,
  type TagFieldReader
} from './genericFields'
import { exists, hiddenSibling } from './siblings'
import {
  applyWritableTags,
  resolveCodecWriter,
  writtenNames,
  type ArtworkWriteIntent,
  type WritableTags,
  type WritebackCodec
} from './writer'

/**
 * The atomic tag-write engine — **W16-3**, design authority `oscine-tag-writeback`
 * → "The write engine" + "Atomic write + backup + rollback". Owns **R6
 * (tag-write corruption)**, the one Oscine operation that can destroy an
 * operator's file. Main-process only (the renderer never touches the filesystem).
 *
 * ## Atomicity — never mutate the original in place
 *
 * D7's "atomic-write handling" precondition, discharged literally:
 *
 *   1. Copy the original to a temp sibling in the **same directory**, so the
 *      later rename stays on one filesystem and is therefore atomic.
 *   2. Apply the tags to the *copy* — the container library rewrites the tag
 *      region of the temp, never the original, and never a byte of audio.
 *   3. `fsync` the temp so its bytes are on disk before it becomes the original.
 *   4. Give the original a second name, a backup sibling, then atomic-`rename` the
 *      temp over it. There is no moment without a complete file at the song's
 *      path, so a crash or a quit in the middle cannot make the song vanish. The
 *      backup is a hard link, which copies nothing; a filesystem without hard
 *      links (FAT, exFAT, some network shares) pays for a full copy instead. The
 *      untouched original survives there until the verify clears or restores it.
 *   5. Re-read the file and verify the tags read back as intended. A `set` or
 *      `clear` artwork intent extends that check to the front-cover bytes,
 *      compared by hash (R6's binary payload), and every written generic field
 *      is re-read through the taglib accessor it was written with (W16-17). On
 *      any mismatch or read failure, rename the backup back over the write so
 *      the file is left byte-identical, and report the file failed; on success,
 *      drop the backup.
 *
 * The backup-and-rollback in steps 4–5 is the recoverability half of R6's
 * mitigation (**W16-4**). Any failure *before* the swap removes the temp and
 * leaves the original byte-identical — the copy-then-swap shape gives that for
 * free. Once the swap has happened a failed verify is no longer a dead end: the
 * preserved backup is rolled back over the bad write, so a *post*-rename failure is
 * recoverable too. This engine reports a per-file outcome and never throws for a
 * per-file problem, so one file's failure cannot abort a batch.
 *
 * ## What the new file keeps
 *
 * The write lands on the file a symlink points at, not on the link, so a library
 * of links into a collection corrects the collection. Permissions carry over, and
 * the owner and group do as far as the user running the app may set them. Extended
 * attributes and ACLs do not: Node has no way to read them. A file with other hard
 * links is replaced under this name alone; the other names keep the old bytes, so
 * a copy being seeded or snapshotted elsewhere is never altered behind its back.
 *
 * Cross-platform throughout: paths go through `node:path`, the temp sibling keeps
 * the original extension so the container is detected the same way, and the one
 * durability step the platforms disagree on (a directory `fsync`) is best-effort.
 */

/**
 * Why a write did not complete. Each maps to a distinct per-file report line.
 *
 * Sourced from `@shared/tagWriteback` so the engine's codes and the review's
 * renderer-safe {@link WritebackFailureCode} are one union, not two that drift.
 */
export type WriteFailureCode = WritebackFailureCode

/** The result of writing one file: a success with its codec, or a typed failure. */
export type WriteOutcome =
  | { readonly ok: true; readonly codec: WritebackCodec; readonly path: string }
  | {
      readonly ok: false
      readonly code: WriteFailureCode
      readonly reason: string
      readonly path: string
      /** With `not-restored`: where the untouched original is. */
      readonly backup?: string
    }

/**
 * Injectable seams, defaulting to the real container and reader.
 *
 * `applyTags` is the container write (default: node-taglib-sharp on the temp
 * copy); `read` is the verification read (default: the same `readTrackTags` the
 * diff mints `current` from, so the write is verified through the exact reader
 * the app will re-scan it with). `readArtwork` is the binary half of that verify
 * (default: `readEmbeddedArtwork`) and is only consulted when the intent is
 * `set` or `clear` — an `unchanged` flush must not pay to decode covers.
 * `readFields` is the generic half (W16-17, default: the taglib {@link readTagFields}
 * — the same accessor the write went through) and is only consulted when the
 * write carries generic fields. `link` and `rename` are the two filesystem steps
 * whose failure has a path of its own. All are injected so the atomic mechanics
 * can run without a real audio file, a native tag library or a second filesystem.
 */
export interface WriteEngineDeps {
  readonly applyTags?: (tempPath: string, desired: WritableTags) => void
  readonly read?: MetadataReader
  readonly readArtwork?: EmbeddedArtworkReader
  readonly readFields?: TagFieldReader
  readonly link?: (existing: string, name: string) => Promise<void>
  readonly rename?: (from: string, to: string) => Promise<void>
}

/** The default container write: open the temp copy, set the fields, save, close. */
function applyViaTaglib(tempPath: string, desired: WritableTags): void {
  const file = TagFile.createFromPath(tempPath)
  try {
    applyWritableTags(file, desired)
    file.save()
  } finally {
    file.dispose()
  }
}

/** The file a write must land on: a link's target, or the path itself. */
async function writeTarget(absPath: string): Promise<string> {
  return (await lstat(absPath)).isSymbolicLink() ? realpath(absPath) : absPath
}

/**
 * Gives a copy the group of the file it stands in for.
 *
 * `copyFile` carries the permissions, and the owner and group together. It cannot
 * carry them when the file belongs to someone else, but the group alone may still
 * be ours to set, and on a shared collection the group is what keeps it shared.
 */
async function matchGroup(path: string, original: Stats): Promise<void> {
  const { uid, gid } = await stat(path)
  if (gid !== original.gid) await chown(path, uid, original.gid).catch(() => {})
}

/**
 * Keeps the original under a second name without ever taking it off its own.
 *
 * A hard link where the filesystem has them; a full copy, times and all, where it
 * does not.
 */
async function keepOriginal(
  target: string,
  backup: string,
  original: Stats,
  makeLink: (existing: string, name: string) => Promise<void>
): Promise<void> {
  try {
    await makeLink(target, backup)
    return
  } catch {
    // No hard links here, whatever errno this filesystem says it with.
  }
  await copyFile(target, backup)
  await matchGroup(backup, original)
  await fsyncPath(backup)
  await utimes(backup, original.atime, original.mtime)
}

/** `fsync` a path's data to disk, then close the handle. */
async function fsyncPath(path: string): Promise<void> {
  const handle = await open(path, 'r+')
  try {
    await handle.sync()
  } finally {
    await handle.close()
  }
}

/**
 * Best-effort `fsync` of a directory so the rename itself is durable.
 *
 * POSIX makes a directory `fsync` the way to persist a rename; Windows has no
 * equivalent and rejects a directory handle here. Swallowing that is not a
 * platform branch — it is one uniform attempt that degrades to a no-op wherever
 * the OS declines it, the rename having already flushed the file data above.
 */
async function bestEffortDirSync(dir: string): Promise<void> {
  try {
    const handle = await open(dir)
    try {
      await handle.sync()
    } finally {
      await handle.close()
    }
  } catch {
    // Directory fsync unsupported on this platform; the file data is already durable.
  }
}

/** Remove a temp file, ignoring the case where it is already gone. */
async function safeUnlink(path: string): Promise<void> {
  await unlink(path).catch(() => {})
}

/**
 * Roll the preserved original back over a failed write, byte-identical.
 *
 * `backup` is the original file under its second name; renaming it over `target`
 * atomically replaces the bad write with it, then a best-effort directory `fsync`
 * makes that restoration durable. Returns `null` once it is back. A failure here is
 * the one case the engine cannot paper over: it leaves the backup on disk rather
 * than deleting the only good copy, and returns why, so the caller can say that the
 * original was not put back and where it is.
 */
async function rollback(
  backup: string,
  target: string,
  move: (from: string, to: string) => Promise<void>
): Promise<string | null> {
  try {
    await move(backup, target)
  } catch (error) {
    return message(error)
  }
  await bestEffortDirSync(dirname(target))
  return null
}

/** A string tag trimmed to the reader's rule: whitespace-only reads back as absent. */
function normText(value: string | null): string | null {
  if (value === null) return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/**
 * Whether the file now holds the desired tags, or the first field that does not.
 *
 * Only the fields the write set are checked; an omitted one was never assigned.
 * Verifies through `after` — a fresh read from the production reader — so a pass
 * means a re-scan would see exactly the merged state, not merely that the
 * container library agrees with itself. Genre is compared as the frame the app
 * derives (`splitGenres` of the first value), because that, not the raw bytes, is
 * what the write is trying to make true; a label that cannot survive the join and
 * re-split (one containing a `;`, `/` or `,`) surfaces here as a mismatch rather
 * than as silent drift, which is the honest result for the one write that can
 * corrupt.
 */
function verify(after: TrackTags, desired: WritableTags): string | null {
  const text = (value: string | null | undefined): string | null | undefined =>
    value === undefined ? undefined : normText(value)
  const first = (value: WritableTags['artist']): string | null | undefined =>
    value === undefined ? undefined : (writtenNames(value)[0] ?? null)
  const several = (value: WritableTags['artist']): string | undefined =>
    Array.isArray(value) && value.length > 1 ? value.join('; ') : undefined
  const checks: ReadonlyArray<
    [string, string | number | null, string | number | null | undefined]
  > = [
    ['title', after.title, text(desired.title)],
    ['artist', after.artist, first(desired.artist)],
    ['artists', after.artists?.shown ?? null, several(desired.artist)],
    ['album artist', after.albumArtist, first(desired.albumArtist)],
    ['album artists', after.albumArtists?.shown ?? null, several(desired.albumArtist)],
    ['album', after.album, text(desired.album)],
    ['year', after.year, desired.year],
    ['track', after.trackNo, desired.trackNo],
    ['disc', after.discNo, desired.discNo]
  ]
  for (const [field, got, want] of checks) {
    if (want !== undefined && got !== want) {
      return `${field}: expected ${JSON.stringify(want)} but file holds ${JSON.stringify(got)}`
    }
  }

  if (desired.genres !== undefined) {
    const gotGenres = splitGenres(after.genre)
    const wantGenres = desired.genres
    const genreMatch =
      gotGenres.length === wantGenres.length &&
      gotGenres.every((g, i) => g.key === wantGenres[i].key && g.genre === wantGenres[i].label)
    if (!genreMatch) {
      const shown = gotGenres.map((g) => g.genre)
      const target = wantGenres.map((g) => g.label)
      return `genres: expected ${JSON.stringify(target)} but file holds ${JSON.stringify(shown)}`
    }
  }

  return null
}

/**
 * Whether the flushed front cover matches the intent, compared by hash.
 *
 * Presence is not enough: a short-written or swapped cover still *is* a front
 * cover, and R6 for a binary payload is that the bytes that landed are the
 * bytes that were asked for. `clear` is the symmetric check — no front cover
 * remains, other pictures may. `unchanged` is a no-op so a scalar-only flush
 * never opens the pictures.
 */
function verifyArtwork(
  pictures: readonly EmbeddedArtwork[],
  intent: ArtworkWriteIntent
): string | null {
  if (intent.kind === 'unchanged') return null
  const front = resolveFrontCover(pictures)
  if (intent.kind === 'clear') {
    return front === null ? null : 'artwork: expected no front cover but file holds one'
  }
  if (front === null) {
    return 'artwork: expected front cover but file has none'
  }
  const got = artworkHash(front.bytes)
  const want = artworkHash(intent.bytes)
  if (got !== want) {
    return `artwork: expected hash ${want} but file holds ${got}`
  }
  return null
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Writes `desired` into the file at `absPath`, atomically, and verifies it.
 *
 * Returns a per-file {@link WriteOutcome} and never throws for a per-file
 * problem, so a batch caller (W16-6) can report each file and keep going. Refuses
 * a format outside the v1 codec set before touching the file. Whether the write
 * fails before the swap or fails verify after it, the file is left byte-identical
 * to its pre-flush state — the pre-swap failures never touch it, the post-swap
 * ones roll the preserved backup back over it. The one exception has its own code:
 * `not-restored` is a rollback that failed, and names where the original is.
 */
export async function writeTags(
  absPath: string,
  desired: WritableTags,
  deps: WriteEngineDeps = {}
): Promise<WriteOutcome> {
  const writer = resolveCodecWriter(absPath)
  if (writer === null) {
    return {
      ok: false,
      code: 'unsupported-format',
      reason: `refusing ${extname(absPath) || '(no extension)'}: not a v1 write-back codec`,
      path: absPath
    }
  }

  // A held generic field never reaches a file, whatever the caller asked for
  // (Decision D): refused here, before a byte is at risk. Read-only is not a
  // write refusal (D37 Decision B) — the hand-edit entry points own that.
  const genericKeys = Object.keys(desired.fields ?? {}) as TagFieldKey[]
  const refused = refusedTagField(genericKeys)
  if (refused !== null) {
    return {
      ok: false,
      code: 'write-failed',
      reason: `refusing tag field ${refused}: not admitted to write-back`,
      path: absPath
    }
  }

  const apply = deps.applyTags ?? applyViaTaglib
  const read = deps.read ?? readTrackTags
  const readArtwork = deps.readArtwork ?? readEmbeddedArtwork
  const readFields = deps.readFields ?? readTagFields
  const makeLink = deps.link ?? link
  const move = deps.rename ?? rename

  const fail = (code: WriteFailureCode, reason: string): WriteOutcome => ({
    ok: false,
    code,
    reason,
    path: absPath
  })

  let target: string
  let original: Stats
  try {
    target = await writeTarget(absPath)
    original = await stat(target)
  } catch (error) {
    return fail('write-failed', message(error))
  }
  const temp = hiddenSibling(target, 'tmp', extname(absPath))
  const backup = hiddenSibling(target, 'bak')

  // Stage the write on a temp copy. Any failure here leaves the original intact.
  try {
    await copyFile(target, temp)
    apply(temp, desired)
    await matchGroup(temp, original)
    await fsyncPath(temp)
    // Another program saved the file while the copy was being edited. Swapping now
    // would undo what it wrote, so leave the file to the next review.
    const now = await stat(target)
    if (now.mtimeMs !== original.mtimeMs || now.size !== original.size) {
      throw new Error('the file changed while its tags were being written')
    }
  } catch (error) {
    await safeUnlink(temp)
    return fail('write-failed', message(error))
  }

  // Keep the original under a second name, then swap the staged copy in over it.
  // The song's path holds a whole file throughout, so a failure at either step has
  // nothing to put back.
  try {
    await keepOriginal(target, backup, original, makeLink)
    // Re-check right before the swap: on filesystems without hard links,
    // `keepOriginal` did a full copy + fsync during which another tool may have
    // edited `target`.
    const beforeSwap = await stat(target)
    if (beforeSwap.mtimeMs !== original.mtimeMs || beforeSwap.size !== original.size) {
      throw new Error('the file changed while its tags were being written')
    }
    await move(temp, target)
  } catch (error) {
    await safeUnlink(temp)
    if (await exists(target)) await safeUnlink(backup)
    return fail('write-failed', message(error))
  }
  await bestEffortDirSync(dirname(target))

  // Read-back verify. On any mismatch or read failure the write is unsound, so roll
  // the preserved original back over it — leaving the file byte-identical to its
  // pre-flush state — and report the file failed without aborting the batch.
  let mismatch: string | null
  try {
    mismatch = verify(await read(absPath), desired)
    if (mismatch === null && desired.artwork.kind !== 'unchanged') {
      mismatch = verifyArtwork(await readArtwork(absPath), desired.artwork)
    }
    if (mismatch === null && desired.fields !== undefined && genericKeys.length > 0) {
      mismatch = verifyTagFields(await readFields(absPath, genericKeys), desired.fields)
    }
  } catch (error) {
    mismatch = message(error)
  }
  if (mismatch !== null) {
    const stuck = await rollback(backup, target, move)
    if (stuck === null) return fail('verify-failed', mismatch)
    return {
      ok: false,
      code: 'not-restored',
      reason: `${mismatch}; the original could not be put back (${stuck}) and is kept at ${backup}`,
      path: absPath,
      backup
    }
  }

  // The write stands; drop the now-superfluous backup.
  await safeUnlink(backup)
  return { ok: true, codec: writer.codec, path: absPath }
}
