import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmdirSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ScanProgress } from '../../../src/shared/library'
import { openDatabase } from '../../../src/main/db'
import type { MetadataReader, TrackTags } from '../../../src/main/library/metadata'
import { reconcilePaths, scanRoot } from '../../../src/main/library/scanner'
import { LibraryStore } from '../../../src/main/library/store'

/**
 * The scan, verified against the database it wrote.
 *
 * Tags are injected rather than read from real files: the parser has its own
 * tests against a real WAV, and driving album identity and failure handling
 * from actual audio would mean a binary fixture per case. What is real here is
 * the filesystem walk and every row that comes out the far side.
 */

let workDir: string
let musicDir: string
let db: ReturnType<typeof openDatabase>['db']
let store: LibraryStore
let rootId: number

beforeEach(() => {
  workDir = mkdtempSync(join(tmpdir(), 'oscine-scan-'))
  musicDir = join(workDir, 'Music')
  mkdirSync(musicDir)

  db = openDatabase(join(workDir, 'library.db')).db
  store = new LibraryStore(db)
  rootId = store.insertRoot(musicDir, 'Music', Date.now()).id
})

afterEach(() => {
  db.close()
  rmSync(workDir, { recursive: true, force: true })
})

function touch(relPath: string): void {
  const abs = join(musicDir, ...relPath.split('/'))
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, 'x')
}

/** A fully-null tag set, so each test states only the fields it cares about. */
function tags(overrides: Partial<TrackTags> = {}): TrackTags {
  return {
    title: null,
    artist: null,
    album: null,
    albumArtist: null,
    trackNo: null,
    discNo: null,
    year: null,
    // Present by default: the scanner skips anything describing no audio.
    durationMs: 200_000,
    codec: 'flac',
    sampleRate: 44100,
    channels: 2,
    bitDepth: 16,
    genre: null,
    replayGain: null,
    lyrics: null,
    ...overrides
  }
}

/** Serves tags by rel_path; anything unlisted parses as a bare audio file. */
function readerFor(byRelPath: Record<string, TrackTags>): MetadataReader {
  return async (absPath) => {
    const rel = absPath
      .slice(musicDir.length + 1)
      .split(/[\\/]/)
      .join('/')
    return byRelPath[rel] ?? tags()
  }
}

function scan(reader: MetadataReader, onProgress?: (p: ScanProgress) => void, now?: () => number) {
  return scanRoot(store, { id: rootId, path: musicDir }, { readMetadata: reader, onProgress, now })
}

/**
 * A clock that jumps past the progress throttle on every reading.
 *
 * A scan of stub files finishes well inside the 120ms interval, so with the
 * real clock the throttle correctly suppresses every interim event and there is
 * nothing to assert about. Driving time makes the emission deterministic.
 */
function impatientClock(): () => number {
  let at = 1_700_000_000_000
  return () => (at += 1_000)
}

/** Direct database inspection, which is what the card's acceptance asks for. */
function trackRows(): Array<Record<string, unknown>> {
  return db
    .prepare(
      `SELECT t.rel_path AS relPath, t.title AS title, t.track_no AS trackNo,
              t.disc_no AS discNo, t.duration_ms AS durationMs, t.codec AS codec,
              t.sample_rate AS sampleRate, t.channels AS channels, t.bit_depth AS bitDepth,
              t.mtime AS mtime, t.size AS size,
              t.rg_track_gain AS rgTrackGain, t.rg_track_peak AS rgTrackPeak,
              t.rg_album_gain AS rgAlbumGain, t.rg_album_peak AS rgAlbumPeak,
              t.rg_source AS rgSource,
              ar.name AS artist, al.title AS album, al.year AS albumYear,
              aa.name AS albumArtist
       FROM tracks t
       LEFT JOIN artists ar ON ar.id = t.artist_id
       LEFT JOIN albums  al ON al.id = t.album_id
       LEFT JOIN artists aa ON aa.id = al.album_artist_id
       ORDER BY t.rel_path`
    )
    .all() as Array<Record<string, unknown>>
}

function count(table: string): number {
  return (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n
}

describe('scanRoot', () => {
  it('turns a folder of files into track rows', async () => {
    touch('Boards of Canada/Geogaddi/03.flac')
    touch('Boards of Canada/Geogaddi/04.flac')

    const summary = await scan(
      readerFor({
        'Boards of Canada/Geogaddi/03.flac': tags({
          title: 'Julie and Candy',
          artist: 'Boards of Canada',
          album: 'Geogaddi',
          trackNo: 9,
          year: 2002
        })
      })
    )

    expect(summary.filesSeen).toBe(2)
    expect(summary.tracksIndexed).toBe(2)
    expect(summary.filesSkipped).toBe(0)

    const rows = trackRows()
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      relPath: 'Boards of Canada/Geogaddi/03.flac',
      title: 'Julie and Candy',
      artist: 'Boards of Canada',
      album: 'Geogaddi',
      albumYear: 2002,
      trackNo: 9,
      codec: 'flac',
      sampleRate: 44100,
      channels: 2,
      bitDepth: 16,
      durationMs: 200_000
    })
  })

  it('stores rel_path in POSIX form and records mtime and size', async () => {
    touch('Artist/Album/01.flac')

    await scan(readerFor({}))

    const [row] = trackRows()
    expect(row.relPath).toBe('Artist/Album/01.flac')
    expect(row.size).toBe(1)
    expect(row.mtime).toBeGreaterThan(0)
  })

  it('reports timestamps and the root it scanned', async () => {
    touch('a.flac')
    const summary = await scan(readerFor({}))

    expect(summary.rootId).toBe(rootId)
    expect(Date.parse(summary.startedAt)).not.toBeNaN()
    expect(Date.parse(summary.finishedAt)).toBeGreaterThanOrEqual(Date.parse(summary.startedAt))
    // `roots.last_scan_at` is what M3's incremental rescan will key off.
    expect(store.getRoot(rootId)?.lastScanAt).toBeGreaterThan(0)
  })

  it('falls back to the filename when a file carries no title tag', async () => {
    touch('Artist/03 - Untitled.flac')

    await scan(readerFor({}))

    expect(trackRows()[0].title).toBe('03 - Untitled')
  })

  it('indexes only supported files, skipping the rest of the folder', async () => {
    touch('Artist/track.flac')
    touch('Artist/cover.jpg')
    touch('Artist/album.cue')
    touch('.hidden/track.flac')

    const summary = await scan(readerFor({}))

    expect(summary.filesSeen).toBe(1)
    expect(trackRows().map((row) => row.relPath)).toEqual(['Artist/track.flac'])
  })
})

/**
 * Album identity, which the card calls out specifically because getting it
 * wrong shatters compilations into one album per track.
 */
describe('scanRoot and album identity', () => {
  it('collapses one album into a single row across its tracks', async () => {
    touch('a.flac')
    touch('b.flac')

    await scan(
      readerFor({
        'a.flac': tags({ artist: 'Boards of Canada', album: 'Geogaddi' }),
        'b.flac': tags({ artist: 'Boards of Canada', album: 'Geogaddi' })
      })
    )

    expect(count('albums')).toBe(1)
    expect(count('artists')).toBe(1)
  })

  it('keeps a compilation together when the album artist agrees', async () => {
    touch('a.flac')
    touch('b.flac')

    await scan(
      readerFor({
        'a.flac': tags({ artist: 'Aphex Twin', albumArtist: 'Various Artists', album: 'Warp10' }),
        'b.flac': tags({ artist: 'Autechre', albumArtist: 'Various Artists', album: 'Warp10' })
      })
    )

    expect(count('albums')).toBe(1)
    const rows = trackRows()
    expect(rows.map((row) => row.artist)).toEqual(['Aphex Twin', 'Autechre'])
    // Every track points at the one album, whose artist is the compilation's.
    expect(rows.map((row) => row.albumArtist)).toEqual(['Various Artists', 'Various Artists'])
  })

  it('falls back to the track artist when no album artist is tagged', async () => {
    touch('a.flac')
    touch('b.flac')

    await scan(
      readerFor({
        'a.flac': tags({ artist: 'Sigur Rós', album: '( )' }),
        'b.flac': tags({ artist: 'Sigur Rós', album: '( )' })
      })
    )

    expect(count('albums')).toBe(1)
    expect(trackRows()[0].albumArtist).toBe('Sigur Rós')
  })

  it('separates same-titled albums by different artists', async () => {
    touch('a.flac')
    touch('b.flac')

    await scan(
      readerFor({
        'a.flac': tags({ artist: 'Queen', album: 'Greatest Hits' }),
        'b.flac': tags({ artist: 'ABBA', album: 'Greatest Hits' })
      })
    )

    expect(count('albums')).toBe(2)
  })

  it('still collapses an album when no artist is known at all', async () => {
    // The NULL trap: UNIQUE(title, album_artist_id) does not constrain rows
    // whose album artist is NULL, because SQLite treats every NULL as distinct.
    // A lookup by equality would miss the existing row and create one album per
    // track — so this is the case that proves the `IS` comparison.
    touch('a.flac')
    touch('b.flac')
    touch('c.flac')

    await scan(readerFor({ 'a.flac': tags({ album: 'Untitled' }) }))
    // Only 'a' has an album; re-scan with all three sharing it.
    await scan(
      readerFor({
        'a.flac': tags({ album: 'Untitled' }),
        'b.flac': tags({ album: 'Untitled' }),
        'c.flac': tags({ album: 'Untitled' })
      })
    )

    expect(count('albums')).toBe(1)
    expect(count('artists')).toBe(0)
  })

  it('fills in an album year that the first track was missing', async () => {
    touch('a.flac')
    touch('b.flac')

    await scan(
      readerFor({
        'a.flac': tags({ artist: 'Boards of Canada', album: 'Geogaddi' }),
        'b.flac': tags({ artist: 'Boards of Canada', album: 'Geogaddi', year: 2002 })
      })
    )

    expect(trackRows()[0].albumYear).toBe(2002)
  })
})

describe('scanRoot and ReplayGain', () => {
  it('stores tagged gain with rg_source = tag', async () => {
    touch('a.flac')

    await scan(
      readerFor({
        'a.flac': tags({
          replayGain: {
            trackGainDb: -7.5,
            trackPeak: 0.944,
            albumGainDb: -6.25,
            albumPeak: 0.988
          }
        })
      })
    )

    expect(trackRows()[0]).toMatchObject({
      rgTrackGain: -7.5,
      rgTrackPeak: 0.944,
      rgAlbumGain: -6.25,
      rgAlbumPeak: 0.988,
      rgSource: 'tag'
    })
  })

  it('leaves rg_source NULL when the file carries no gain, so M2 knows to compute', async () => {
    touch('a.flac')

    await scan(readerFor({}))

    expect(trackRows()[0]).toMatchObject({ rgTrackGain: null, rgSource: null })
  })

  it('preserves computed gain across an untagged rescan, then replaces it with real tags', async () => {
    touch('a.flac')
    await scan(readerFor({}))

    db.prepare(
      `UPDATE tracks
       SET rg_track_gain = ?, rg_track_peak = ?, rg_source = 'computed'`
    ).run(-8.25, 0.91)

    await scan(readerFor({}))
    expect(trackRows()[0]).toMatchObject({
      rgTrackGain: -8.25,
      rgTrackPeak: 0.91,
      rgSource: 'computed'
    })

    await scan(
      readerFor({
        'a.flac': tags({
          replayGain: {
            trackGainDb: -6.5,
            trackPeak: 0.96,
            albumGainDb: null,
            albumPeak: null
          }
        })
      })
    )
    expect(trackRows()[0]).toMatchObject({
      rgTrackGain: -6.5,
      rgTrackPeak: 0.96,
      rgSource: 'tag'
    })
  })
})

describe('scanRoot and the FTS index', () => {
  it('makes an indexed track searchable', async () => {
    touch('a.flac')

    await scan(
      readerFor({
        'a.flac': tags({
          title: 'Julie and Candy',
          artist: 'Boards of Canada',
          album: 'Geogaddi'
        })
      })
    )

    const hits = db
      .prepare("SELECT rowid FROM tracks_fts WHERE tracks_fts MATCH 'geogaddi'")
      .all() as Array<{ rowid: number }>
    const trackId = (db.prepare('SELECT id FROM tracks').get() as { id: number }).id

    expect(hits.map((hit) => hit.rowid)).toEqual([trackId])
  })

  it('does not accumulate duplicate index entries across re-scans', async () => {
    // The metadata update triggers must replace, rather than append, the
    // contentless FTS row on every re-scan.
    touch('a.flac')
    const reader = readerFor({ 'a.flac': tags({ title: 'Julie and Candy' }) })

    await scan(reader)
    await scan(reader)

    const hits = db.prepare("SELECT rowid FROM tracks_fts WHERE tracks_fts MATCH 'julie'").all()
    expect(hits).toHaveLength(1)
  })

  it('follows a retagged track rather than leaving the old words behind', async () => {
    touch('a.flac')

    await scan(readerFor({ 'a.flac': tags({ title: 'Working Title' }) }))
    await scan(readerFor({ 'a.flac': tags({ title: 'Julie and Candy' }) }))

    const stale = db.prepare("SELECT rowid FROM tracks_fts WHERE tracks_fts MATCH 'working'").all()
    const fresh = db.prepare("SELECT rowid FROM tracks_fts WHERE tracks_fts MATCH 'julie'").all()

    expect(stale).toHaveLength(0)
    expect(fresh).toHaveLength(1)
  })
})

describe('scanRoot resilience', () => {
  it('skips a file whose parse throws and indexes the rest', async () => {
    touch('good1.flac')
    touch('bad.flac')
    touch('good2.flac')

    const summary = await scan(async (absPath) => {
      if (absPath.endsWith('bad.flac')) throw new Error('corrupt header')
      return tags()
    })

    expect(summary.filesSeen).toBe(3)
    expect(summary.tracksIndexed).toBe(2)
    expect(summary.filesSkipped).toBe(1)
    expect(trackRows().map((row) => row.relPath)).toEqual(['good1.flac', 'good2.flac'])
  })

  it('skips a file that parses without describing any audio', async () => {
    // The renamed-text-file case. `music-metadata` resolves rather than
    // throwing, so emptiness is the only signal available.
    touch('real.flac')
    touch('notmusic.wav')

    const summary = await scan(async (absPath) =>
      absPath.endsWith('notmusic.wav') ? tags({ durationMs: null, codec: null }) : tags()
    )

    expect(summary.tracksIndexed).toBe(1)
    expect(summary.filesSkipped).toBe(1)
    expect(trackRows().map((row) => row.relPath)).toEqual(['real.flac'])
  })

  it('survives a batch entirely made of failures', async () => {
    touch('a.flac')
    touch('b.flac')

    const summary = await scan(async () => {
      throw new Error('nope')
    })

    expect(summary.tracksIndexed).toBe(0)
    expect(summary.filesSkipped).toBe(2)
    expect(count('tracks')).toBe(0)
  })

  it('re-scanning updates in place instead of duplicating rows', async () => {
    touch('a.flac')

    await scan(readerFor({ 'a.flac': tags({ title: 'Working Title' }) }))
    const firstId = (db.prepare('SELECT id FROM tracks').get() as { id: number }).id

    await scan(readerFor({ 'a.flac': tags({ title: 'Julie and Candy' }) }))

    expect(count('tracks')).toBe(1)
    const rows = trackRows()
    expect(rows[0].title).toBe('Julie and Candy')
    // The id is stable, which is what keeps playlist entries pointing at it.
    expect((db.prepare('SELECT id FROM tracks').get() as { id: number }).id).toBe(firstId)
  })

  it('preserves play counts and ratings across a re-scan', async () => {
    // These are user data, not file data. A re-scan must not touch them.
    touch('a.flac')
    await scan(readerFor({}))
    db.prepare('UPDATE tracks SET play_count = 12, rating = 5').run()

    await scan(readerFor({}))

    expect(db.prepare('SELECT play_count AS p, rating AS r FROM tracks').get()).toEqual({
      p: 12,
      r: 5
    })
  })

  it('handles more files than fit in one write batch', async () => {
    // BATCH_SIZE is 128; this crosses it, so the batching and the yield between
    // batches are actually exercised.
    for (let i = 0; i < 300; i++) touch(`Artist/${String(i).padStart(3, '0')}.flac`)

    const summary = await scan(readerFor({}))

    expect(summary.filesSeen).toBe(300)
    expect(summary.tracksIndexed).toBe(300)
    expect(count('tracks')).toBe(300)
  })
})

describe('scanRoot progress reporting', () => {
  it('reports an immediate first event and a final one marked done', async () => {
    touch('a.flac')

    const events: ScanProgress[] = []
    const summary = await scan(readerFor({}), (progress) => events.push(progress))

    expect(events.length).toBeGreaterThanOrEqual(2)
    expect(events[0]).toMatchObject({ rootId, filesSeen: 0, tracksIndexed: 0, done: false })

    const last = events[events.length - 1]
    expect(last).toMatchObject({ done: true, currentFile: null })
    // The final counts agree with the summary, so the UI's last frame is right.
    expect(last.filesSeen).toBe(summary.filesSeen)
    expect(last.tracksIndexed).toBe(summary.tracksIndexed)
  })

  it('keeps quiet during a scan too fast to need progress', async () => {
    // The throttle earning its place: with the real clock this whole scan
    // finishes inside one interval, so the renderer is woken twice rather than
    // two hundred times.
    for (let i = 0; i < 200; i++) touch(`Artist/${String(i).padStart(3, '0')}.flac`)

    const events: ScanProgress[] = []
    await scan(readerFor({}), (progress) => events.push(progress))

    expect(events.length).toBeLessThan(10)
    expect(events[events.length - 1].done).toBe(true)
  })

  it('names only the basename, never a path', async () => {
    for (let i = 0; i < 200; i++) touch(`Artist/Album/${String(i).padStart(3, '0')}.flac`)

    const events: ScanProgress[] = []
    await scan(readerFor({}), (progress) => events.push(progress), impatientClock())

    const named = events.filter((event) => event.currentFile !== null)
    expect(named.length).toBeGreaterThan(0)
    for (const event of named) {
      // A full path here would leak the filesystem layout into the renderer.
      expect(event.currentFile).not.toContain('/')
      expect(event.currentFile).not.toContain('\\')
      expect(event.currentFile).toMatch(/^\d{3}\.flac$/)
    }
  })

  it('still reports done when the scan fails outright', async () => {
    touch('a.flac')
    // A database failure is not a per-file skip: it propagates. The UI must
    // still be told the scan ended, or its indicator runs forever.
    db.prepare('DROP TABLE tracks_fts').run()

    const events: ScanProgress[] = []
    await expect(scan(readerFor({}), (progress) => events.push(progress))).rejects.toThrow()

    expect(events[events.length - 1]).toMatchObject({ done: true })
  })
})

/**
 * A drive that is away must not cost the operator anything.
 *
 * Deleting a track row cascades to its favorite, playlist entries and play
 * history, and a rescan restores only the row. An unmounted drive raises no
 * error — its mount point is an ordinary empty folder — so these empty the
 * folder rather than remove it.
 */
describe('a library folder whose drive is away', () => {
  const relPaths = ['Artist/a.flac', 'Artist/b.flac', 'c.flac']

  /** Stands in for the unmount: the folder stays, everything in it goes. */
  function unmount(dir = musicDir): string {
    const elsewhere = join(workDir, `away-${readdirSync(workDir).length}`)
    renameSync(dir, elsewhere)
    mkdirSync(dir)
    return elsewhere
  }

  function mount(elsewhere: string, dir = musicDir): void {
    rmdirSync(dir)
    renameSync(elsewhere, dir)
  }

  function paths(): string[] {
    return trackRows().map((row) => String(row.relPath))
  }

  function reconcile(absPaths: string[], reader = readerFor({})) {
    return reconcilePaths(store, { id: rootId, path: musicDir }, absPaths, {
      readMetadata: reader
    })
  }

  /** One of each thing the track cascade would take, on the first track. */
  function recordUse(): void {
    const { id } = db.prepare('SELECT id FROM tracks ORDER BY rel_path').get() as { id: number }
    db.prepare('INSERT INTO track_favorites (track_id, favorited_at) VALUES (?, 1)').run(id)
    db.prepare('INSERT INTO play_history (track_id, played_at) VALUES (?, 1)').run(id)
  }

  beforeEach(async () => {
    for (const relPath of relPaths) touch(relPath)
    await scan(readerFor({}))
    recordUse()
  })

  function expectNothingLost(): void {
    expect(paths()).toEqual(relPaths)
    expect(count('track_favorites')).toBe(1)
    expect(count('play_history')).toBe(1)
  }

  it.each([true, false])('keeps everything on a scan (incremental: %s)', async (incremental) => {
    const elsewhere = unmount()
    const root = { id: rootId, path: musicDir }

    const summary = await scanRoot(store, root, { readMetadata: readerFor({}), incremental })

    expectNothingLost()
    // Zero seen and something skipped is what `libraryRoots.rescan` reads as
    // "it may be disconnected" rather than "no audio files found".
    expect(summary).toMatchObject({ filesSeen: 0, filesSkipped: 1 })

    mount(elsewhere)
    await scanRoot(store, root, { readMetadata: readerFor({}), incremental })
    expectNothingLost()
  })

  it('is not taken in by folders or other files left in the mount point', async () => {
    unmount()
    touch('Artist/cover.jpg')

    await scan(readerFor({}))

    expectNothingLost()
  })

  it('keeps everything when the watcher names files on it', async () => {
    unmount()

    await reconcile(relPaths.map((relPath) => join(musicDir, relPath)))

    expectNothingLost()
  })

  it.each(['empty', 'missing', 'a file'])(
    'keeps everything when the watcher names the root and it is %s',
    async (state) => {
      unmount()
      if (state !== 'empty') rmdirSync(musicDir)
      if (state === 'a file') writeFileSync(musicDir, 'x')

      await reconcile([musicDir])

      expectNothingLost()
    }
  )

  it('still deletes tracks that are really gone from a folder that is there', async () => {
    rmSync(join(musicDir, 'Artist'), { recursive: true })
    await scan(readerFor({}))
    expect(paths()).toEqual(['c.flac'])
    expect(count('track_favorites')).toBe(0)

    touch('d.flac')
    rmSync(join(musicDir, 'c.flac'))
    await reconcile([join(musicDir, 'c.flac'), join(musicDir, 'd.flac')])
    expect(paths()).toEqual(['d.flac'])
  })

  describe('through a linked folder', () => {
    const linkedPath = 'Linked/e.flac'
    let drive: string

    beforeEach(async () => {
      drive = join(workDir, 'Drive')
      mkdirSync(drive)
      writeFileSync(join(drive, 'e.flac'), 'x')
      // A junction needs no privilege on Windows and is ignored elsewhere.
      symlinkSync(drive, join(musicDir, 'Linked'), 'junction')
      await scan(readerFor({}))
      expect(paths()).toContain(linkedPath)
    })

    it('keeps its tracks while the drive behind the link is away', async () => {
      unmount(drive)

      await scan(readerFor({}))
      expect(paths()).toContain(linkedPath)

      await reconcile([join(musicDir, 'Linked', 'e.flac')])
      expect(paths()).toContain(linkedPath)
    })

    it('keeps its tracks when the drive returns while a burst is being parsed', async () => {
      const elsewhere = unmount(drive)
      touch('new.flac')

      await reconcile(
        [join(musicDir, 'Linked', 'e.flac'), join(musicDir, 'new.flac')],
        async () => {
          mount(elsewhere, drive)
          return tags()
        }
      )

      expect(paths()).toEqual(expect.arrayContaining([linkedPath, 'new.flac']))
    })

    it('deletes its tracks once the link itself is removed', async () => {
      rmSync(join(musicDir, 'Linked'))

      await scan(readerFor({}))

      expect(paths()).toEqual(relPaths)
    })
  })

  describe('mounted inside the root', () => {
    const inner = ['usb/Artist/f.flac', 'usb/g.flac']
    const everything = [...relPaths, ...inner]
    const root = () => ({ id: rootId, path: musicDir })
    const usb = () => join(musicDir, 'usb')
    let mounted: boolean

    /** The one thing a real mount changes that a test cannot: whose device it is. */
    const deviceOf = async (absPath: string): Promise<number> =>
      mounted && (absPath === usb() || absPath.startsWith(join(usb(), sep))) ? 2 : 1

    function rescan(reader = readerFor({})) {
      return scanRoot(store, root(), { readMetadata: reader, deviceOf })
    }

    function watch(...absPaths: string[]) {
      return reconcilePaths(store, root(), absPaths, { readMetadata: readerFor({}), deviceOf })
    }

    function unplug(): string {
      mounted = false
      return unmount(usb())
    }

    function plug(elsewhere: string): void {
      mount(elsewhere, usb())
      mounted = true
    }

    function mounts(): string[] {
      return [...store.listMounts(rootId).relPaths]
    }

    beforeEach(async () => {
      mounted = true
      for (const relPath of inner) touch(relPath)
      await rescan()
      expect(paths()).toEqual(everything)
      expect(mounts()).toEqual(['usb'])
    })

    it('keeps its tracks over any number of scans while it is away', async () => {
      const elsewhere = unplug()

      expect(await rescan()).toMatchObject({ filesSkipped: 1 })
      await rescan()
      expect(paths()).toEqual(everything)

      plug(elsewhere)
      await rescan()
      expect(paths()).toEqual(everything)
      expect(mounts()).toEqual(['usb'])
    })

    it('keeps its tracks when the mount folder goes along with the drive', async () => {
      unplug()
      rmdirSync(usb())

      await rescan()
      await watch(usb())

      expect(paths()).toEqual(everything)
    })

    it('keeps its tracks when the watcher names files on it, or the folder above', async () => {
      unplug()

      await watch(...inner.map((relPath) => join(musicDir, relPath)))
      await watch(musicDir)

      expect(paths()).toEqual(everything)
    })

    it('remembers a drive that drops out while it is being scanned', async () => {
      let elsewhere: string | null = null
      await rescan(async () => {
        elsewhere ??= unplug()
        return tags()
      })
      expect(mounts()).toEqual(['usb'])

      await rescan()
      expect(paths()).toEqual(everything)
    })

    it('learns of a drive whose first tracks came through the watcher', async () => {
      store.setMounts(rootId, { relPaths: new Set(), known: true })
      touch('usb/new.flac')
      await watch(join(usb(), 'new.flac'))
      expect(mounts()).toEqual(['usb'])
    })

    it('still deletes what really went, on the drive and around it', async () => {
      rmSync(join(usb(), 'g.flac'))
      rmSync(join(musicDir, 'c.flac'))
      await rescan()
      expect(paths()).toEqual(['Artist/a.flac', 'Artist/b.flac', 'usb/Artist/f.flac'])

      // An ordinary folder left empty is a deletion, drive away or not.
      unplug()
      rmSync(join(musicDir, 'Artist', 'a.flac'))
      rmSync(join(musicDir, 'Artist', 'b.flac'))
      touch('d.flac')
      await rescan()
      expect(paths()).toEqual(['d.flac', 'usb/Artist/f.flac'])
    })

    it('goes back to an ordinary folder once its files are there with no drive', async () => {
      mounted = false
      await rescan()
      expect(mounts()).toEqual([])

      rmSync(join(usb(), 'g.flac'))
      rmSync(join(usb(), 'Artist'), { recursive: true })
      await rescan()
      expect(paths()).toEqual(relPaths)
    })

    describe('in a library no scan has looked for mounts in yet', () => {
      beforeEach(() => store.setMounts(rootId, { relPaths: new Set(), known: false }))

      it('keeps the tracks under an empty folder until the drive has been seen', async () => {
        const elsewhere = unplug()
        await rescan()
        await rescan()
        expect(paths()).toEqual(everything)
        expect(store.listMounts(rootId).known).toBe(false)

        plug(elsewhere)
        await rescan()
        expect(store.listMounts(rootId)).toEqual({ relPaths: new Set(['usb']), known: true })
      })

      it('still deletes tracks whose folder is gone, or holds something else', async () => {
        rmSync(join(musicDir, 'Artist'), { recursive: true })
        rmSync(join(usb(), 'Artist', 'f.flac'))
        touch('usb/Artist/cover.jpg')

        await rescan()

        expect(paths()).toEqual(['c.flac', 'usb/g.flac'])
        expect(store.listMounts(rootId).known).toBe(true)
      })
    })
  })
})
