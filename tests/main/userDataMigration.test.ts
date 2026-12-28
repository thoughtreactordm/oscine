/**
 * The one-time userData relocation across the Fermata → Oscine rename.
 *
 * `app.getPath('userData')` is derived from the app name, so the rename moves
 * the directory the entire library lives under. The planner is the whole of the
 * decision, so every case that must NOT move (already in use, fresh install,
 * still on the old name) is a `null` here rather than a comment. The mover runs
 * against real directories, because what can go wrong in it is the filesystem.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  moveUserData,
  planUserDataMigration,
  type UserDataMigrationProbe
} from '../../src/main/userDataMigration'

/** A fake filesystem: the directories that exist, and what is in them. */
function probeOf(directories: Record<string, string[]>): UserDataMigrationProbe {
  return { list: (path) => directories[path] ?? null }
}

/** What a first launch finds in the new directory once Electron has taken its lock. */
const ELECTRON_FILES = ['Crashpad', 'SingletonCookie', 'SingletonLock', 'SingletonSocket']

describe('planning the userData relocation', () => {
  it('moves the lowercase dev directory, which is named after the package', () => {
    expect(
      planUserDataMigration(
        '/home/u/.config/oscine',
        probeOf({ '/home/u/.config/fermata': ['library.db'] })
      )
    ).toEqual({ from: '/home/u/.config/fermata', to: '/home/u/.config/oscine' })
  })

  it('moves the capitalised packaged directory, which is named after productName', () => {
    expect(
      planUserDataMigration(
        '/data/Roaming/Oscine',
        probeOf({ '/data/Roaming/Fermata': ['library.db'] })
      )
    ).toEqual({ from: '/data/Roaming/Fermata', to: '/data/Roaming/Oscine' })
  })

  it('is not put off by a new directory that only Electron has touched', () => {
    // The state of every first launch: the directory exists before our first
    // line runs. Taking that for "already migrated" left the library behind.
    const from = { '/c/fermata': ['library.db'] }
    const plan = { from: '/c/fermata', to: '/c/oscine' }
    expect(planUserDataMigration('/c/oscine', probeOf({ ...from, '/c/oscine': [] }))).toEqual(plan)
    expect(
      planUserDataMigration('/c/oscine', probeOf({ ...from, '/c/oscine': ELECTRON_FILES }))
    ).toEqual(plan)
  })

  it('refuses to move onto a new directory that holds anything of ours', () => {
    // The app has run under the new name; the old directory is a stale copy to
    // leave alone, not one to bury the current library under.
    for (const ours of ['library.db', 'scrobble-credentials.json', 'themes']) {
      expect(
        planUserDataMigration(
          '/c/oscine',
          probeOf({ '/c/fermata': ['library.db'], '/c/oscine': [...ELECTRON_FILES, ours] })
        )
      ).toBeNull()
    }
  })

  it('does nothing when there is no old directory to move', () => {
    expect(planUserDataMigration('/c/oscine', probeOf({ '/c/oscine': [] }))).toBeNull()
  })

  it('does nothing while still running under the old name', () => {
    expect(
      planUserDataMigration('/c/fermata', probeOf({ '/c/fermata': ['library.db'] }))
    ).toBeNull()
  })

  it('ignores an identity that is neither Fermata nor Oscine', () => {
    expect(planUserDataMigration('/c/something', probeOf({ '/c/something': [] }))).toBeNull()
  })
})

describe('moving the userData directory', () => {
  let parent: string
  let from: string
  let to: string

  beforeEach(() => {
    parent = mkdtempSync(join(tmpdir(), 'oscine-userdata-'))
    from = join(parent, 'fermata')
    to = join(parent, 'oscine')
    mkdirSync(join(from, 'themes'), { recursive: true })
    writeFileSync(join(from, 'library.db'), 'the library')
    writeFileSync(join(from, 'library.db-wal'), 'its last writes')
    writeFileSync(join(from, 'themes', 'mine.osctheme'), 'a theme')
  })

  afterEach(() => {
    rmSync(parent, { recursive: true, force: true })
  })

  const libraryAt = (directory: string): string =>
    readFileSync(join(directory, 'library.db'), 'utf8')

  it('moves the whole directory onto an absent or an empty one', () => {
    expect(moveUserData({ from, to })).toMatchObject({ status: 'moved', setAside: null })
    expect(readdirSync(to).sort()).toEqual(['library.db', 'library.db-wal', 'themes'])
    expect(readdirSync(parent)).toEqual(['oscine'])

    // And back, onto an empty directory this time.
    mkdirSync(from)
    expect(moveUserData({ from: to, to: from })).toMatchObject({ status: 'moved', setAside: null })
    expect(libraryAt(from)).toBe('the library')
    expect(readdirSync(parent)).toEqual(['fermata'])
  })

  it('sets aside what Electron had left in the new one', () => {
    mkdirSync(join(to, 'Crashpad'), { recursive: true })
    mkdirSync(join(parent, 'oscine.unused-1'))

    const outcome = moveUserData({ from, to })

    const aside = join(parent, 'oscine.unused-2')
    expect(outcome).toMatchObject({ status: 'moved', setAside: aside })
    expect(libraryAt(to)).toBe('the library')
    expect(readdirSync(to)).not.toContain('Crashpad')
    expect(readdirSync(aside)).toEqual(['Crashpad'])
  })

  it('puts everything back when the move fails', () => {
    mkdirSync(join(to, 'Crashpad'), { recursive: true })
    const missing = join(parent, 'nowhere')

    expect(moveUserData({ from: missing, to })).toMatchObject({ status: 'deferred' })

    expect(readdirSync(to)).toEqual(['Crashpad'])
    expect(readdirSync(parent).sort()).toEqual(['fermata', 'oscine'])
  })

  it.skipIf(process.platform === 'win32')('leaves a directory that is in use where it is', () => {
    const lock = join(from, 'SingletonLock')
    symlinkSync(`${hostname()}-${process.pid}`, lock)
    expect(moveUserData({ from, to })).toMatchObject({ status: 'deferred' })
    expect(libraryAt(from)).toBe('the library')
    expect(existsSync(to)).toBe(false)

    // A lock left behind by a crash is not a process.
    rmSync(lock)
    symlinkSync(`${hostname()}-4194999`, lock)
    expect(moveUserData({ from, to })).toMatchObject({ status: 'moved' })
  })
})
