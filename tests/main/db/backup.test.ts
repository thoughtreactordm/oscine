import Database from 'better-sqlite3'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MIGRATIONS, migrate, openDatabase } from '../../../src/main/db'
import { pruneBackups } from '../../../src/main/db/backup'

/**
 * The copy taken before a migration. What matters is that it is the library as
 * it was, that it never costs a launch, and that it is only cleared away once
 * there is a better one.
 */

const HEAD = MIGRATIONS.length
const OLD = HEAD - 2

let dir: string
let file: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oscine-backup-'))
  file = join(dir, 'library.db')
  vi.spyOn(console, 'info').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(dir, { recursive: true, force: true })
})

/** A library at an older schema, with something in it that must survive. */
function olderLibrary(): void {
  const db = new Database(file)
  db.pragma('journal_mode = WAL')
  migrate(db, MIGRATIONS.slice(0, OLD))
  db.prepare(
    "INSERT INTO playlists (name, position, created_at, updated_at) VALUES ('Precious', 0, 1, 1)"
  ).run()
  db.close()
}

const copyOf = (version: number): string => `${file}.v${version}.bak`
const backups = (): string[] => readdirSync(dir).filter((name) => name.includes('.bak'))

describe('the copy taken before a migration', () => {
  it('is the library as it was, at the schema it had', () => {
    olderLibrary()
    openDatabase(file).db.close()

    const copy = new Database(copyOf(OLD), { readonly: true })
    try {
      expect(copy.pragma('user_version', { simple: true })).toBe(OLD)
      expect(copy.prepare('SELECT name FROM playlists').all()).toEqual([{ name: 'Precious' }])
      expect(copy.pragma('integrity_check', { simple: true })).toBe('ok')
    } finally {
      copy.close()
    }
    // And it opens as a library, for whoever renames it back.
    const reopened = openDatabase(copyOf(OLD))
    expect(reopened.migration).toMatchObject({ from: OLD, to: HEAD })
    reopened.db.close()
  })

  it('is not taken for a new library, nor when there is nothing to migrate', () => {
    openDatabase(file).db.close()
    openDatabase(file).db.close()
    expect(backups()).toEqual([])
  })

  it('replaces the one from the migration before it', () => {
    olderLibrary()
    writeFileSync(copyOf(OLD - 1), 'older')
    writeFileSync(copyOf(OLD), 'left by an attempt that failed')
    writeFileSync(`${copyOf(OLD)}.tmp`, 'half a copy')
    writeFileSync(`${file}.mine.bak`, 'not ours')

    openDatabase(file).db.close()

    expect(backups().sort()).toEqual([`library.db.mine.bak`, `library.db.v${OLD}.bak`])
    const copy = new Database(copyOf(OLD), { readonly: true })
    expect(copy.pragma('user_version', { simple: true })).toBe(OLD)
    copy.close()
  })

  it('never keeps the library from opening', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    olderLibrary()
    writeFileSync(copyOf(OLD - 1), 'older')
    // A directory where the copy should go, which no rename can replace.
    mkdirSync(join(copyOf(OLD), 'in the way'), { recursive: true })

    const { db, migration } = openDatabase(file)

    expect(migration.to).toBe(HEAD)
    expect(db.prepare('SELECT name FROM playlists').all()).toEqual([{ name: 'Precious' }])
    db.close()
    expect(warn).toHaveBeenCalledOnce()
    // The older copy is the best there is, so it stays; the half-made one goes.
    expect(existsSync(copyOf(OLD - 1))).toBe(true)
    expect(existsSync(`${copyOf(OLD)}.tmp`)).toBe(false)
  })

  it('leaves newer copies alone when pruning', () => {
    writeFileSync(copyOf(3), '')
    writeFileSync(copyOf(20), '')
    pruneBackups(file, 10)
    expect(backups()).toEqual(['library.db.v20.bak'])
  })
})
