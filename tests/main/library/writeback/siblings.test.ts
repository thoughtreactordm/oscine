import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  hiddenSibling,
  restoreOrphanedBackups
} from '../../../../src/main/library/writeback/siblings'

/**
 * Hidden temp/backup siblings for tag write-back and recovery of orphaned backups.
 */
describe('restoreOrphanedBackups', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'oscine-orphans-'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    rmSync(dir, { recursive: true, force: true })
  })

  it('restores a missing song from its backup sibling', async () => {
    const album = join(dir, 'Album')
    mkdirSync(album)
    const song = join(album, '01. Mr. Song.flac')
    writeFileSync(hiddenSibling(song, 'bak'), 'ORIGINAL')

    const restored = await restoreOrphanedBackups(album, readdirSync(album))

    expect(restored).toEqual(['01. Mr. Song.flac'])
    expect(readFileSync(song, 'utf8')).toBe('ORIGINAL')
    expect(readdirSync(album)).toEqual(['01. Mr. Song.flac'])
  })

  it('leaves a backup alone while its song is there, and other hidden files always', async () => {
    const song = join(dir, 'song.flac')
    writeFileSync(song, 'CURRENT')
    writeFileSync(hiddenSibling(song, 'bak'), 'ORIGINAL')
    writeFileSync(hiddenSibling(join(dir, 'other.flac'), 'tmp'), 'HALF WRITTEN')
    writeFileSync(join(dir, '.oscine-wb-bak-notes.txt'), 'mine')

    const names = readdirSync(dir)
    expect(await restoreOrphanedBackups(dir, names)).toEqual([])
    // Even when the listing was taken before the song came back.
    expect(
      await restoreOrphanedBackups(
        dir,
        names.filter((name) => name !== 'song.flac')
      )
    ).toEqual([])
    expect(readdirSync(dir)).toEqual(names)
    expect(readFileSync(song, 'utf8')).toBe('CURRENT')
  })

  it('keeps hidden sibling filenames within NAME_MAX (255 UTF-8 bytes)', () => {
    const longName = `${'a'.repeat(240)}.flac`
    const sibling = hiddenSibling(join(dir, longName), 'tmp')
    expect(Buffer.byteLength(basename(sibling), 'utf8')).toBeLessThanOrEqual(255)
    expect(basename(sibling).endsWith('.flac')).toBe(true)
  })
})
