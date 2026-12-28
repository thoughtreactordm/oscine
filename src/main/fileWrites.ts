import { randomBytes } from 'node:crypto'
import {
  chmodSync,
  closeSync,
  fsyncSync,
  openSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { chmod, open, realpath, rename, stat, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/**
 * Atomic file replacement shared by exports, theme imports, and Noctalia config.
 *
 * `writeFile` truncates an existing file before writing the new bytes, so a full
 * disk or crash leaves neither version. Writing to a sibling temp file, flushing,
 * and renaming over the target ensures the file is replaced whole or not at all.
 */

/** Replaces `path` with `contents`, leaving the old file alone if that fails. */
export async function writeFileAtomic(path: string, contents: string | Uint8Array): Promise<void> {
  // Follow symlinks to their target, as a plain write would: renaming over the
  // link itself would leave the real file behind and out of date.
  const target = await realpath(path).catch(() => path)
  const mode = await stat(target).then(
    (existing) => existing.mode & 0o777,
    () => null
  )
  // Not derived from the target's name, which may already be near NAME_MAX.
  const temporary = join(dirname(target), `.oscine-${randomBytes(6).toString('hex')}.tmp`)

  try {
    const handle = await open(temporary, 'wx')
    try {
      await handle.writeFile(contents)
      // Some mounts refuse fsync outright; that is no reason to fail the write.
      await handle.sync().catch(() => undefined)
    } finally {
      await handle.close()
    }
    if (mode !== null) await chmod(temporary, mode).catch(() => undefined)
    await rename(temporary, target)
  } catch (error) {
    await unlink(temporary).catch(() => undefined)
    throw error
  }
}

/** {@link writeFileAtomic} for the few callers that are synchronous throughout. */
export function writeFileAtomicSync(path: string, contents: string): void {
  let target = path
  let mode: number | null = null
  try {
    target = realpathSync(path)
    mode = statSync(target).mode & 0o777
  } catch {
    // Nothing there yet, so nothing to follow or match.
  }
  const temporary = join(dirname(target), `.oscine-${randomBytes(6).toString('hex')}.tmp`)
  try {
    const fd = openSync(temporary, 'wx')
    try {
      writeFileSync(fd, contents)
      try {
        fsyncSync(fd)
      } catch {
        // Best-effort flush, matching the async version on mounts that refuse fsync.
      }
    } finally {
      closeSync(fd)
    }
    if (mode !== null) {
      try {
        chmodSync(temporary, mode)
      } catch {
        // Best-effort mode preservation on filesystems that reject chmod.
      }
    }
    renameSync(temporary, target)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}
