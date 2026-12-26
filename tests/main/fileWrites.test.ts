import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  writeExport,
  writeFileAtomic,
  writeFileAtomicSync,
  writeNewFile
} from '../../src/main/fileWrites'

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>()
  return { ...original, open: vi.fn(original.open) }
})

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oscine-writes-'))
})

afterEach(() => {
  vi.mocked(fs.open).mockClear()
  rmSync(dir, { recursive: true, force: true })
})

/** The next file opened takes half of what it is given and then has no room. */
async function diskFillsUp(skip = 0): Promise<void> {
  const { open } = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
  const full = async (...args: Parameters<typeof open>): Promise<fs.FileHandle> => {
    const handle = await open(...args)
    handle.writeFile = async (data) => {
      await handle.write(String(data).slice(0, 3))
      throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' })
    }
    return handle
  }
  for (let n = 0; n < skip; n += 1) vi.mocked(fs.open).mockImplementationOnce(open)
  vi.mocked(fs.open).mockImplementationOnce(full)
}

describe('writeFileAtomic', () => {
  it('replaces a file and leaves nothing else behind', async () => {
    const path = join(dir, 'mix.m3u8')
    writeFileSync(path, 'old')
    await writeFileAtomic(path, 'new')
    expect(readFileSync(path, 'utf8')).toBe('new')
    expect(readdirSync(dir)).toEqual(['mix.m3u8'])
  })

  it('keeps the older file when the disk fills up part-way', async () => {
    const path = join(dir, 'mix.m3u8')
    writeFileSync(path, 'the older file')
    await diskFillsUp()
    await expect(writeFileAtomic(path, 'the newer file')).rejects.toThrow('no space')
    expect(readFileSync(path, 'utf8')).toBe('the older file')
    expect(readdirSync(dir)).toEqual(['mix.m3u8'])
  })

  it.skipIf(process.platform === 'win32')(
    'writes through a symlink and keeps the mode',
    async () => {
      const real = join(dir, 'real.toml')
      const link = join(dir, 'link.toml')
      writeFileSync(real, 'old')
      chmodSync(real, 0o600)
      symlinkSync(real, link)

      await writeFileAtomic(link, 'new')
      expect(readFileSync(real, 'utf8')).toBe('new')
      writeFileAtomicSync(link, 'newer')
      expect(readFileSync(real, 'utf8')).toBe('newer')

      expect(lstatSync(link).isSymbolicLink()).toBe(true)
      expect(statSync(real).mode & 0o777).toBe(0o600)
      expect(readdirSync(dir).sort()).toEqual(['link.toml', 'real.toml'])
    }
  )
})

describe('writeFileAtomicSync', () => {
  it('creates a file, and leaves nothing behind when it cannot replace one', () => {
    writeFileAtomicSync(join(dir, 'a.toml'), 'a')
    expect(readFileSync(join(dir, 'a.toml'), 'utf8')).toBe('a')

    mkdirSync(join(dir, 'taken', 'inside'), { recursive: true })
    expect(() => writeFileAtomicSync(join(dir, 'taken'), 'b')).toThrow()
    expect(readdirSync(dir).sort()).toEqual(['a.toml', 'taken'])
  })
})

describe('writeNewFile', () => {
  it('takes the next free name and never an existing one', async () => {
    const path = join(dir, 'Road trip.m3u8')
    writeFileSync(path, 'first')
    writeFileSync(join(dir, 'Road trip (2).m3u8'), 'second')
    await expect(writeNewFile(path, 'third')).resolves.toBe(join(dir, 'Road trip (3).m3u8'))
    expect(readFileSync(path, 'utf8')).toBe('first')
    expect(readFileSync(join(dir, 'Road trip (2).m3u8'), 'utf8')).toBe('second')
  })

  it('gives the name back when the write fails', async () => {
    // The first open claims the name; the second is the one that writes.
    await diskFillsUp(1)
    await expect(writeNewFile(join(dir, 'mix.m3u8'), 'contents')).rejects.toThrow('no space')
    expect(readdirSync(dir)).toEqual([])
  })
})

describe('writeExport', () => {
  it('replaces the name the dialog confirmed, and only that name', async () => {
    const path = join(dir, 'mix.json')
    writeFileSync(path, 'old')
    await expect(writeExport(path, path, 'new')).resolves.toBe(path)
    expect(readFileSync(path, 'utf8')).toBe('new')
    await expect(writeExport(join(dir, 'mix'), path, 'other')).resolves.toBe(
      join(dir, 'mix (2).json')
    )
    expect(readFileSync(path, 'utf8')).toBe('new')
  })
})
