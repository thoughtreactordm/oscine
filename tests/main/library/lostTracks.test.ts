import type Database from 'better-sqlite3'
import {
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../../../src/main/db'
import { PlayHistoryStore } from '../../../src/main/history/store'
import { NOT_SET_ASIDE, SET_ASIDE_TABLES } from '../../../src/main/library/lostTracks'
import type { MetadataReader, TrackTags } from '../../../src/main/library/metadata'
import { reconcilePaths, scanRoot } from '../../../src/main/library/scanner'
import { LibraryStore } from '../../../src/main/library/store'

/**
 * Losing a file must not lose what was attached to it, driven through the real
 * scan over real files. The bytes are the identity here as they are on a disk:
 * `song('a')` is one recording wherever it is put, told apart by its length.
 */

let dir: string
let musicDir: string
let db: Database.Database
let store: LibraryStore
let rootId: number
let tagsBySong: Record<string, Partial<TrackTags>>

const HOUR = 60 * 60 * 1000

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oscine-lost-'))
  musicDir = join(dir, 'music')
  mkdirSync(musicDir)
  db = openDatabase(join(dir, 'library.db')).db
  store = new LibraryStore(db)
  rootId = addRoot(musicDir)
  tagsBySong = {}
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
  vi.restoreAllMocks()
})

function addRoot(path: string): number {
  return Number(
    db.prepare("INSERT INTO roots (label, path, added_at) VALUES ('Music', ?, 1)").run(path)
      .lastInsertRowid
  )
}

/** Writes a song at a path. Its name in the file is what the reader below goes by. */
function song(relPath: string, name: string, root = musicDir): void {
  const abs = join(root, relPath)
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, `${name}:${'x'.repeat(name.charCodeAt(0))}`)
}

function move(from: string, to: string): void {
  mkdirSync(dirname(join(musicDir, to)), { recursive: true })
  renameSync(join(musicDir, from), join(musicDir, to))
}

/** Each song a length of its own, from its name; everything else as `tagsBySong` says. */
const readMetadata: MetadataReader = async (absPath) => {
  const { readFile } = await import('node:fs/promises')
  const name = (await readFile(absPath, 'utf8')).split(':')[0]
  const seconds = [...name].reduce((sum, char) => sum * 31 + char.charCodeAt(0), 7) % 5_000
  return {
    title: name,
    artist: 'Artist',
    album: 'Album',
    albumArtist: null,
    trackNo: 1,
    discNo: null,
    year: null,
    durationMs: 100_000 + seconds * 37,
    codec: 'flac',
    sampleRate: 44100,
    channels: 2,
    bitDepth: 16,
    genre: null,
    replayGain: null,
    lyrics: null,
    ...tagsBySong[name]
  }
}

function scan(id = rootId, path = musicDir, incremental = false) {
  return scanRoot(store, { id, path }, { readMetadata, incremental })
}

function idOf(relPath: string): number {
  const row = db.prepare('SELECT id FROM tracks WHERE rel_path = ?').get(relPath) as
    { id: number } | undefined
  if (row === undefined) throw new Error(`no track at ${relPath}`)
  return row.id
}

function paths(): string[] {
  const rows = db.prepare('SELECT rel_path AS p FROM tracks ORDER BY rel_path').all()
  return (rows as Array<{ p: string }>).map((row) => row.p)
}

function newPlaylist(createdAt = 5): number {
  return Number(
    db
      .prepare(
        "INSERT INTO playlists (name, position, created_at, updated_at) VALUES ('Mix', 1, ?, 1)"
      )
      .run(createdAt).lastInsertRowid
  )
}

function favorite(relPath: string): void {
  db.prepare('INSERT INTO track_favorites (track_id, favorited_at) VALUES (?, 77)').run(
    idOf(relPath)
  )
}

function favorites(): string[] {
  const rows = db
    .prepare('SELECT t.rel_path AS p FROM track_favorites f JOIN tracks t ON t.id = f.track_id')
    .all()
  return (rows as Array<{ p: string }>).map((row) => row.p).sort()
}

function setAside(): number {
  return (db.prepare('SELECT count(*) AS n FROM lost_tracks').get() as { n: number }).n
}

/** One of everything that can hang off a track. */
function attachEverything(relPath: string, playlistId: number): void {
  const id = idOf(relPath)
  favorite(relPath)
  store.setOverrides([id], { title: 'Right title', year: 1971 }, 10)
  db.prepare('UPDATE tracks SET play_count = 4, last_played_at = 90, rating = 5 WHERE id = ?').run(
    id
  )
  db.prepare(
    `UPDATE tracks SET rg_track_gain = -6, rg_track_peak = 0.9, rg_source = 'computed' WHERE id = ?`
  ).run(id)
  db.exec(`
    INSERT INTO tags (key, label, created_at) VALUES ('late night', 'Late Night', 1);
    INSERT INTO track_tags SELECT ${id}, id, 'user', 2 FROM tags;
    INSERT INTO track_tag_overrides VALUES (${id}, 'composer', 'Someone', 3);
    INSERT INTO artwork_overrides VALUES (${id}, 'cafe', 'image/png', 4);
    INSERT INTO playlist_entries (playlist_id, track_id, position) VALUES (${playlistId}, ${id}, 2.5);
    INSERT INTO playlist_exclusions VALUES (${playlistId}, ${id}, 'operator', 6);
    INSERT INTO play_history (track_id, played_at) VALUES (${id}, 90);
    INSERT INTO listens (track_id, started_at, ms_listened, title) VALUES (${id}, 80, 1000, 'a');
    INSERT INTO settings VALUES ('audio.crossfadeMs', 'track', ${id}, '8000', 1, 7);
  `)
}

/** Everything {@link attachEverything} put there, read back for whichever row is at a path. */
function attached(relPath: string): unknown {
  const id = idOf(relPath)
  const all = (sql: string) => db.prepare(sql).all(id)
  return {
    track: all(
      `SELECT t.title, t.play_count, t.last_played_at, t.rating, t.rg_track_gain, t.rg_source,
              al.year FROM tracks t LEFT JOIN albums al ON al.id = t.album_id WHERE t.id = ?`
    ),
    favorite: all('SELECT favorited_at FROM track_favorites WHERE track_id = ?'),
    corrections: all('SELECT title, year FROM track_overrides WHERE track_id = ?'),
    tagCorrections: all('SELECT field, value FROM track_tag_overrides WHERE track_id = ?'),
    cover: all('SELECT image_hash, mime FROM artwork_overrides WHERE track_id = ?'),
    tags: all(
      'SELECT t.label, tt.source FROM track_tags tt JOIN tags t ON t.id = tt.tag_id WHERE tt.track_id = ?'
    ),
    entries: all('SELECT playlist_id, position FROM playlist_entries WHERE track_id = ?'),
    exclusions: all('SELECT playlist_id, source FROM playlist_exclusions WHERE track_id = ?'),
    plays: all('SELECT id, played_at FROM play_history WHERE track_id = ?'),
    listens: all('SELECT id, started_at FROM listens WHERE track_id = ?'),
    settings: all(
      "SELECT key, value FROM settings WHERE scope_kind = 'track' AND scope_id = ? ORDER BY key"
    )
  }
}

describe('what is set aside', () => {
  it('covers every table that names a track', () => {
    const tables = db
      .prepare(
        `SELECT DISTINCT m.name FROM sqlite_master m, pragma_foreign_key_list(m.name) f
         WHERE m.type = 'table' AND f."table" = 'tracks'`
      )
      .all() as Array<{ name: string }>

    // A new one has to be put on one side or the other, or a renamed file
    // silently loses whatever it holds.
    expect(tables.map((table) => table.name).sort()).toEqual(
      [...SET_ASIDE_TABLES, ...Object.keys(NOT_SET_ASIDE)].sort()
    )
  })

  it('is nothing for a track with nothing attached', async () => {
    song('a.flac', 'a')
    song('b.flac', 'b')
    await scan()
    rmSync(join(musicDir, 'a.flac'))
    await scan()

    expect(paths()).toEqual(['b.flac'])
    expect(setAside()).toBe(0)
  })
})

describe('a file that moved', () => {
  it('keeps everything when its folder is renamed', async () => {
    song('Old/a.flac', 'a')
    song('Old/b.flac', 'b')
    await scan()
    attachEverything('Old/a.flac', newPlaylist())
    const before = attached('Old/a.flac')

    renameSync(join(musicDir, 'Old'), join(musicDir, 'New'))
    await scan()

    expect(paths()).toEqual(['New/a.flac', 'New/b.flac'])
    expect(attached('New/a.flac')).toEqual(before)
    expect(setAside()).toBe(0)
  })

  it('keeps everything when the watcher reports the rename', async () => {
    song('a.flac', 'a')
    song('stays.flac', 's')
    await scan()
    attachEverything('a.flac', newPlaylist())
    const before = attached('a.flac')

    move('a.flac', 'Sorted/01 a.flac')
    await reconcilePaths(
      store,
      { id: rootId, path: musicDir },
      [join(musicDir, 'a.flac'), join(musicDir, 'Sorted')],
      { readMetadata }
    )

    expect(attached('Sorted/01 a.flac')).toEqual(before)
  })

  it('is found by its audio when a tagger renames and rewrites it at once', async () => {
    for (const name of ['a', 'b', 'c']) song(`${name}.flac`, name)
    await scan()
    favorite('b.flac')

    // Other bytes, other names, other titles, same three recordings.
    for (const [from, to] of [
      ['a', 'New/01 First.flac'],
      ['b', 'New/02 Second.flac'],
      ['c', 'New/03 Third.flac']
    ]) {
      move(`${from}.flac`, to)
      writeFileSync(join(musicDir, to), `${from}:rewritten`)
      tagsBySong[from] = { title: to }
    }
    await scan()

    expect(favorites()).toEqual(['New/02 Second.flac'])
  })

  it('is not found by its audio alone', async () => {
    // Lengths come in steps, and this many songs a library over share one.
    tagsBySong = {
      old: { title: 'Goodbye', durationMs: 214_013, trackNo: 5 },
      new: { title: 'Sunrise', durationMs: 214_013, trackNo: 5 }
    }
    song('Old/05 Goodbye.flac', 'old')
    song('stays.flac', 's')
    await scan()
    favorite('Old/05 Goodbye.flac')
    store.setOverrides([idOf('Old/05 Goodbye.flac')], { title: 'Goodbye (live)' }, 10)

    rmSync(join(musicDir, 'Old'), { recursive: true })
    song('New/05 Sunrise.flac', 'new')
    await scan()

    expect(favorites()).toEqual([])
    expect(attached('New/05 Sunrise.flac')).toMatchObject({ corrections: [] })
    expect(setAside()).toBe(1)
  })

  it('is not found by its size and length, which for a WAV say the same thing', async () => {
    tagsBySong = {
      one: { durationMs: 200_000, codec: 'pcm' },
      two: { durationMs: 200_000, codec: 'pcm' }
    }
    song('X/one.wav', 'one')
    song('stays.flac', 's')
    await scan()
    favorite('X/one.wav')
    rmSync(join(musicDir, 'X'), { recursive: true })
    await scan()

    song('Y/two.wav', 'two')
    writeFileSync(join(musicDir, 'Y/two.wav'), `two:${'x'.repeat('one'.charCodeAt(0))}`)
    await scan()

    expect(favorites()).toEqual([])
  })

  it('goes with it to another library folder', async () => {
    const otherDir = join(dir, 'other')
    mkdirSync(otherDir)
    const other = addRoot(otherDir)
    song('a.flac', 'a')
    song('b.flac', 'b')
    song('c.flac', 'c', otherDir)
    await scan()
    await scan(other, otherDir)
    favorite('a.flac')

    renameSync(join(musicDir, 'a.flac'), join(otherDir, 'a.flac'))
    await scan(other, otherDir)
    await scan()

    expect(favorites()).toEqual(['a.flac'])
    expect(db.prepare('SELECT root_id FROM tracks WHERE rel_path = ?').get('a.flac')).toEqual({
      root_id: other
    })
  })

  it('tells copies of one file apart by where they were', async () => {
    const at = new Date('2024-01-01T00:00:00Z')
    for (const album of ['Best Of', 'Debut']) {
      song(`Old/${album}/a.flac`, 'a')
      utimesSync(join(musicDir, `Old/${album}/a.flac`), at, at)
    }
    song('stays.flac', 's')
    await scan()
    favorite('Old/Debut/a.flac')

    renameSync(join(musicDir, 'Old'), join(musicDir, 'New'))
    await scan()

    expect(favorites()).toEqual(['New/Debut/a.flac'])
  })

  it('lets an agent’s change to it still be undone', async () => {
    song('a.flac', 'a')
    await scan()
    db.exec(`
      INSERT INTO agent_changesets (origin, started_at) VALUES ('session', 1);
      INSERT INTO agent_changes
        (changeset_id, entity_kind, entity_id, field, before_json, after_json, recorded_at)
      VALUES (1, 'override', ${idOf('a.flac')}, 'title', 'null', '"AGENT"', 1);
    `)
    store.setOverrides([idOf('a.flac')], { title: 'AGENT' }, 10)
    const change = () => db.prepare('SELECT entity_id FROM agent_changes').pluck().get() as number

    move('a.flac', 'moved.flac')
    song('other.flac', 'o')
    await scan()
    expect(change()).toBe(idOf('moved.flac'))

    // Away, it names no track at all, least of all the next to get the id.
    rmSync(join(musicDir, 'moved.flac'))
    await scan()
    expect(change()).toBeLessThan(0)
    song('moved.flac', 'a')
    await scan()
    expect(change()).toBe(idOf('moved.flac'))
  })

  it('takes the artist and album with it', async () => {
    song('a.flac', 'a')
    song('b.flac', 'b')
    await scan()
    store.setOverrides([idOf('a.flac')], { artist: 'Right Artist', album: 'Right Album' }, 10)

    move('a.flac', 'moved.flac')
    await scan()

    expect(
      db
        .prepare(
          `SELECT ar.name AS artist, al.title AS album FROM tracks t
           JOIN artists ar ON ar.id = t.artist_id JOIN albums al ON al.id = t.album_id
           WHERE t.rel_path = 'moved.flac'`
        )
        .get()
    ).toEqual({ artist: 'Right Artist', album: 'Right Album' })
  })
})

describe('a link inside the library folder', () => {
  it('takes nothing from the folder it leads to', async () => {
    song('Zeppelin/a.flac', 'a')
    song('stays.flac', 's')
    await scan()
    favorite('Zeppelin/a.flac')
    const id = idOf('Zeppelin/a.flac')

    const link = join(musicDir, 'Best')
    symlinkSync(join(musicDir, 'Zeppelin'), link, 'junction')
    await reconcilePaths(store, { id: rootId, path: musicDir }, [link], { readMetadata })
    await scan()

    expect(paths()).toEqual(['Zeppelin/a.flac', 'stays.flac'])
    expect(favorites()).toEqual(['Zeppelin/a.flac'])
    expect(idOf('Zeppelin/a.flac')).toBe(id)
  })

  it('hands back what an earlier version filed under it', async () => {
    song('Zeppelin/a.flac', 'a')
    song('stays.flac', 's')
    symlinkSync(join(musicDir, 'Zeppelin'), join(musicDir, 'Best'), 'junction')
    await scan()
    favorite('Zeppelin/a.flac')
    db.exec("UPDATE tracks SET rel_path = 'Best/a.flac' WHERE rel_path = 'Zeppelin/a.flac'")
    db.exec('UPDATE tracks SET indexed_at = indexed_at - 1000')
    await scan()

    expect(paths()).toEqual(['Zeppelin/a.flac', 'stays.flac'])
    expect(favorites()).toEqual(['Zeppelin/a.flac'])
  })
})

describe('a file that comes back', () => {
  async function losing(relPath: string, name: string): Promise<unknown> {
    song(relPath, name)
    song('stays.flac', 's')
    await scan()
    attachEverything(relPath, newPlaylist())
    const before = attached(relPath)
    rmSync(join(musicDir, relPath))
    await scan()
    expect(paths()).toEqual(['stays.flac'])
    expect(setAside()).toBe(1)
    return before
  }

  it('gets everything back in the same place', async () => {
    const before = await losing('usb/a.flac', 'a')
    song('usb/a.flac', 'a')
    await scan()

    expect(attached('usb/a.flac')).toEqual(before)
    expect(setAside()).toBe(0)
  })

  it('gets everything back in another place', async () => {
    const before = await losing('usb/a.flac', 'a')
    song('Elsewhere/renamed.flac', 'a')
    await scan()

    expect(attached('Elsewhere/renamed.flac')).toEqual(before)
  })

  it('keeps what was done to it since, and adds nothing twice', async () => {
    await losing('a.flac', 'a')
    // Back, but unrecognisable at first; then used, then recognised by a rescan.
    tagsBySong.a = { title: 'Other' }
    song('back.flac', 'a')
    writeFileSync(join(musicDir, 'back.flac'), 'a:zz')
    await scan()
    const id = idOf('back.flac')
    db.prepare('UPDATE tracks SET play_count = 1, last_played_at = 500 WHERE id = ?').run(id)
    const playlistId = (db.prepare('SELECT id FROM playlists').get() as { id: number }).id
    db.prepare(
      'INSERT INTO playlist_entries (playlist_id, track_id, position) VALUES (?, ?, 9)'
    ).run(playlistId, id)
    store.setOverrides([id], { title: 'Newer title' }, 20)

    delete tagsBySong.a
    move('back.flac', 'a.flac')
    await scan()

    const now = attached('a.flac') as Record<string, Array<Record<string, unknown>>>
    expect(now.track[0]).toMatchObject({ play_count: 5, last_played_at: 500, title: 'Newer title' })
    expect(now.entries).toHaveLength(1)
    expect(now.favorite).toHaveLength(1)
  })

  it('takes its own place over a copy that is read before it', async () => {
    song('Al/song.flac', 'a')
    song('Mix/song.flac', 'a')
    song('stays.flac', 's')
    await scan()
    favorite('Mix/song.flac')
    for (const folder of ['Al', 'Mix']) rmSync(join(musicDir, folder), { recursive: true })
    await scan()

    song('Al/song.flac', 'a')
    song('Mix/song.flac', 'a')
    await scan()

    expect(favorites()).toEqual(['Mix/song.flac'])
  })

  it('comes back as a block into a playlist that was edited meanwhile', async () => {
    const names = ['a1', 'a2', 'b1', 'b2', 'b3', 'z1', 'c1', 'c2', 'c3']
    for (const name of names) song(`${name[0]}/${name}.flac`, name)
    await scan()
    const playlistId = newPlaylist()
    const add = db.prepare(
      'INSERT INTO playlist_entries (playlist_id, track_id, position) VALUES (?, ?, ?)'
    )
    const idFor = (name: string) => idOf(`${name[0]}/${name}.flac`)
    names.slice(0, 6).forEach((name, index) => add.run(playlistId, idFor(name), index + 1))
    const listed = () =>
      db
        .prepare(
          `SELECT t.title FROM playlist_entries e JOIN tracks t ON t.id = e.track_id
           WHERE e.playlist_id = ? ORDER BY e.position, e.id`
        )
        .pluck()
        .all(playlistId)

    renameSync(join(musicDir, 'b'), join(dir, 'b'))
    await scan()
    // Three more on the end, and everything renumbered from 1.
    ;['c1', 'c2', 'c3'].forEach((name, index) => add.run(playlistId, idFor(name), 7 + index))
    db.exec(`
      UPDATE playlist_entries SET position = r.rank FROM (
        SELECT id, row_number() OVER (ORDER BY position) AS rank FROM playlist_entries
      ) r WHERE r.id = playlist_entries.id;
      UPDATE playlists SET updated_at = 99;
    `)
    renameSync(join(dir, 'b'), join(musicDir, 'b'))
    await scan()

    expect(listed()).toEqual(['a1', 'a2', 'b1', 'b2', 'b3', 'z1', 'c1', 'c2', 'c3'])
  })

  it('does not go into a new playlist that was given a deleted one’s id', async () => {
    await losing('a.flac', 'a')
    db.exec('DELETE FROM playlists')
    const next = newPlaylist(6)
    song('a.flac', 'a')
    await scan()

    const { entries, exclusions } = attached('a.flac') as Record<string, unknown[]>
    expect(entries).toEqual([])
    expect(exclusions).toEqual([])
    expect(next).toBe(1)
  })

  it('is forgotten with its library folder, which is the way to ask for that', async () => {
    await losing('a.flac', 'a')
    store.removeRoot(rootId)
    expect(setAside()).toBe(0)
  })

  it('does not bring back plays from a history that was cleared', async () => {
    await losing('a.flac', 'a')
    new PlayHistoryStore(db).clear()
    song('a.flac', 'a')
    await scan()

    expect((attached('a.flac') as { plays: unknown[] }).plays).toEqual([])
  })

  it('keeps the chosen cover from being swept while it is away', async () => {
    await losing('a.flac', 'a')
    expect([...store.listReferencedArtworkHashes()]).toContain('cafe')
    expect([...store.listReferencedOverrideImageHashes()]).toContain('cafe')
  })
})

describe('a different song', () => {
  it('does not inherit from the one whose name it was given', async () => {
    song('01.flac', 'a')
    song('b.flac', 'b')
    await scan()
    favorite('01.flac')
    rmSync(join(musicDir, '01.flac'))
    await scan()

    tagsBySong.zebra = { durationMs: 1_000 }
    song('01.flac', 'zebra')
    await scan()

    expect(favorites()).toEqual([])
    expect(setAside()).toBe(1)
  })

  it('does not inherit from one that merely has the same length', async () => {
    tagsBySong = { a: { durationMs: 200_000 }, b: { durationMs: 200_000, trackNo: 2 } }
    song('a.flac', 'a')
    song('stays.flac', 's')
    await scan()
    favorite('a.flac')
    rmSync(join(musicDir, 'a.flac'))
    await scan()

    song('b.flac', 'b')
    await scan()

    expect(favorites()).toEqual([])
  })

  it('does not inherit when two new files could equally be the old one', async () => {
    tagsBySong = {
      a: { durationMs: 200_000 },
      b: { durationMs: 200_000 },
      c: { durationMs: 200_000 }
    }
    song('a.flac', 'a')
    song('stays.flac', 's')
    await scan()
    favorite('a.flac')
    rmSync(join(musicDir, 'a.flac'))
    song('b.flac', 'b')
    song('c.flac', 'c')
    await scan()

    expect(favorites()).toEqual([])
    expect(setAside()).toBe(1)
  })

  it('does not inherit from a file deleted long after it arrived', async () => {
    song('a.flac', 'a')
    song('copy/a.flac', 'a')
    await scan()
    db.prepare('UPDATE tracks SET indexed_at = indexed_at - ?').run(48 * HOUR)
    favorite('a.flac')
    rmSync(join(musicDir, 'a.flac'))
    await scan()

    // The copy was a track of its own all along.
    expect(favorites()).toEqual([])
    expect(setAside()).toBe(1)
  })
})
