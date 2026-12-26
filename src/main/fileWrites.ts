import { randomBytes } from 'node:crypto'
import { chmodSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { chmod, open, realpath, rename, stat, unlink } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'

/**
 * Writing a file the operator will want back.
 *
 * Two rules, shared by every export so none of them has to remember either:
 *
 * - **A file is replaced whole or not at all.** `writeFile` empties the old file
 *   before it has written the new one, so a full disk or a crash leaves neither.
 *   The new bytes go to a sibling, are flushed, and are renamed over the old
 *   ones, which is atomic within a directory on both platforms.
 * - **Only a file the operator agreed to replace is replaced.** The save dialog
 *   asks about the name that was typed. When the extension is put on afterwards
 *   the name is a different one, and nobody was asked about it.
 */

/** Replaces `path` with `contents`, leaving the old file alone if that fails. */
export async function writeFileAtomic(path: string, contents: string | Uint8Array): Promise<void> {
  // Through a symlink to what it points at, as a plain write would go: renaming
  // over the link itself would leave the real file behind, out of date.
  const target = await realpath(path).catch(() => path)
  const mode = await stat(target).then(
    (existing) => existing.mode & 0o777,
    () => null
  )
  // Not derived from the target's name, which may already be as long as a name
  // can be.
  const temporary = join(dirname(target), `.oscine-${randomBytes(6).toString('hex')}.tmp`)

  try {
    const handle = await open(temporary, 'wx')
    try {
      await handle.writeFile(contents)
      // A rename can reach the disk before the bytes it names do. Some mounts
      // refuse the flush outright, which is no reason to refuse the export.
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
    // Nothing there yet, so nothing to follow or to match.
  }
  const temporary = join(dirname(target), `.oscine-${randomBytes(6).toString('hex')}.tmp`)
  try {
    writeFileSync(temporary, contents, { flag: 'wx', flush: true })
    if (mode !== null) chmodSync(temporary, mode)
    renameSync(temporary, target)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

/**
 * Writes `contents` to `path`, or beside it as `name (2).ext` when that name is
 * taken. Resolves the path that was written.
 */
export async function writeNewFile(path: string, contents: string | Uint8Array): Promise<string> {
  const extension = extname(path)
  const stem = basename(path, extension)
  for (let n = 1; ; n += 1) {
    const candidate = n === 1 ? path : join(dirname(path), `${stem} (${n})${extension}`)
    try {
      // Claims the name in the same step that finds it free, so nothing that
      // appears in between is overwritten either.
      await (await open(candidate, 'wx')).close()
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
      throw error
    }
    try {
      await writeFileAtomic(candidate, contents)
      return candidate
    } catch (error) {
      await unlink(candidate).catch(() => undefined)
      throw error
    }
  }
}

/**
 * Writes an export to the file the save dialog named.
 *
 * `picked` is what the dialog answered and `destination` is that name with the
 * format's extension guaranteed. When the two are the same the dialog has
 * already asked about replacing it; when they are not, a file in the way is kept
 * and the export takes the next free name. Resolves the path that was written.
 */
export async function writeExport(
  picked: string,
  destination: string,
  contents: string
): Promise<string> {
  if (destination !== picked) return writeNewFile(destination, contents)
  await writeFileAtomic(destination, contents)
  return destination
}
