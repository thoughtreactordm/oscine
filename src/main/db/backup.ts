import type Database from 'better-sqlite3'
import {
  closeSync,
  fsyncSync,
  openSync,
  readdirSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync
} from 'node:fs'
import { basename, dirname, join } from 'node:path'

/**
 * A copy of the library from just before its schema last changed.
 *
 * Migrations are forward-only and each one is a transaction, so a migration that
 * fails costs nothing. What a transaction cannot undo is one that succeeds and
 * is wrong. The rows it dropped or rewrote are then gone, and a release that
 * fixes the migration has nothing left to fix them from. This file is what it
 * would read, or what the operator renames back over `library.db` to return to
 * the version of Oscine they came from.
 *
 * One is kept, named for the schema it holds: `library.db.v33.bak`. The cost is
 * the size of the library once more on disk, and a fraction of a second at the
 * one launch that migrates (100,000 tracks and half a million plays are under
 * 100 MB).
 */
const backupPath = (filePath: string, version: number): string => `${filePath}.v${version}.bak`

/** Every name this module writes, so nothing else beside the library is swept. */
function backupVersion(filePath: string, name: string): number | null {
  const prefix = `${basename(filePath)}.v`
  if (!name.startsWith(prefix)) return null
  const match = /^(\d+)\.bak$/.exec(name.slice(prefix.length))
  return match ? Number(match[1]) : null
}

/**
 * Copies the database as it stands. Returns the copy's path.
 *
 * `VACUUM INTO` rather than a file copy: it reads through SQLite, so what is
 * still in the write-ahead log is included, and nothing opens and closes the
 * live file behind SQLite's back, which on Linux would drop the locks this
 * process holds on it.
 *
 * Throws when the copy cannot be made. The caller decides what that is worth.
 */
export function backUpDatabase(db: Database.Database, filePath: string, version: number): string {
  const directory = dirname(filePath)
  const destination = backupPath(filePath, version)
  const temporary = `${destination}.tmp`

  // The migration needs room of its own afterwards. Taking the last of it for a
  // copy would turn a launch that would have worked into one that cannot.
  const { bavail, bsize } = statfsSync(directory)
  const size = statSync(filePath).size
  if (bavail * bsize < size * 2.5) {
    throw new Error(`not enough free space for a copy of ${size} bytes`)
  }

  try {
    // Left by a launch that was killed half-way; `VACUUM INTO` refuses to write
    // over a file.
    rmSync(temporary, { force: true })
    db.prepare('VACUUM INTO ?').run(temporary)
    // SQLite does not flush this file itself.
    const handle = openSync(temporary, 'r+')
    try {
      fsyncSync(handle)
    } finally {
      closeSync(handle)
    }
    renameSync(temporary, destination)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
  return destination
}

/**
 * Deletes the copies older than `version`'s.
 *
 * Called only once the migration it was taken for has gone through. Until then
 * an older copy may be the only good one: a run that fails at its third step
 * has already changed the schema twice, and the next launch backs up that.
 */
export function pruneBackups(filePath: string, version: number): void {
  const directory = dirname(filePath)
  for (const name of readdirSync(directory)) {
    const found = backupVersion(filePath, name)
    if (found !== null && found < version) rmSync(join(directory, name), { force: true })
  }
}
