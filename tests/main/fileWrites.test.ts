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
import { writeFileAtomic, writeFileAtomicSync } from '../../src/main/fileWrites'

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
