import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../../src/main/db'
import { ArtworkCacheService } from '../../../src/main/library/artwork'
import { createArtworkOriginalsStore } from '../../../src/main/library/artworkOriginals'
import type { ArtworkImageProcessor } from '../../../src/main/library/artworkProcessor'
import type {
  EmbeddedArtwork,
  EmbeddedArtworkReader,
  TrackTags
} from '../../../src/main/library/metadata'
import { LibraryStore } from '../../../src/main/library/store'
import { OscineError } from '../../../src/shared/errors'
import { MAX_ARTWORK_INGEST_BYTES } from '../../../src/shared/artwork'

let dir: string
let cacheDir: string
let db: ReturnType<typeof openDatabase>['db']
let store: LibraryStore
let rootId: number

class FakeProcessor implements ArtworkImageProcessor {
  active = 0
  maxActive = 0
  calls = 0

  async generate(cache: string, hash: string, bytes: Uint8Array): Promise<boolean> {
    this.active++
    this.maxActive = Math.max(this.maxActive, this.active)
    this.calls++
    try {
      await yieldToEventLoop()
      if (Buffer.from(bytes).toString() === 'malformed') {
        throw new Error('unsupported image')
      }
      await mkdir(cache, { recursive: true })
      let generated = false
      for (const variant of ['small', 'large']) {
        const path = join(cache, `${hash}-${variant}.webp`)
        const expected = `${variant}:${hash}`
        try {
          if ((await readFile(path, 'utf8')) !== expected) {
            await writeFile(path, expected)
            generated = true
          }
        } catch {
          await writeFile(path, expected)
          generated = true
        }
      }
      return generated
    } finally {
      this.active--
    }
  }

  async validate(cache: string, hash: string): Promise<boolean> {
    try {
      for (const variant of ['small', 'large']) {
        const value = await readFile(join(cache, `${hash}-${variant}.webp`), 'utf8')
        if (value !== `${variant}:${hash}`) return false
      }
      return true
    } catch {
      return false
    }
  }

  async close(): Promise<void> {}
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oscine-artwork-'))
  cacheDir = join(dir, 'cache')
  db = openDatabase(join(dir, 'library.db')).db
  store = new LibraryStore(db)
  rootId = store.insertRoot(join(dir, 'music'), 'music', Date.now()).id
})

afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

function tags(album: string, artist: string): TrackTags {
  return {
    title: null,
    artist,
    album,
    albumArtist: artist,
    trackNo: null,
    discNo: null,
    year: null,
    durationMs: 60_000,
    codec: 'flac',
    sampleRate: 44_100,
    channels: 2,
    bitDepth: 16,
    genre: null,
    replayGain: null,
    lyrics: null
  }
}

function addTrack(relPath: string, album: string, artist: string): string {
  const absPath = join(dir, 'music', ...relPath.split('/'))
  mkdirSync(dirname(absPath), { recursive: true })
  writeFileSync(absPath, 'audio')
  store.writeTracks(rootId, [
    {
      file: { absPath, relPath, mtime: 1, size: 5 },
      tags: tags(album, artist)
    }
  ])
  return absPath
}

function picture(value: string, index = 0): EmbeddedArtwork {
  return {
    index,
    format: 'image/png',
    type: 'Cover (front)',
    bytes: Buffer.from(value)
  }
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function albumHash(title: string): string | null {
  return (
    db.prepare('SELECT artwork_hash AS artworkHash FROM albums WHERE title = ?').get(title) as {
      artworkHash: string | null
    }
  ).artworkHash
}

function reader(entries: Map<string, EmbeddedArtwork[]>): EmbeddedArtworkReader {
  return async (path) => entries.get(path) ?? []
}

describe('ArtworkCacheService', () => {
  it('deduplicates identical bytes and returns only opaque bounded-variant URLs', async () => {
    const first = addTrack('A/01.flac', 'First', 'Artist A')
    const second = addTrack('B/01.flac', 'Second', 'Artist B')
    const processor = new FakeProcessor()
    const service = new ArtworkCacheService({
      store,
      cacheDir,
      processor,
      readArtwork: reader(
        new Map([
          [first, [picture('same-cover')]],
          [second, [picture('same-cover')]]
        ])
      )
    })

    const metrics = await service.reconcile(undefined, true)
    const expectedHash = hash('same-cover')

    expect(albumHash('First')).toBe(expectedHash)
    expect(albumHash('Second')).toBe(expectedHash)
    expect(processor.calls).toBe(1)
    expect(processor.maxActive).toBeLessThanOrEqual(2)
    expect(metrics.cacheFiles).toBe(2)
    expect(metrics.concurrency).toBe(2)

    const albums = store.listAlbums({ offset: 0, limit: 10 }).albums
    expect(albums[0].artwork.small).toMatch(new RegExp(`^oscine://artwork/${expectedHash}/small$`))
    expect(albums[0].artwork.large).toMatch(new RegExp(`^oscine://artwork/${expectedHash}/large$`))
    expect(JSON.stringify(albums)).not.toContain(dir)
  })

  it('walks deterministic candidates past missing and malformed pictures', async () => {
    const first = addTrack('Album/01.flac', 'Album', 'Artist')
    const second = addTrack('Album/02.flac', 'Album', 'Artist')
    const service = new ArtworkCacheService({
      store,
      cacheDir,
      processor: new FakeProcessor(),
      readArtwork: reader(
        new Map([
          [first, [picture('malformed')]],
          [second, [picture('valid-cover')]]
        ])
      )
    })

    await expect(service.reconcile(undefined, true)).resolves.toBeDefined()
    expect(albumHash('Album')).toBe(hash('valid-cover'))
  })

  it('updates changed art, prunes unreferenced variants, and self-heals corruption', async () => {
    const track = addTrack('Album/01.flac', 'Album', 'Artist')
    const pictures = new Map([[track, [picture('old-cover')]]])
    const processor = new FakeProcessor()
    const service = new ArtworkCacheService({
      store,
      cacheDir,
      processor,
      readArtwork: reader(pictures)
    })

    await service.reconcile(undefined, true)
    const oldHash = hash('old-cover')
    pictures.set(track, [picture('new-cover')])
    await service.reconcile(undefined, true)
    const newHash = hash('new-cover')

    expect(albumHash('Album')).toBe(newHash)
    await expect(readFile(join(cacheDir, `${oldHash}-small.webp`))).rejects.toThrow()

    await writeFile(join(cacheDir, `${newHash}-large.webp`), 'corrupt')
    await service.reconcile()
    expect(await processor.validate(cacheDir, newHash)).toBe(true)
  })

  it('uses the placeholder URL when no valid embedded image exists', async () => {
    addTrack('Album/01.flac', 'Album', 'Artist')
    const service = new ArtworkCacheService({
      store,
      cacheDir,
      processor: new FakeProcessor(),
      readArtwork: async () => []
    })

    await service.reconcile(undefined, true)

    expect(albumHash('Album')).toBeNull()
    expect(store.listAlbums({ offset: 0, limit: 10 }).albums[0].artwork).toEqual({
      small: 'oscine://artwork/missing/small',
      large: 'oscine://artwork/missing/large'
    })
  })

  it('falls back to deterministically ranked case-insensitive folder artwork', async () => {
    const track = addTrack('Album/01.flac', 'Album', 'Artist')
    writeFileSync(join(dirname(track), 'Folder.PNG'), 'folder-cover')
    writeFileSync(join(dirname(track), 'cover.jpg'), 'preferred-cover')
    const service = new ArtworkCacheService({
      store,
      cacheDir,
      processor: new FakeProcessor(),
      readArtwork: async () => []
    })

    await service.reconcile(undefined, true)

    expect(albumHash('Album')).toBe(hash('preferred-cover'))
  })

  it('finds an album-level sidecar above sibling disc directories', async () => {
    addTrack('Album/CD1/01.flac', 'Album', 'Artist')
    addTrack('Album/CD2/02.flac', 'Album', 'Artist')
    writeFileSync(join(dir, 'music', 'Album', 'folder.jpg'), 'disc-set-cover')
    const service = new ArtworkCacheService({
      store,
      cacheDir,
      processor: new FakeProcessor(),
      readArtwork: async () => []
    })

    await service.reconcile(undefined, true)

    expect(albumHash('Album')).toBe(hash('disc-set-cover'))
  })

  it('prefers embedded artwork anywhere in the album over a sidecar', async () => {
    const first = addTrack('Album/01.flac', 'Album', 'Artist')
    const second = addTrack('Album/02.flac', 'Album', 'Artist')
    writeFileSync(join(dirname(first), 'cover.jpg'), 'sidecar')
    const service = new ArtworkCacheService({
      store,
      cacheDir,
      processor: new FakeProcessor(),
      readArtwork: reader(new Map([[second, [picture('embedded')]]]))
    })

    await service.reconcile(undefined, true)

    expect(albumHash('Album')).toBe(hash('embedded'))
  })
})

/**
 * W7-13's eviction acceptance, which is a property of *this* file rather than
 * of the image service: the artist photograph shares this directory, and the
 * only thing standing between it and the prune is `externalReferences`.
 *
 * The second half — "does not preferentially evict album art" — is not a
 * weighting to test but the absence of one. Prune keeps what is referenced and
 * drops what is not; there is no budget for the two to compete over, so the
 * assertion is that each survives exactly its own reference and neither
 * survives the other's.
 */
describe('artwork shared with the metadata cache', () => {
  it('keeps a hash referenced from outside library.db', async () => {
    const track = addTrack('Album/01.flac', 'Album', 'Artist')
    const processor = new FakeProcessor()
    const artistHash = hash('artist-photo')
    // The image service's row, standing in as the one thing that knows about it.
    const external = new Set([artistHash])

    const service = new ArtworkCacheService({
      store,
      cacheDir,
      processor,
      readArtwork: reader(new Map([[track, [picture('album-cover')]]])),
      externalReferences: () => external
    })

    await service.reconcile(undefined, true)
    await processor.generate(cacheDir, artistHash, Buffer.from('artist-photo'))

    // A reconcile after the photograph landed. Without the thunk this is the
    // moment it would be deleted.
    await service.reconcile(undefined, true)
    expect(await processor.validate(cacheDir, artistHash)).toBe(true)
    expect(await processor.validate(cacheDir, hash('album-cover'))).toBe(true)

    // The cache row expired, or the operator cleared it. The file goes; the
    // album art beside it does not notice.
    external.delete(artistHash)
    const metrics = await service.reconcile(undefined, true)

    expect(await processor.validate(cacheDir, artistHash)).toBe(false)
    expect(await processor.validate(cacheDir, hash('album-cover'))).toBe(true)
    expect(metrics.prunedFiles).toBe(2)
  })

  it('drops album art whose album has gone while keeping the photograph', async () => {
    const track = addTrack('Album/01.flac', 'Album', 'Artist')
    const processor = new FakeProcessor()
    const artistHash = hash('artist-photo')

    const service = new ArtworkCacheService({
      store,
      cacheDir,
      processor,
      readArtwork: reader(new Map([[track, [picture('album-cover')]]])),
      externalReferences: () => [artistHash]
    })

    await service.reconcile(undefined, true)
    await processor.generate(cacheDir, artistHash, Buffer.from('artist-photo'))

    store.removeRoot(rootId)
    await service.sweep()

    expect(await processor.validate(cacheDir, hash('album-cover'))).toBe(false)
    expect(await processor.validate(cacheDir, artistHash)).toBe(true)
  })
})

/**
 * Artwork override reconciliation — **W16-9**, extending W16-7's retire-on-match
 * to the cover layer. An override retires once the file's front cover has caught
 * up to it (a flush, or another tool writing the same image), and the released
 * hash then drops from the originals store — the round trip the card gates on.
 */
describe('artwork override reconciliation', () => {
  function trackIdOf(rel: string): number {
    return (db.prepare('SELECT id FROM tracks WHERE rel_path = ?').get(rel) as { id: number }).id
  }

  function nonFront(value: string): EmbeddedArtwork {
    return {
      index: 0,
      format: 'image/png',
      type: 'Media (e.g. label side of CD)',
      bytes: Buffer.from(value)
    }
  }

  it('retires a set override the file caught up to and GCs its original', async () => {
    const abs = addTrack('Album/01.flac', 'Album', 'Artist')
    const track = trackIdOf('Album/01.flac')
    const originals = createArtworkOriginalsStore({ dir: join(dir, 'originals') })
    const coverHash = await originals.put(Buffer.from('chosen-cover'))
    store.setArtworkOverride(track, coverHash, 'image/png', Date.now())

    // The file now carries the chosen cover as its front picture — a flush ran.
    const service = new ArtworkCacheService({
      store,
      cacheDir,
      originals,
      processor: new FakeProcessor(),
      readArtwork: reader(new Map([[abs, [picture('chosen-cover')]]]))
    })
    const metrics = await service.reconcile(undefined, true)

    expect(metrics.artworkOverridesRetired).toBe(1)
    expect(metrics.originalsPruned).toBe(1)
    expect(store.getArtworkOverride(track)).toBeNull()
    expect(store.listArtworkOverrideTargets()).toEqual([])
    expect(await originals.has(coverHash)).toBe(false)
  })

  it('keeps a set override whose file still shows a different front cover', async () => {
    const abs = addTrack('Album/01.flac', 'Album', 'Artist')
    const track = trackIdOf('Album/01.flac')
    const originals = createArtworkOriginalsStore({ dir: join(dir, 'originals') })
    const coverHash = await originals.put(Buffer.from('chosen-cover'))
    store.setArtworkOverride(track, coverHash, 'image/png', Date.now())

    const service = new ArtworkCacheService({
      store,
      cacheDir,
      originals,
      processor: new FakeProcessor(),
      readArtwork: reader(new Map([[abs, [picture('the-old-cover')]]]))
    })
    const metrics = await service.reconcile(undefined, true)

    expect(metrics.artworkOverridesRetired).toBe(0)
    expect(store.getArtworkOverride(track)).toEqual({ imageHash: coverHash, mime: 'image/png' })
    expect(await originals.has(coverHash)).toBe(true)
  })

  it('keeps a pending cover’s thumbnail through a prune, and restores a lost one', async () => {
    const abs = addTrack('Album/01.flac', 'Album', 'Artist')
    const track = trackIdOf('Album/01.flac')
    const originals = createArtworkOriginalsStore({ dir: join(dir, 'originals') })
    const coverHash = await originals.put(Buffer.from('chosen-cover'))
    store.setArtworkOverride(track, coverHash, 'image/png', Date.now())
    const processor = new FakeProcessor()
    await processor.generate(cacheDir, coverHash, Buffer.from('chosen-cover'))

    const service = new ArtworkCacheService({
      store,
      cacheDir,
      originals,
      processor,
      readArtwork: reader(new Map([[abs, [picture('the-old-cover')]]]))
    })
    await service.sweep()
    expect(await processor.validate(cacheDir, coverHash)).toBe(true)

    rmSync(cacheDir, { recursive: true, force: true })
    await service.reconcile(undefined, true)
    expect(await processor.validate(cacheDir, coverHash)).toBe(true)
  })

  it('does not retire a cover chosen while the file was being read', async () => {
    addTrack('Album/01.flac', 'Album', 'Artist')
    const track = trackIdOf('Album/01.flac')
    store.setArtworkOverride(track, hash('first-choice'), 'image/png', Date.now())

    const service = new ArtworkCacheService({
      store,
      cacheDir,
      originals: createArtworkOriginalsStore({ dir: join(dir, 'originals') }),
      processor: new FakeProcessor(),
      readArtwork: async () => {
        store.setArtworkOverride(track, hash('second-choice'), 'image/png', Date.now())
        return [picture('first-choice')]
      }
    })
    await service.reconcile([])
    expect(store.getArtworkOverride(track)?.imageHash).toBe(hash('second-choice'))
  })

  it('retires a clear once the file has no front cover, but keeps it while one remains', async () => {
    const cleared = addTrack('A/01.flac', 'A', 'Artist')
    const stillCovered = addTrack('B/01.flac', 'B', 'Artist')
    const clearedId = trackIdOf('A/01.flac')
    const coveredId = trackIdOf('B/01.flac')
    const originals = createArtworkOriginalsStore({ dir: join(dir, 'originals') })
    store.clearArtworkOverride(clearedId, Date.now())
    store.clearArtworkOverride(coveredId, Date.now())

    const service = new ArtworkCacheService({
      store,
      cacheDir,
      originals,
      processor: new FakeProcessor(),
      // The cleared file has only a non-front image left; the other still has its front cover.
      readArtwork: reader(
        new Map([
          [cleared, [nonFront('back-cover')]],
          [stillCovered, [picture('front-still-here')]]
        ])
      )
    })
    const metrics = await service.reconcile(undefined, true)

    expect(metrics.artworkOverridesRetired).toBe(1)
    expect(store.getArtworkOverride(clearedId)).toBeNull()
    expect(store.getArtworkOverride(coveredId)).toEqual({ imageHash: null, mime: null })
  })

  it('leaves overrides untouched when no originals store is wired', async () => {
    const abs = addTrack('Album/01.flac', 'Album', 'Artist')
    const track = trackIdOf('Album/01.flac')
    store.setArtworkOverride(track, hash('chosen-cover'), 'image/png', Date.now())

    const service = new ArtworkCacheService({
      store,
      cacheDir,
      processor: new FakeProcessor(),
      readArtwork: reader(new Map([[abs, [picture('chosen-cover')]]]))
    })
    const metrics = await service.reconcile(undefined, true)

    expect(metrics.artworkOverridesRetired).toBe(0)
    expect(store.getArtworkOverride(track)).not.toBeNull()
  })
})

/**
 * Artwork ingest — **W16-10**. The one door operator-supplied covers take into
 * the correction layer: validate with sharp (the thumbnail generator here),
 * store the full-res original, and fan a `set` row out per track (Decision C).
 * A refused file stores nothing.
 */
describe('artwork ingest', () => {
  /** A minimal PNG-signature payload; the fake processor decodes anything but `malformed`. */
  function png(payload: string): Uint8Array {
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from(payload)
    ])
  }

  /** A processor that refuses every image — stands in for undecodable bytes. */
  class RejectingProcessor implements ArtworkImageProcessor {
    async generate(): Promise<boolean> {
      throw new Error('unsupported image')
    }
    async validate(): Promise<boolean> {
      return false
    }
    async close(): Promise<void> {}
  }

  function trackIdOf(rel: string): number {
    return (db.prepare('SELECT id FROM tracks WHERE rel_path = ?').get(rel) as { id: number }).id
  }

  function service(
    overrides?: Partial<{ processor: ArtworkImageProcessor; originalsDir: string }>
  ) {
    return new ArtworkCacheService({
      store,
      cacheDir,
      processor: overrides?.processor ?? new FakeProcessor(),
      originals: createArtworkOriginalsStore({
        dir: overrides?.originalsDir ?? join(dir, 'originals')
      })
    })
  }

  it('fans a set cover across every track, stores the original and returns a bytes-free ref', async () => {
    addTrack('Album/01.flac', 'Album', 'Artist')
    addTrack('Album/02.flac', 'Album', 'Artist')
    const ids = [trackIdOf('Album/01.flac'), trackIdOf('Album/02.flac')]
    const bytes = png('chosen-cover')
    const originalsDir = join(dir, 'originals')
    const svc = service({ originalsDir })
    const originals = createArtworkOriginalsStore({ dir: originalsDir })

    const ref = await svc.setCover(ids, bytes)
    const expected = createHash('sha256').update(bytes).digest('hex')

    expect(ref).toEqual({ present: true, hash: expected, mime: 'image/png' })
    for (const id of ids) {
      expect(store.getArtworkOverride(id)).toEqual({ imageHash: expected, mime: 'image/png' })
    }
    expect(await originals.has(expected)).toBe(true)
    // The display thumbnail exists too, so the cover shows before any flush.
    expect(await readFile(join(cacheDir, `${expected}-small.webp`), 'utf8')).toBe(
      `small:${expected}`
    )
    // Decision C is a per-track fan-out; storage is not album-level.
    expect(
      store
        .listArtworkOverrideTargets()
        .map((t) => t.trackId)
        .sort()
    ).toEqual([...ids].sort())
  })

  it('refuses a non-image file with a typed error and stores nothing', async () => {
    addTrack('Album/01.flac', 'Album', 'Artist')
    const id = trackIdOf('Album/01.flac')

    await expect(service().setCover([id], Buffer.from('this is not an image'))).rejects.toThrow(
      OscineError
    )
    expect(store.getArtworkOverride(id)).toBeNull()
    expect(store.listReferencedOverrideImageHashes().size).toBe(0)
  })

  it('refuses an oversize file before decoding it', async () => {
    addTrack('Album/01.flac', 'Album', 'Artist')
    const id = trackIdOf('Album/01.flac')
    const tooBig = Buffer.alloc(MAX_ARTWORK_INGEST_BYTES + 1)

    await expect(service().setCover([id], tooBig)).rejects.toThrow(/too large/)
    expect(store.getArtworkOverride(id)).toBeNull()
  })

  it('refuses undecodable bytes sharp cannot read and stores nothing', async () => {
    addTrack('Album/01.flac', 'Album', 'Artist')
    const id = trackIdOf('Album/01.flac')
    const originalsDir = join(dir, 'originals')

    await expect(
      service({ processor: new RejectingProcessor(), originalsDir }).setCover([id], png('corrupt'))
    ).rejects.toThrow(OscineError)
    expect(store.getArtworkOverride(id)).toBeNull()
    expect(store.listReferencedOverrideImageHashes().size).toBe(0)
  })

  it('sets the tri-state clear and GCs the original it orphans', async () => {
    addTrack('Album/01.flac', 'Album', 'Artist')
    const id = trackIdOf('Album/01.flac')
    const originalsDir = join(dir, 'originals')
    const svc = service({ originalsDir })
    const originals = createArtworkOriginalsStore({ dir: originalsDir })

    const { hash: setHash } = await svc.setCover([id], png('chosen-cover'))
    await svc.clearCover([id])

    expect(store.getArtworkOverride(id)).toEqual({ imageHash: null, mime: null })
    expect(await originals.has(setHash!)).toBe(false)
  })

  it('reverts to the absent state and GCs the original', async () => {
    addTrack('Album/01.flac', 'Album', 'Artist')
    const id = trackIdOf('Album/01.flac')
    const originalsDir = join(dir, 'originals')
    const svc = service({ originalsDir })
    const originals = createArtworkOriginalsStore({ dir: originalsDir })

    const { hash: setHash } = await svc.setCover([id], png('chosen-cover'))
    await svc.revertCover([id])

    expect(store.getArtworkOverride(id)).toBeNull()
    expect(store.listArtworkOverrideTargets()).toEqual([])
    expect(await originals.has(setHash!)).toBe(false)
  })
})
