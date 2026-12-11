/**
 * Install a downloaded AppImage in place, then relaunch it once this instance
 * has fully exited.
 *
 * This replaces `electron-updater`'s own `AppImageUpdater.doInstall`, which
 * broke real installs in two ways (found on a Shelly-managed AppImage on
 * CachyOS, but neither is specific to Shelly):
 *
 * 1. **It renames the file.** When the running AppImage's name carries a
 *    version (`Oscine-1.2.0.AppImage`, which is exactly the name we publish),
 *    `doInstall` deletes it and moves the download in under the *new* versioned
 *    name. Every desktop entry, launcher, AppImage manager record and
 *    `TryExec=` pointing at the old path now names a file that no longer
 *    exists, so the app cannot be opened again until it is reinstalled by hand.
 *    Here the path the operator (or their AppImage manager) chose is kept: the
 *    new build is written over it.
 *
 * 2. **It relaunches too early.** `doInstall` spawns the new AppImage straight
 *    away, but Oscine's quit is asynchronous (the listen flush, worker shutdown
 *    and SQLite close in `before-quit`). The new instance starts while the old
 *    one still holds the single-instance lock and exits immediately, so the
 *    "restart" never comes back. Here a detached waiter outlives this process,
 *    waits for its PID to go away, then starts the AppImage. The waiter is
 *    `/bin/sh`, deliberately *not* Electron's `app.relaunch()`: that helper is
 *    this binary, which lives inside the AppImage's FUSE mount and disappears
 *    with it when we exit.
 *
 * The replacement is a same-directory temp copy then `rename(2)` over the
 * original, so the swap is atomic: at no point does the launcher path name a
 * missing or half-written file, and the running process keeps its own (now
 * unlinked) inode until it exits. If anything fails before the rename the old
 * AppImage is untouched.
 *
 * Linux/AppImage only by construction — the service routes nothing else here.
 */

import { spawn } from 'node:child_process'
import { chmodSync, copyFileSync, renameSync, rmSync } from 'node:fs'
// An AppImage only exists on Linux, so `$APPIMAGE` is always a POSIX path.
// Pinning posix keeps the module's behaviour identical on every host, which is
// what lets its tests run on the Windows CI leg.
import { posix as path } from 'node:path'

export interface AppImageInstallFs {
  copyFile(from: string, to: string): void
  chmod(target: string, mode: number): void
  rename(from: string, to: string): void
  remove(target: string): void
}

export interface AppImageInstallRequest {
  /** The freshly downloaded AppImage (electron-updater's cache). */
  readonly downloadedFile: string
  /** `process.env.APPIMAGE`: the file the operator actually launches. */
  readonly appImagePath: string
  readonly pid: number
}

const nodeFs: AppImageInstallFs = {
  copyFile: (from, to) => copyFileSync(from, to),
  chmod: (target, mode) => chmodSync(target, mode),
  rename: (from, to) => renameSync(from, to),
  remove: (target) => rmSync(target, { force: true })
}

/**
 * Atomically replace `appImagePath` with `downloadedFile`, keeping the path.
 * Returns the path that was written, which is always `appImagePath`.
 */
export function replaceAppImageInPlace(
  request: AppImageInstallRequest,
  fs: AppImageInstallFs = nodeFs
): string {
  const { downloadedFile, appImagePath, pid } = request
  if (!path.isAbsolute(appImagePath) || appImagePath.includes('\0')) {
    throw new Error(`APPIMAGE is not a valid absolute path: "${appImagePath}"`)
  }
  if (!path.isAbsolute(downloadedFile)) {
    throw new Error(`Downloaded update path is not absolute: "${downloadedFile}"`)
  }
  // Same directory as the target, so the final rename never crosses a
  // filesystem (the download sits in ~/.cache, the AppImage anywhere).
  const staging = path.join(
    path.dirname(appImagePath),
    `.${path.basename(appImagePath)}.update-${pid}`
  )
  try {
    fs.copyFile(downloadedFile, staging)
    fs.chmod(staging, 0o755)
    fs.rename(staging, appImagePath)
  } catch (error) {
    try {
      fs.remove(staging)
    } catch {
      // Best effort: the staging file is hidden and named for this PID.
    }
    throw error
  }
  try {
    fs.remove(downloadedFile)
  } catch {
    // The cache copy is electron-updater's to prune; a leftover is harmless.
  }
  return appImagePath
}

/**
 * Only flags survive the relaunch (`--no-sandbox`, `--ozone-platform=…`). A
 * positional argument is a file the operator opened last time, and reopening
 * it on an update restart would be a surprise.
 */
export function relaunchArgs(argv: readonly string[]): string[] {
  return argv.slice(1).filter((arg) => arg.startsWith('--') && !arg.startsWith('--type='))
}

/** How long the waiter gives this process to exit before launching anyway. */
const WAIT_LIMIT_SECONDS = 60

/**
 * POSIX sh: poll `kill -0 <pid>` until the old instance is gone (bounded), then
 * `exec` the AppImage with the preserved flags. `$1` is the PID, `$2` the
 * AppImage, the rest its arguments.
 */
export const RELAUNCH_SCRIPT = [
  'pid="$1"; target="$2"; shift 2',
  'i=0',
  `while kill -0 "$pid" 2>/dev/null && [ "$i" -lt ${WAIT_LIMIT_SECONDS * 5} ]; do sleep 0.2; i=$((i + 1)); done`,
  'exec "$target" "$@"'
].join('\n')

export interface RelaunchSpawn {
  (command: string, args: string[], env: NodeJS.ProcessEnv): void
}

const nodeSpawn: RelaunchSpawn = (command, args, env) => {
  const child = spawn(command, args, { detached: true, stdio: 'ignore', env })
  child.unref()
}

/** Start the detached waiter that relaunches `appImagePath` after `pid` exits. */
export function scheduleAppImageRelaunch(
  input: {
    readonly appImagePath: string
    readonly pid: number
    readonly argv: readonly string[]
    readonly env: NodeJS.ProcessEnv
  },
  run: RelaunchSpawn = nodeSpawn
): void {
  // The AppImage runtime sets these fresh for the child; carrying the old
  // mount's values over would point the new build at a directory that is
  // about to be unmounted.
  const env: NodeJS.ProcessEnv = { ...input.env }
  delete env.APPDIR
  delete env.APPIMAGE
  delete env.ARGV0
  delete env.OWD
  run(
    '/bin/sh',
    [
      '-c',
      RELAUNCH_SCRIPT,
      'oscine-relaunch',
      String(input.pid),
      input.appImagePath,
      ...relaunchArgs(input.argv)
    ],
    env
  )
}
