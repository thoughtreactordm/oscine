import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { walkAudioFiles } from '../../../../src/main/library/walk'
import {
  hiddenSibling,
  restoreOrphanedBackups
} from '../../../../src/main/library/writeback/siblings'

/**
 * Originals left under a backup name by a tag write that never finished. The walk
 * has to put them back before a scan can take the song for deleted.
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

  it('puts a missing song back where the walk then finds it', async () => {
    mkdirSync(join(dir, 'Album'))
    const song = join(dir, 'Album', '01. Mr. Song.flac')
    writeFileSync(hiddenSibling(song, 'bak'), 'ORIGINAL')

    const found: string[] = []
    for await (const file of walkAudioFiles(dir)) found.push(file.relPath)

    expect(found).toEqual(['Album/01. Mr. Song.flac'])
    expect(readFileSync(song, 'utf8')).toBe('ORIGINAL')
    expect(readdirSync(join(dir, 'Album'))).toEqual(['01. Mr. Song.flac'])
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
})
