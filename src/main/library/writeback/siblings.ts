import { randomBytes } from 'node:crypto'
import { lstat, rename } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'

/**
 * The hidden files a tag write keeps beside a song while it works, and the way
 * back from one that was left there. Apart from the engine so the library walk can
 * restore an original without loading a tag library.
 */

/**
 * A hidden temp/backup sibling of `absPath`, keeping its extension.
 *
 * Same directory so the rename is same-filesystem and atomic; a random suffix so
 * two concurrent flushes of one file cannot collide on the name; the original
 * extension retained so the container library detects the format from the temp
 * exactly as it would from the original. `role` distinguishes the staging copy
 * (`tmp`) from the original-preserving backup (`bak`); both carry the shared
 * `oscine-wb-` infix so a crash-orphaned sibling is recognisable and the
 * atomicity tests can assert none was left behind.
 *
 * `writtenExt` is the extension the file is known by when that is a link to a
 * target named otherwise, which only the staging copy needs.
 */
const MAX_FILENAME_BYTES = 255

export function hiddenSibling(absPath: string, role: 'tmp' | 'bak', writtenExt?: string): string {
  const ext = extname(absPath)
  const targetExt = writtenExt ?? ext
  const suffix = `.oscine-wb-${role}-${randomBytes(6).toString('hex')}${targetExt}`
  const base = basename(absPath, ext)
  const full = `.${base}${suffix}`
  // Keep under POSIX NAME_MAX (255 UTF-8 bytes) so long track filenames never
  // fail with ENAMETOOLONG when creating the staging copy or backup sibling.
  const name = Buffer.byteLength(full, 'utf8') <= MAX_FILENAME_BYTES ? full : suffix
  return join(dirname(absPath), name)
}

/** A backup's name, as {@link hiddenSibling} writes it: the original's stem and extension. */
const BACKUP_NAME = /^\.(.+)\.oscine-wb-bak-[0-9a-f]{12}(\.[^.]*)?$/s

/**
 * Puts back originals that a stopped write-back left only under a backup name.
 *
 * A write used to move the original aside before the new file took its place, and
 * a crash or a quit in between left the song hidden, with nothing at its path. A
 * scan would then have read it as deleted and dropped its row, along with its
 * favorite, playlist entries and history. The walk calls this with each folder's
 * listing before it looks at the files in it.
 *
 * Only a missing original is restored; a backup beside a file that is there is
 * left alone, because a flush may be using it. Of several, the last modified wins.
 * Returns the names restored, and never throws.
 */
export async function restoreOrphanedBackups(
  dirPath: string,
  names: readonly string[]
): Promise<string[]> {
  const present = new Set(names)
  const orphans = new Map<string, { backup: string; mtimeMs: number }>()
  for (const name of names) {
    const match = BACKUP_NAME.exec(name)
    if (match === null) continue
    const original = `${match[1]}${match[2] ?? ''}`
    if (present.has(original)) continue
    const backup = join(dirPath, name)
    const info = await lstat(backup).catch(() => null)
    if (info === null || info.isDirectory()) continue
    const found = orphans.get(original)
    if (found === undefined || info.mtimeMs > found.mtimeMs) {
      orphans.set(original, { backup, mtimeMs: info.mtimeMs })
    }
  }

  const restored: string[] = []
  for (const [original, { backup }] of orphans) {
    const absPath = join(dirPath, original)
    try {
      // The listing is a moment old, so ask again before putting a file there.
      if (await exists(absPath)) continue
      await rename(backup, absPath)
      restored.push(original)
      console.warn(`[writeback] restored ${absPath} from ${backup}`)
    } catch (error) {
      console.warn(`[writeback] ${absPath} is missing and only ${backup} holds it:`, error)
    }
  }
  return restored
}

/** Whether anything is at a path, link or file. Any failure but absence counts as yes. */
export async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ENOENT'
  }
}
