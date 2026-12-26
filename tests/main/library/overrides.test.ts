import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type OpenDatabaseResult } from '../../../src/main/db'
import { toAbsPath } from '../../../src/main/db/paths'
import { LibraryStore } from '../../../src/main/library/store'
import type { TrackTags } from '../../../src/main/library/metadata'

/**
 * The metadata editor's write path — **W16 (editor)**.
 *
 * The property that matters: an edit is *materialised* into the live rows, so a
 * corrected title/artist/album shows in `listTracks` and — the whole point of
 * "full re-facet" — a corrected artist moves the track under the right facet at
 * once, without a re-scan. And it round-trips: reverting to the file's tags puts
 * everything back and drops the override row.
 */

const NOW = 1_000

function fileTags(over: Partial<TrackTags>): TrackTags {
  return {
    title: null,
    artist: null,
    album: null,
    albumArtist: null,
    trackNo: null,
    discNo: null,
    year: null,
    durationMs: null,
    codec: null,
    sampleRate: null,
    channels: null,
    bitDepth: null,
    genre: null,
    replayGain: null,
    lyrics: null,
    ...over
  }
}

describe('track overrides', () => {
  let dir: string
  let opened: OpenDatabaseResult
  let store: LibraryStore
  let rootId: number

  function insertArtist(name: string): number {
    return Number(
      opened.db.prepare('INSERT INTO artists (name) VALUES (?)').run(name).lastInsertRowid
    )
  }
  function insertAlbum(title: string, albumArtistId: number | null, year: number | null): number {
    return Number(
      opened.db
        .prepare('INSERT INTO albums (title, album_artist_id, year) VALUES (?, ?, ?)')
        .run(title, albumArtistId, year).lastInsertRowid
    )
  }
  function insertTrack(rel: string, cols: Record<string, unknown>): number {
    return Number(
      opened.db
        .prepare(
          `INSERT INTO tracks (root_id, rel_path, mtime, size, title, artist_id, album_id, track_no, disc_no, genre)
           VALUES (@rootId, @rel, 1, 1, @title, @artistId, @albumId, @trackNo, @discNo, @genre)`
        )
        .run({
          rootId,
          rel,
          title: null,
          artistId: null,
          albumId: null,
          trackNo: null,
          discNo: null,
          genre: null,
          ...cols
        }).lastInsertRowid
    )
  }

  function trackById(id: number) {
    return store.getTracksByIds({ ids: [id] })[0]
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'oscine-overrides-'))
    opened = openDatabase(join(dir, 'library.db'))
    store = new LibraryStore(opened.db)
    rootId = Number(
      opened.db
        .prepare('INSERT INTO roots (label, path, added_at) VALUES (?, ?, ?)')
        .run('Synthetic', '/synthetic', 1).lastInsertRowid
    )
  })

  afterEach(() => {
    opened.db.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('materialises scalar edits into the display row', () => {
    const artist = insertArtist('Old Artist')
    const track = insertTrack('a.flac', { title: 'Old', artistId: artist, trackNo: 1 })

    store.setOverrides([track], { title: 'New Title', trackNo: 7 }, NOW)

    const row = trackById(track)
    expect(row.title).toBe('New Title')
    expect(row.trackNo).toBe(7)
  })

  it('re-facets a loose track under a corrected artist', () => {
    const artist = insertArtist('Old Artist')
    const track = insertTrack('a.flac', { title: 'Song', artistId: artist })

    store.setOverrides([track], { artist: 'Corrected Artist' }, NOW)

    const artists = store.listArtists({ offset: 0, limit: 100 }).artists
    const names = artists.map((a) => a.name)
    expect(names).toContain('Corrected Artist')
    expect(names).not.toContain('Old Artist')
    expect(trackById(track).artist).toBe('Corrected Artist')
  })

  it('re-facets a track under a corrected album', () => {
    const artist = insertArtist('Artist')
    const album = insertAlbum('Old Album', artist, 2001)
    const track = insertTrack('a.flac', { title: 'Song', artistId: artist, albumId: album })

    store.setOverrides([track], { album: 'New Album', year: 2020 }, NOW)

    const albums = store.listAlbums({ offset: 0, limit: 100 }).albums
    const titles = albums.map((a) => a.title)
    expect(titles).toContain('New Album')
    expect(titles).not.toContain('Old Album')
    const row = trackById(track)
    expect(row.album).toBe('New Album')
    expect(row.year).toBe(2020)
  })

  it('folds a batch into a shared value or mixed, and marks overrides', () => {
    const artist = insertArtist('Artist')
    const t1 = insertTrack('a.flac', { title: 'One', artistId: artist })
    const t2 = insertTrack('b.flac', { title: 'Two', artistId: artist })

    const before = store.overrideEditState([t1, t2])
    expect(before.title.mixed).toBe(true)
    expect(before.artist.value).toBe('Artist')
    expect(before.artist.overridden).toBe(false)

    store.setOverrides([t1, t2], { artist: 'Both' }, NOW)

    const after = store.overrideEditState([t1, t2])
    expect(after.artist.value).toBe('Both')
    expect(after.artist.overridden).toBe(true)
  })

  it('reverts fields to the file’s tags and drops an emptied override row', () => {
    const artist = insertArtist('Old Artist')
    const track = insertTrack('a.flac', { title: 'Old', artistId: artist, trackNo: 1 })

    store.setOverrides([track], { title: 'New', artist: 'New Artist' }, NOW)
    expect(trackById(track).title).toBe('New')

    store.revertOverrides(
      [{ trackId: track, file: fileTags({ title: 'Old', artist: 'Old Artist', trackNo: 1 }) }],
      ['title', 'artist'],
      NOW
    )

    const row = trackById(track)
    expect(row.title).toBe('Old')
    expect(row.artist).toBe('Old Artist')

    const overrideRow = opened.db
      .prepare('SELECT COUNT(*) AS n FROM track_overrides WHERE track_id = ?')
      .get(track) as { n: number }
    expect(overrideRow.n).toBe(0)
  })

  it('falls back to the filename when a title is cleared or an untagged file is reverted', () => {
    const track = insertTrack('disc/01 Untitled Jam.flac', { title: '01 Untitled Jam' })
    const title = (): unknown =>
      opened.db.prepare('SELECT title FROM tracks WHERE id = ?').pluck().get(track)

    store.setOverrides([track], { title: 'Jam' }, NOW)
    store.revertOverrides([{ trackId: track, file: fileTags({ title: null }) }], ['title'], NOW)
    expect(title()).toBe('01 Untitled Jam')

    store.setOverrides([track], { title: '' }, NOW)
    expect(title()).toBe('01 Untitled Jam')
    // The editor still shows the correction itself, which is an empty title.
    expect(store.overrideEditState([track]).title).toMatchObject({ value: '', overridden: true })
  })

  it('forgets an artist it minted when the edit, or a transaction around it, rolls back', () => {
    const track = insertTrack('a.flac', { title: 'Song' })

    expect(() =>
      opened.db.transaction(() => {
        store.setOverrides([track], { artist: 'Outer', album: 'Outer Album' }, NOW)
        throw new Error('rolled back around it')
      })()
    ).toThrow('rolled back around it')
    store.setOverrides([track], { artist: 'Outer', album: 'Outer Album' }, NOW)
    expect(trackById(track)).toMatchObject({ artist: 'Outer', album: 'Outer Album' })

    // The last field cannot be bound, so the edit fails after the artist is minted.
    const unbindable = { artist: 'Inner', genre: {} } as unknown as { artist: string }
    expect(() => store.setOverrides([track], unbindable, NOW)).toThrow()
    store.setOverrides([track], { artist: 'Inner' }, NOW)
    expect(trackById(track).artist).toBe('Inner')
  })

  it('marks a track modified and lists it pending until its write is retired', () => {
    const artist = insertArtist('A')
    const track = insertTrack('a.flac', { title: 'Old', artistId: artist })
    expect(trackById(track).modified).toBe(false)

    store.setOverrides([track], { title: 'New' }, NOW)
    expect(trackById(track).modified).toBe(true)
    expect(store.pendingWritebackTrackIds()).toContain(track)

    store.retireWrittenOverrides(track, ['title'], NOW)
    expect(trackById(track).modified).toBe(false)
    expect(store.pendingWritebackTrackIds()).not.toContain(track)
    // The materialised value stays — the file now holds it.
    expect(trackById(track).title).toBe('New')
  })

  it('keeps un-written fields pending when only some are retired', () => {
    const artist = insertArtist('A')
    const track = insertTrack('a.flac', { title: 'Old', artistId: artist, trackNo: 1 })
    store.setOverrides([track], { title: 'New', trackNo: 5 }, NOW)

    // A partial flush wrote only the title.
    store.retireWrittenOverrides(track, ['title'], NOW)

    expect(trackById(track).modified).toBe(true)
    expect(store.pendingWritebackTrackIds()).toContain(track)
  })

  it('keeps a correction made after the flush read the one it wrote', () => {
    const track = insertTrack('a.flac', { title: 'Old' })
    store.setOverrides([track], { title: 'Written' }, NOW)
    store.setArtworkOverride(track, 'a'.repeat(64), 'image/png', NOW)
    const readAt = NOW + 5
    // The write takes a while, and both are changed again before it is done.
    store.setOverrides([track], { title: 'Second thoughts' }, NOW + 10)
    store.setArtworkOverride(track, 'b'.repeat(64), 'image/png', NOW + 10)

    store.retireWrittenOverrides(track, ['title', 'artwork'], NOW + 20, readAt)

    expect(store.overrideEditState([track]).title).toMatchObject({
      value: 'Second thoughts',
      overridden: true
    })
    expect(store.getArtworkOverride(track)?.imageHash).toBe('b'.repeat(64))
  })

  it('records a genre override as the effective genre without a re-scan', () => {
    const track = insertTrack('a.flac', { title: 'Song', genre: 'Rock' })

    store.setOverrides([track], { genre: 'Jazz; Fusion' }, NOW)

    expect(store.overrideEditState([track]).genre).toMatchObject({
      value: 'Jazz; Fusion',
      overridden: true
    })
  })

  /**
   * Re-scan reconciliation — **W16-7**, design authority D28.
   *
   * The counterpart to the flush-driven retire above: an override retires once a
   * re-scan reads the correction back off the file, by whatever route it got
   * there — a flush, or an out-of-band edit by another tagger. Driven through the
   * real scan upsert (`writeTracks`) so the retire fires exactly where a live
   * re-scan would.
   */
  describe('what is attached to a renamed artist or album', () => {
    function attached(artistId: number) {
      return opened.db
        .prepare(
          `SELECT (SELECT favorited_at FROM artist_favorites WHERE artist_id = a.id) AS star,
                  a.mbid AS mbid, a.mbid_source AS source,
                  (SELECT value FROM settings WHERE scope_kind = 'artist' AND scope_id = a.id) AS eq
           FROM artists a WHERE a.id = ?`
        )
        .get(artistId)
    }
    function setting(kind: string, id: number, value: string): void {
      opened.db
        .prepare(
          `INSERT INTO settings (key, scope_kind, scope_id, value, version, updated_at)
           VALUES ('audio.eq.presetId', ?, ?, ?, 1, 1)`
        )
        .run(kind, id, value)
    }
    const star = (artistId: number, at: number): void => {
      opened.db
        .prepare('INSERT INTO artist_favorites (artist_id, favorited_at) VALUES (?, ?)')
        .run(artistId, at)
    }
    const identify = (artistId: number, mbid: string | null, source: string): void => {
      opened.db
        .prepare('UPDATE artists SET mbid = ?, mbid_source = ? WHERE id = ?')
        .run(mbid, source, artistId)
    }
    const artistId = (name: string): number =>
      (opened.db.prepare('SELECT id FROM artists WHERE name = ?').get(name) as { id: number }).id

    const NOTHING = { star: null, mbid: null, source: null, eq: null }
    const EVERYTHING = { star: 5, mbid: 'an-mbid', source: 'manual', eq: '"warm"' }

    /** "Bjork", with two one-track albums, and everything attached. */
    function misspelled(): { id: number; tracks: number[]; albums: number[] } {
      const id = insertArtist('Bjork')
      const albums = [insertAlbum('Debut', id, 1993), insertAlbum('Post', id, 1995)]
      const tracks = albums.map((albumId, index) =>
        insertTrack(`${index}.flac`, { title: `T${index}`, artistId: id, albumId })
      )
      star(id, 5)
      identify(id, 'an-mbid', 'manual')
      setting('artist', id, '"warm"')
      return { id, tracks, albums }
    }

    it('follows the artist to the corrected name, and back on a revert', () => {
      const { id, tracks } = misspelled()

      store.setOverrides(tracks, { artist: 'Björk', albumArtist: 'Björk' }, NOW)
      expect(attached(artistId('Björk'))).toEqual(EVERYTHING)
      expect(attached(id)).toEqual(NOTHING)

      store.revertOverrides(
        tracks.map((trackId, index) => ({
          trackId,
          file: fileTags({
            artist: 'Bjork',
            albumArtist: 'Bjork',
            album: index === 0 ? 'Debut' : 'Post'
          })
        })),
        ['artist', 'albumArtist'],
        NOW
      )
      expect(attached(id)).toEqual(EVERYTHING)
      expect(attached(artistId('Björk'))).toEqual(NOTHING)
    })

    it('waits until the old name has nothing left, however many edits that takes', () => {
      const { id, tracks } = misspelled()

      store.setOverrides([tracks[0]], { artist: 'Björk', albumArtist: 'Björk' }, NOW)
      expect(attached(id)).toEqual(EVERYTHING)
      store.setOverrides([tracks[1]], { artist: 'Björk' }, NOW)
      // Still the album artist of the second album.
      expect(attached(id)).toEqual(EVERYTHING)
      store.setOverrides([tracks[1]], { albumArtist: 'Björk' }, NOW)
      expect(attached(id)).toEqual(NOTHING)
      expect(attached(artistId('Björk'))).toEqual(EVERYTHING)
    })

    it('gives way to what the new name already has', () => {
      const { id, tracks } = misspelled()
      const right = insertArtist('Björk')
      insertTrack('own.flac', { title: 'Own', artistId: right })
      star(right, 9)
      identify(right, 'another-mbid', 'auto')
      setting('artist', right, '"bright"')

      store.setOverrides(tracks, { artist: 'Björk', albumArtist: 'Björk' }, NOW)

      expect(attached(right)).toEqual({
        star: 9,
        mbid: 'another-mbid',
        source: 'auto',
        eq: '"bright"'
      })
      // Nothing was thrown away to get there.
      expect(attached(id)).toEqual(EVERYTHING)
    })

    it('leaves a judgement that none of the matches fit with the name it was about', () => {
      const { id, tracks } = misspelled()
      identify(id, null, 'manual')
      store.setOverrides(tracks, { artist: 'Björk', albumArtist: 'Björk' }, NOW)
      expect(attached(artistId('Björk'))).toMatchObject({ star: 5, source: null })
      expect(attached(id)).toMatchObject({ star: null, source: 'manual' })
    })

    it('takes an album’s equalizer preset along when its title is corrected', () => {
      const { tracks, albums } = misspelled()
      setting('album', albums[0], '"flat"')
      store.setOverrides([tracks[0]], { album: 'Début' }, NOW)
      expect(
        opened.db.prepare("SELECT scope_id AS id FROM settings WHERE scope_kind = 'album'").all()
      ).toEqual([{ id: store.trackFacets(tracks[0]).albumId }])
      expect(store.trackFacets(tracks[0]).albumId).not.toBe(albums[0])
    })
  })

  describe('re-scan reconciliation', () => {
    function rescan(rel: string, over: Partial<TrackTags>): number {
      store.writeTracks(
        rootId,
        [
          {
            file: { absPath: `/synthetic/${rel}`, relPath: rel, mtime: 1, size: 1 },
            tags: fileTags(over)
          }
        ],
        NOW
      )
      return (
        opened.db.prepare('SELECT id FROM tracks WHERE rel_path = ?').get(rel) as { id: number }
      ).id
    }

    function overrideCount(track: number): number {
      return (
        opened.db
          .prepare('SELECT COUNT(*) AS n FROM track_overrides WHERE track_id = ?')
          .get(track) as { n: number }
      ).n
    }

    it('retires an override the re-scan finds the file already holds', () => {
      const track = rescan('a.flac', { title: 'Old' })
      store.setOverrides([track], { title: 'New' }, NOW)
      expect(trackById(track).modified).toBe(true)

      // Another tagger wrote the correction to the file; the re-scan reads it back.
      rescan('a.flac', { title: 'New' })

      expect(overrideCount(track)).toBe(0)
      expect(trackById(track).modified).toBe(false)
      expect(store.pendingWritebackTrackIds()).not.toContain(track)
      // The library reads the correction from the file alone.
      expect(trackById(track).title).toBe('New')
    })

    it('keeps an override the re-scanned file still contradicts', () => {
      const track = rescan('a.flac', { title: 'Old' })
      store.setOverrides([track], { title: 'New' }, NOW)

      // The file is unchanged: the correction is still unwritten.
      rescan('a.flac', { title: 'Old' })

      expect(overrideCount(track)).toBe(1)
      expect(trackById(track).modified).toBe(true)
      expect(store.pendingWritebackTrackIds()).toContain(track)
      // The override still stands over the file's stale value.
      expect(trackById(track).title).toBe('New')
    })

    it('retires only the columns the file has caught up to', () => {
      const track = rescan('a.flac', { title: 'Old', trackNo: 1 })
      store.setOverrides([track], { title: 'New', trackNo: 5 }, NOW)

      // The file gained the title but not the track number.
      rescan('a.flac', { title: 'New', trackNo: 1 })

      expect(overrideCount(track)).toBe(1)
      expect(trackById(track).modified).toBe(true)
      const state = store.overrideEditState([track])
      expect(state.title.overridden).toBe(false)
      expect(state.trackNo).toMatchObject({ value: 5, overridden: true })
    })

    it('retires a genre override once the file frames the same genres', () => {
      const track = rescan('a.flac', { title: 'Song', genre: 'Rock' })
      store.setOverrides([track], { genre: 'Jazz' }, NOW)
      expect(store.overrideEditState([track]).genre).toMatchObject({ overridden: true })

      rescan('a.flac', { title: 'Song', genre: 'Jazz' })

      expect(overrideCount(track)).toBe(0)
      expect(store.overrideEditState([track]).genre.overridden).toBe(false)
    })

    it('reproduces the corrected library from files alone after a wipe and re-scan', () => {
      // scan → correct → the correction reaches the file → wipe → re-scan.
      const track = rescan('a.flac', { title: 'Old', artist: 'Old' })
      store.setOverrides([track], { title: 'New', artist: 'New' }, NOW)

      // Wipe every library row the way a fresh index would start.
      opened.db.exec('DELETE FROM track_overrides; DELETE FROM tracks')

      // Re-scan the file, which now carries the flushed correction.
      const rescanned = rescan('a.flac', { title: 'New', artist: 'New' })

      expect(trackById(rescanned).title).toBe('New')
      expect(trackById(rescanned).artist).toBe('New')
      expect(overrideCount(rescanned)).toBe(0)
      expect(store.pendingWritebackTrackIds()).toEqual([])
    })
  })

  /**
   * The artwork override layer — **W16-9**, design authority D28 / Decision A.
   *
   * A cover is a persistent correction like every text field: tri-state (set /
   * clear / absent), resolved through the same `oscine://` path so it shows the
   * moment it is set, and refcounted so the originals GC can release it.
   */
  describe('artwork overrides', () => {
    const HASH_A = 'a'.repeat(64)
    const HASH_B = 'b'.repeat(64)
    const ALBUM_HASH = 'c'.repeat(64)

    function coverHashOf(track: number): string {
      // The `oscine://artwork/<hash>/small` the renderer draws — the override-aware
      // resolution collapses to the hash in the URL.
      const match = /artwork\/([^/]+)\/small$/.exec(trackById(track).artwork.small)
      return match![1]
    }

    it('sets, reads and removes a per-track cover override', () => {
      const track = insertTrack('a.flac', { title: 'Song' })

      expect(store.getArtworkOverride(track)).toBeNull()

      store.setArtworkOverride(track, HASH_A, 'image/jpeg', NOW)
      expect(store.getArtworkOverride(track)).toEqual({ imageHash: HASH_A, mime: 'image/jpeg' })

      store.removeArtworkOverride(track)
      expect(store.getArtworkOverride(track)).toBeNull()
    })

    it('distinguishes a clear (row, null hash) from absent (no row)', () => {
      const track = insertTrack('a.flac', { title: 'Song' })

      store.clearArtworkOverride(track, NOW)
      expect(store.getArtworkOverride(track)).toEqual({ imageHash: null, mime: null })

      const rows = opened.db
        .prepare('SELECT COUNT(*) AS n FROM artwork_overrides WHERE track_id = ?')
        .get(track) as { n: number }
      expect(rows.n).toBe(1)
    })

    it('resolves the track cover to a set override, then back to the album on remove', () => {
      const artist = insertArtist('Artist')
      const album = insertAlbum('Album', artist, 2001)
      const track = insertTrack('a.flac', { title: 'Song', artistId: artist, albumId: album })
      store.setAlbumArtwork(album, ALBUM_HASH)

      expect(coverHashOf(track)).toBe(ALBUM_HASH)

      store.setArtworkOverride(track, HASH_B, 'image/png', NOW)
      expect(coverHashOf(track)).toBe(HASH_B)

      store.removeArtworkOverride(track)
      expect(coverHashOf(track)).toBe(ALBUM_HASH)
    })

    it('resolves a cleared cover to no art, over the album that has some', () => {
      const artist = insertArtist('Artist')
      const album = insertAlbum('Album', artist, 2001)
      const track = insertTrack('a.flac', { title: 'Song', artistId: artist, albumId: album })
      store.setAlbumArtwork(album, ALBUM_HASH)

      store.clearArtworkOverride(track, NOW)

      // The 'missing' sentinel from `artworkUrl(null)` — the cover is blank now,
      // not the album's own art.
      expect(coverHashOf(track)).toBe('missing')
    })

    it('re-choosing a cover replaces the hash in place', () => {
      const track = insertTrack('a.flac', { title: 'Song' })
      store.setArtworkOverride(track, HASH_A, 'image/jpeg', NOW)
      store.setArtworkOverride(track, HASH_B, 'image/png', NOW + 1)

      expect(store.getArtworkOverride(track)).toEqual({ imageHash: HASH_B, mime: 'image/png' })
      const rows = opened.db
        .prepare('SELECT COUNT(*) AS n FROM artwork_overrides WHERE track_id = ?')
        .get(track) as { n: number }
      expect(rows.n).toBe(1)
    })

    it('reports only set hashes as referenced — a clear releases its bytes', () => {
      const t1 = insertTrack('a.flac', { title: 'One' })
      const t2 = insertTrack('b.flac', { title: 'Two' })
      const t3 = insertTrack('c.flac', { title: 'Three' })
      store.setArtworkOverride(t1, HASH_A, 'image/jpeg', NOW)
      store.setArtworkOverride(t2, HASH_A, 'image/jpeg', NOW) // shared album cover, one hash
      store.clearArtworkOverride(t3, NOW)

      expect(store.listReferencedOverrideImageHashes()).toEqual(new Set([HASH_A]))
    })

    it('lists reconcile targets with rejoined absolute paths and no stored abs path', () => {
      const track = insertTrack('Album/01.flac', { title: 'Song' })
      store.setArtworkOverride(track, HASH_A, 'image/jpeg', NOW)

      const targets = store.listArtworkOverrideTargets()
      expect(targets).toHaveLength(1)
      expect(targets[0]).toMatchObject({ trackId: track, imageHash: HASH_A })
      // Rejoined from (root path, rel_path) with this platform's separator.
      expect(targets[0].absPath).toBe(toAbsPath('/synthetic', 'Album/01.flac'))
    })

    it('marks an artwork-only track modified and pending until the cover is retired', () => {
      const track = insertTrack('a.flac', { title: 'Song' })
      expect(trackById(track).modified).toBe(false)

      store.setArtworkOverride(track, HASH_A, 'image/jpeg', NOW)
      expect(trackById(track).modified).toBe(true)
      expect(store.pendingWritebackTrackIds()).toContain(track)

      store.retireWrittenOverrides(track, ['artwork'], NOW)
      expect(store.getArtworkOverride(track)).toBeNull()
      expect(trackById(track).modified).toBe(false)
      expect(store.pendingWritebackTrackIds()).not.toContain(track)
    })

    it('folds a shared cover and a mixed compilation in the editor prefill', () => {
      const artist = insertArtist('Artist')
      const album = insertAlbum('Album', artist, 2001)
      const t1 = insertTrack('a.flac', { title: 'One', artistId: artist, albumId: album })
      const t2 = insertTrack('b.flac', { title: 'Two', artistId: artist, albumId: album })
      store.setAlbumArtwork(album, ALBUM_HASH)

      const same = store.overrideEditState([t1, t2])
      expect(same.artwork).toMatchObject({
        mixed: false,
        overridden: false,
        value: { present: true, hash: ALBUM_HASH, mime: null }
      })

      store.setArtworkOverride(t1, HASH_A, 'image/jpeg', NOW)
      const mixed = store.overrideEditState([t1, t2])
      expect(mixed.artwork.mixed).toBe(true)
      expect(mixed.artwork.overridden).toBe(true)
      expect(mixed.artwork.value).toBeNull()
    })
  })

  /**
   * Album artist — **W16-14**, Decision E (grouped tier).
   *
   * A compilation ripped without an album-artist frame shatters into one album
   * per performer, because the scanner keys the album on the performer when the
   * frame is absent. Driven through the real scan upsert so the shattered state
   * is the one a live library actually has.
   */
  describe('album artist', () => {
    const PERFORMERS = ['Ann', 'Bob', 'Cat'] as const

    function scan(rel: string, over: Partial<TrackTags>): number {
      store.writeTracks(
        rootId,
        [
          {
            file: { absPath: `/synthetic/${rel}`, relPath: rel, mtime: 1, size: 1 },
            tags: fileTags(over)
          }
        ],
        NOW
      )
      return (
        opened.db.prepare('SELECT id FROM tracks WHERE rel_path = ?').get(rel) as { id: number }
      ).id
    }

    /** The shattered compilation: three tracks, three performers, no ALBUMARTIST. */
    function scanCompilation(extra: Partial<TrackTags> = {}): number[] {
      return PERFORMERS.map((artist, i) =>
        scan(`${i + 1}.flac`, {
          title: `Song ${i + 1}`,
          artist,
          album: 'Hits',
          year: 1999,
          trackNo: i + 1,
          ...extra
        })
      )
    }

    function albums() {
      return store.listAlbums({ offset: 0, limit: 100 }).albums
    }
    function artistNames(): string[] {
      return store.listArtists({ offset: 0, limit: 100 }).artists.map((a) => a.name)
    }
    function overrideCount(): number {
      return (opened.db.prepare('SELECT COUNT(*) AS n FROM track_overrides').get() as { n: number })
        .n
    }

    it('folds a shattered compilation into one album under the set album artist', () => {
      const tracks = scanCompilation()
      expect(albums()).toHaveLength(3)

      store.setOverrides(tracks, { albumArtist: 'Various Artists' }, NOW)

      expect(albums()).toEqual([
        expect.objectContaining({ title: 'Hits', albumArtist: 'Various Artists', trackCount: 3 })
      ])
      expect(artistNames()).toEqual(['Various Artists'])
      for (const track of tracks) {
        expect(trackById(track)).toMatchObject({ album: 'Hits', year: 1999, modified: true })
      }
      // The performers are still the tracks' artists — only the grouping moved.
      expect(tracks.map((t) => trackById(t).artist)).toEqual([...PERFORMERS])
      expect(store.overrideEditState(tracks).albumArtist).toMatchObject({
        value: 'Various Artists',
        mixed: false,
        overridden: true
      })
    })

    it('shows the shattered batch as mixed in the editor prefill', () => {
      const tracks = scanCompilation()
      expect(store.overrideEditState(tracks).albumArtist).toMatchObject({
        value: null,
        mixed: true,
        overridden: false
      })
    })

    it('carries the cover onto the album row the compilation folds into', () => {
      const tracks = scanCompilation()
      const firstAlbum = (
        opened.db.prepare('SELECT album_id AS id FROM tracks WHERE id = ?').get(tracks[0]) as {
          id: number
        }
      ).id
      store.setAlbumArtwork(firstAlbum, 'a'.repeat(64))

      store.setOverrides(tracks, { albumArtist: 'Various Artists' }, NOW)

      expect(store.overrideEditState(tracks).artwork.value).toMatchObject({
        present: true,
        hash: 'a'.repeat(64)
      })
    })

    it('reverts to the shattered state, reusing the original album rows', () => {
      const tracks = scanCompilation()
      const before = albums()

      store.setOverrides(tracks, { albumArtist: 'Various Artists' }, NOW)
      store.revertOverrides(
        tracks.map((trackId, i) => ({
          trackId,
          file: fileTags({
            title: `Song ${i + 1}`,
            artist: PERFORMERS[i],
            album: 'Hits',
            year: 1999
          })
        })),
        ['albumArtist'],
        NOW
      )

      expect(albums()).toEqual(before)
      expect(artistNames()).toEqual([...PERFORMERS])
      expect(overrideCount()).toBe(0)
    })

    it('an empty album artist falls back to the performer, as the scanner does', () => {
      const [track] = [scan('a.flac', { artist: 'Ann', album: 'Solo', albumArtist: 'Label' })]
      expect(albums()[0].albumArtist).toBe('Label')

      store.setOverrides([track], { albumArtist: '' }, NOW)

      expect(albums()).toEqual([expect.objectContaining({ title: 'Solo', albumArtist: 'Ann' })])
      expect(artistNames()).toEqual(['Ann'])
    })

    it('an album edit honours a pending album-artist correction', () => {
      const tracks = scanCompilation()
      store.setOverrides(tracks, { albumArtist: 'Various Artists' }, NOW)
      store.setOverrides(tracks, { album: 'Greatest Hits' }, NOW)

      expect(albums()).toEqual([
        expect.objectContaining({ title: 'Greatest Hits', albumArtist: 'Various Artists' })
      ])
    })

    it('an album-artist edit honours a pending album correction', () => {
      const tracks = scanCompilation()
      store.setOverrides(tracks, { album: 'Greatest Hits' }, NOW)
      store.setOverrides(tracks, { albumArtist: 'Various Artists' }, NOW)

      expect(albums()).toEqual([
        expect.objectContaining({ title: 'Greatest Hits', albumArtist: 'Various Artists' })
      ])
    })

    it('reverting the album keeps a standing album-artist correction', () => {
      const tracks = scanCompilation()
      store.setOverrides(tracks, { album: 'Greatest Hits', albumArtist: 'Various Artists' }, NOW)
      store.revertOverrides(
        tracks.map((trackId, i) => ({
          trackId,
          file: fileTags({ artist: PERFORMERS[i], album: 'Hits', year: 1999 })
        })),
        ['album'],
        NOW
      )

      expect(albums()).toEqual([
        expect.objectContaining({ title: 'Hits', albumArtist: 'Various Artists', trackCount: 3 })
      ])
    })

    it('records an album artist on a track with no album, applying it once one is set', () => {
      const track = scan('a.flac', { artist: 'Ann' })
      store.setOverrides([track], { albumArtist: 'Various Artists' }, NOW)
      expect(albums()).toHaveLength(0)

      store.setOverrides([track], { album: 'Hits' }, NOW)
      expect(albums()).toEqual([
        expect.objectContaining({ title: 'Hits', albumArtist: 'Various Artists' })
      ])
    })

    it('keeps a pending album artist across a re-scan, and retires it once the file holds it', () => {
      const tracks = scanCompilation()
      store.setOverrides(tracks, { albumArtist: 'Various Artists' }, NOW)

      // A re-scan of the still-unflushed files re-materialises the correction.
      scanCompilation()
      expect(albums()).toEqual([expect.objectContaining({ albumArtist: 'Various Artists' })])
      expect(overrideCount()).toBe(3)

      // The flush wrote ALBUMARTIST; the next re-scan retires every override.
      scanCompilation({ albumArtist: 'Various Artists' })
      expect(overrideCount()).toBe(0)
      expect(albums()).toEqual([
        expect.objectContaining({ title: 'Hits', albumArtist: 'Various Artists', trackCount: 3 })
      ])
    })

    it('retires the column after a flush wrote it', () => {
      const tracks = scanCompilation()
      store.setOverrides(tracks, { albumArtist: 'Various Artists' }, NOW)
      for (const track of tracks) store.retireWrittenOverrides(track, ['albumArtist'], NOW)

      expect(overrideCount()).toBe(0)
      expect(store.pendingWritebackTrackIds()).toEqual([])
      expect(albums()).toHaveLength(1)
    })
  })
})
