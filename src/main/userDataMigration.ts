import { app } from 'electron'
import { existsSync, readdirSync, readlinkSync, renameSync, rmdirSync } from 'node:fs'
import { hostname } from 'node:os'
import { basename, join } from 'node:path'
import { USER_DATA_ARTIFACTS } from './db/artifacts'

/**
 * The one-time relocation of the userData directory across the Fermata → Oscine
 * rename.
 *
 * `app.getPath('userData')` is derived from the app name, and the rename changes
 * that name: the library SQLite database, the settings registry, the artwork
 * cache, the scrobble outbox and the sealed Last.fm credentials all live under
 * it. Without this, the first launch under the new name resolves an empty
 * directory and every existing install — dev machines included — boots with no
 * library and no sign-in. So the move happens once, at startup, before anything
 * opens the database.
 *
 * The directory is renamed, not copied: it is a same-filesystem move within the
 * userData parent, which is atomic and cannot half-populate the new location.
 *
 * What it cannot rely on is the new directory being absent. Electron creates it
 * before the first line of the app has run, and taking the single-instance lock
 * puts files in it, so "does it exist" is true on the very launch this is for.
 * The question that matters is whether Oscine has ever kept anything there.
 */

/**
 * The pre-rename folder name for each post-rename one.
 *
 * Electron names the directory after the app name, which is the lowercase
 * package `name` (`oscine`) in a dev run and the `productName` (`Oscine`) in a
 * packaged build. Each maps to the Fermata folder that carried the same casing,
 * so keying off the current folder name — rather than guessing from the
 * platform — resolves dev and packaged correctly on both Windows and Linux at
 * once. A name that is not one of ours yields no plan, so this is inert for any
 * build whose identity is neither Fermata nor Oscine.
 */
const LEGACY_FOLDER_FOR: Readonly<Record<string, string>> = {
  oscine: 'fermata',
  Oscine: 'Fermata'
}

export interface UserDataMigration {
  readonly from: string
  readonly to: string
}

/** What is on disk, injected so a plan can be tested without one. */
export interface UserDataMigrationProbe {
  /** The names in a directory, or `null` when there is no such directory. */
  list(path: string): readonly string[] | null
}

const ARTIFACT_NAMES: ReadonlySet<string> = new Set(
  USER_DATA_ARTIFACTS.map((artifact) => artifact.name)
)

/**
 * What to move, or `null` when there is nothing to do.
 *
 * `null` for an unknown identity, for a fresh install with no old directory, and
 * — the important one — for a new directory that Oscine has already used. The
 * library is the first thing a launch creates, so any of our own files being
 * there means the app has run under the new name, and moving the old directory
 * over it would bury the current library under a stale copy. That is what makes
 * asking on every launch safe. Files that are only Electron's say nothing.
 */
export function planUserDataMigration(
  currentUserData: string,
  probe: UserDataMigrationProbe
): UserDataMigration | null {
  const trimmed = currentUserData.replace(/[\\/]+$/, '')
  const currentName = basename(trimmed)
  const legacyName = LEGACY_FOLDER_FOR[currentName]
  if (legacyName === undefined) return null

  const to = trimmed
  // Swap the final segment in place rather than rejoining with `path.join`, whose
  // separator is the *host* platform's: reconstructing a Linux userData path on a
  // Windows runner would splice in a backslash and never match the real directory.
  // Slicing off the basename keeps whatever separator the input already used.
  const from = trimmed.slice(0, trimmed.length - currentName.length) + legacyName
  if (from === to) return null
  if (probe.list(from) === null) return null
  if (probe.list(to)?.some((name) => ARTIFACT_NAMES.has(name))) return null
  return { from, to }
}

export type UserDataMigrationOutcome =
  | (UserDataMigration & {
      readonly status: 'moved'
      /** Where the files Electron had already put in the new directory went, if any. */
      readonly setAside: string | null
    })
  /** It could not be moved now. Nothing has changed, and this launch must use `from`. */
  | (UserDataMigration & { readonly status: 'deferred'; readonly error: unknown })

const nodeProbe: UserDataMigrationProbe = {
  list(path) {
    try {
      return readdirSync(path)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }
}

/**
 * Carries a plan out: the old directory becomes the new one, whole, or nothing
 * changes at all.
 *
 * Nothing is ever deleted except a directory that is already empty. Files in the
 * way are renamed aside with the directory that holds them, and put back if the
 * move then fails.
 */
export function moveUserData({ from, to }: UserDataMigration): UserDataMigrationOutcome {
  try {
    if (!existsSync(from)) throw new Error('The old directory is no longer present.')
    if (inUse(from)) throw new Error('The old directory is in use by a running Fermata.')
    const setAside = clearTheWay(to)
    try {
      renameSync(from, to)
    } catch (error) {
      if (setAside !== null) {
        try {
          renameSync(setAside, to)
        } catch {
          // Another instance may already have populated `to`; leave `setAside` intact.
        }
      }
      throw error
    }
    return { status: 'moved', from, to, setAside }
  } catch (error) {
    return { status: 'deferred', from, to, error }
  }
}

/** Frees the name `path`, and says where what was there has gone. */
function clearTheWay(path: string): string | null {
  if (!existsSync(path)) return null
  // Re-check right before moving anything aside: a concurrent Oscine launch may
  // have already migrated or created our files here.
  if (readdirSync(path).some((name) => ARTIFACT_NAMES.has(name))) {
    throw new Error('The new directory already holds Oscine data.')
  }
  try {
    // Refuses a directory with anything in it, which is the check as well as
    // the act.
    rmdirSync(path)
    return null
  } catch {
    let n = 1
    while (existsSync(`${path}.unused-${n}`)) n += 1
    const aside = `${path}.unused-${n}`
    renameSync(path, aside)
    return aside
  }
}

/**
 * Whether a live process on this host holds the directory's single-instance lock.
 *
 * Only Linux needs asking: Chromium's lock there is a symlink to `<host>-<pid>`,
 * and a directory can be renamed from under the process using it. Windows refuses
 * that rename by itself.
 */
function inUse(directory: string): boolean {
  let holder: string
  try {
    holder = readlinkSync(join(directory, 'SingletonLock'))
  } catch {
    return false
  }
  const dash = holder.lastIndexOf('-')
  if (dash <= 0) return false
  const lockHost = holder.slice(0, dash)
  if (lockHost !== hostname()) return false
  const pid = Number(holder.slice(dash + 1))
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    // ESRCH (gone) or EPERM (owned by another user/root daemon after PID reuse).
    return false
  }
}

/**
 * Performs the relocation if one is due, and reports what it did.
 *
 * **Must be called before `app.requestSingleInstanceLock()`**, which writes the
 * lock into the userData directory and holds it open from then on: after that
 * the directory can no longer be replaced as a whole. Two launches cannot both
 * move it — the rename is atomic, and the one that loses finds nothing left to
 * plan.
 *
 * When the move cannot be made the app is pointed at the old directory for this
 * launch. Carrying on in the new one would open on an empty library, and creating
 * that library is what would stop every later launch from trying again.
 */
export function migrateUserDataDirectory(): UserDataMigrationOutcome | null {
  let plan: UserDataMigration | null
  try {
    plan = planUserDataMigration(app.getPath('userData'), nodeProbe)
  } catch (error) {
    // A directory that cannot be read cannot be judged, so neither is touched.
    console.warn('[oscine] could not look for a library to migrate:', error)
    return null
  }
  if (plan === null) return null
  const outcome = moveUserData(plan)
  // Lost the race above: the directory was moved between the plan and the move.
  if (outcome.status === 'deferred' && !existsSync(plan.from)) return null
  if (outcome.status === 'deferred') {
    app.setPath('userData', plan.from)
    app.setPath('sessionData', plan.from)
  }
  return outcome
}
