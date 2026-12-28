import { access, rename, unlink } from 'node:fs/promises'
import { dirname, posix, resolve } from 'node:path'
import type { RipCollision } from '@shared/cdrip'
import { toRelPath } from '../db/paths'
import { reconcilePaths, type ScanDeps } from '../library/scanner'
import type { LibraryStore, RootRow } from '../library/store'

/**
 * The last twenty metres of a rip — **W18-6**.
 *
 * The encoder writes `<final>.<random>.part` next to the destination; this
 * module `rename`s it onto the final name (same-directory, therefore
 * same-device, therefore atomic — W18-4 refused a cross-device dest so this
 * cannot become a copy), then calls `reconcilePaths` with those paths so the
 * library indexes them even when `library.watcherEnabled` is off.
 *
 * Collision policy is applied here, before the encoder runs, so `skip` never
 * rips a byte and `suffix` picks a free sibling rather than looping at the
 * rename. Same discipline as W16's atomic write: never write the final name
 * in place.
 */

/** Cap on `{stem} (n)` so a full folder cannot hang the rip. */
export const MAX_RIP_COLLISION_SUFFIX = 999

export type RipDestResolver = (rootId: number, relPath: string) => string | null

/**
 * Decide the final dest for one track under the operator's collision policy.
 *
 * `claimed` holds the names this rip has already settled, as
 * {@link ripPathKey}s. Two tracks can render to one name (a template without
 * `{track}`, two songs called "Interlude"), and the policy is about files that
 * were there before, so a claimed name is never skipped or overwritten: the
 * track moves on to ` (2)` … ` (999)`, and the policy applies to the first name
 * that is its own. That also makes a repeat rip line up with the last one.
 *
 * `skip` touches nothing and reports the name it found taken. `overwrite` keeps
 * the existing path, which the `.part` sibling will replace. `suffix` passes
 * over taken names as well, and throws if every candidate is.
 */
export async function placeRipDest(params: {
  onCollision: RipCollision
  rootId: number
  relPath: string
  absPath: string
  resolvePath: RipDestResolver
  claimed?: ReadonlySet<string>
}): Promise<{ relPath: string; absPath: string; skip: boolean }> {
  const { onCollision, rootId, relPath, absPath, resolvePath, claimed } = params
  const ext = posix.extname(relPath)
  const stem = ext === '' ? relPath : relPath.slice(0, relPath.length - ext.length)
  for (let n = 1; n <= MAX_RIP_COLLISION_SUFFIX; n++) {
    const candidate = n === 1 ? relPath : `${stem} (${n})${ext}`
    if (claimed?.has(ripPathKey(candidate))) continue
    const abs = n === 1 ? absPath : resolvePath(rootId, candidate)
    if (abs === null) continue
    if (!(await pathExists(abs))) return { relPath: candidate, absPath: abs, skip: false }
    if (onCollision !== 'suffix') {
      return { relPath: candidate, absPath: abs, skip: onCollision === 'skip' }
    }
  }
  throw new Error('collision suffix exhausted')
}

/**
 * One name per file on every platform: Windows and most external drives fold
 * case, so `Intro` and `INTRO` are the same file there.
 */
export function ripPathKey(relPath: string): string {
  return relPath.normalize('NFC').toLowerCase()
}

/**
 * Atomic handoff of a finished `.part` onto `finalAbs`.
 *
 * The part must already be a sibling of the destination — that is the
 * same-device guarantee. `rename` replaces the file under that name in one
 * step on every platform (Node asks Windows for it explicitly), so with
 * `replaceExisting` the old file is there until the new one is, and still there
 * if the rename fails. Without it, a file that turned up during the rip is left
 * alone.
 */
export async function commitRipPart(
  partPath: string,
  finalAbs: string,
  replaceExisting: boolean
): Promise<void> {
  if (resolve(dirname(partPath)) !== resolve(dirname(finalAbs))) {
    throw new Error('rip part is not a sibling of the destination')
  }
  if (!replaceExisting && (await pathExists(finalAbs))) {
    throw new Error('rip destination was taken while the track was read')
  }
  await rename(partPath, finalAbs)
}

/**
 * Index the files just renamed into `root`. Returns their track ids in
 * `absPaths` order.
 *
 * `reconcilePaths` is idempotent on unchanged files, so the watcher's later
 * pass of the same paths is a no-op rather than a second identity.
 */
export async function ingestRippedTracks(
  store: LibraryStore,
  root: Pick<RootRow, 'id' | 'path'>,
  absPaths: readonly string[],
  deps: ScanDeps
): Promise<number[]> {
  if (absPaths.length === 0) return []
  await reconcilePaths(store, root, absPaths, deps)

  const byRel = new Map(
    store.listTrackFiles(root.id).map((file) => [file.relPath, file.id] as const)
  )
  const ids: number[] = []
  for (const absPath of absPaths) {
    const relPath = toRelPath(root.path, absPath)
    if (relPath === null) continue
    const id = byRel.get(relPath)
    if (id !== undefined) ids.push(id)
  }
  return ids
}

export async function pathExists(absPath: string): Promise<boolean> {
  try {
    await access(absPath)
    return true
  } catch {
    return false
  }
}

export async function removeQuietly(absPath: string): Promise<void> {
  try {
    await unlink(absPath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}
