import type Database from 'better-sqlite3'
import { basename, dirname } from 'node:path/posix'
import { fileStem } from './walk'

/**
 * Keeps what the operator attached to a track from going with its file.
 *
 * A track is identified by where its file is, so a renamed folder reads as one
 * set of files deleted and another added, and every favorite, playlist entry,
 * play and correction would go with the first. The scan therefore sets those
 * aside before it deletes a row, and they are attached again to the file that
 * turns out to be the same one: in the same scan for a rename, or years later
 * for a drive that was put away.
 *
 * Recognising the file is a judgement, made by {@link likeness} and
 * {@link movedFolders}. Being wrong would put one song's favorite and
 * corrections on another, so anything short of clear is left alone. What is not
 * claimed stays set aside, and costs a row.
 *
 * It is made once, when a scan has seen every file it is going to see
 * ({@link LostTracks.settle}). Made file by file, a copy that happened to be
 * read first would take what belongs to the one read after it.
 */

/** How long before a loss a file may have arrived and still be the same one, moved. */
const MOVE_WINDOW_MS = 24 * 60 * 60 * 1000

/** Two encodings of one recording, or a retagged file, differ by no more than this. */
const SAME_LENGTH_MS = 2_000

/**
 * Codecs whose size depends on what is played. Uncompressed audio takes the same
 * room for any song of a length, and so can an MP3 at a constant rate.
 */
const SIZE_TELLS = /flac|alac|vorbis|opus|aac/i

/** How many tracks of a folder have to match, in length and number, to recognise it. */
const FOLDER_MATCHES = 3

/** What a file is recognised by, on either side of the move. */
interface Traits {
  rootId: number
  relPath: string
  size: number
  mtime: number
  durationMs: number | null
  codec: string | null
  sampleRate: number | null
  channels: number | null
  trackNo: number | null
  title: string | null
}

interface LostRow extends Traits {
  id: number
  data: string
}

interface TrackRow extends Traits {
  id: number
  indexedAt: number
}

/** A `track_overrides` row by column name. */
type Corrections = Record<string, string | number | null>

/** A place in a playlist, by its number and by what stood in front of it. */
interface LostEntry {
  playlistId: number
  playlistCreatedAt: number
  /** Says whether the playlist was edited since, which makes `position` stale. */
  playlistUpdatedAt: number
  position: number
  /** The nearest entry before it whose track was still there, or `null` at the top. */
  afterEntryId: number | null
}

interface RestoredEntry extends LostEntry {
  id: number
}

interface TrackDetail extends TrackRow {
  playCount: number
  lastPlayedAt: number | null
  rating: number | null
  rgSource: string | null
  rgTrackGain: number | null
  rgTrackPeak: number | null
  rgAlbumGain: number | null
  rgAlbumPeak: number | null
}

/** The JSON half of a `lost_tracks` row. */
interface LostTrackData {
  /** The id the track had, which the agent journal still knows it by. */
  trackId: number
  indexedAt: number
  playCount: number
  lastPlayedAt: number | null
  rating: number | null
  /** A measurement Oscine took itself. A file's own tags are read again. */
  gain: {
    trackGain: number | null
    trackPeak: number | null
    albumGain: number | null
    albumPeak: number | null
  } | null
  favoritedAt: number | null
  corrections: Corrections | null
  tagCorrections: Array<{ field: string; value: string; updatedAt: number }>
  cover: { imageHash: string | null; mime: string | null; createdAt: number } | null
  tags: Array<{ key: string; label: string; source: string; createdAt: number }>
  entries: LostEntry[]
  exclusions: Array<{
    playlistId: number
    playlistCreatedAt: number
    source: string
    createdAt: number
  }>
  plays: Array<{ id: number; playedAt: number }>
  listens: Array<{ id: number; startedAt: number }>
  settings: Array<{ key: string; value: string; version: number; updatedAt: number }>
}

/** The tables with a row per track that is not set aside, and why. The test reads both. */
export const NOT_SET_ASIDE: Readonly<Record<string, string>> = {
  track_genres: 'read from the file again',
  replaygain_job_items: 'progress of one measuring run, not a result'
}

/** The tables whose rows for a track are set aside and attached again. */
export const SET_ASIDE_TABLES: readonly string[] = [
  'track_favorites',
  'track_overrides',
  'track_tag_overrides',
  'artwork_overrides',
  'track_tags',
  'playlist_entries',
  'playlist_exclusions',
  'play_history',
  'listens'
]

/** The agent journal's kinds of change that name a track. */
const TRACK_CHANGES = "('override', 'tagOverride', 'tags')"

const TRAITS = `rel_path AS relPath, root_id AS rootId, size, mtime, duration_ms AS durationMs,
  codec, sample_rate AS sampleRate, channels, track_no AS trackNo, title`

/** Clears the plays set aside along with the trail, so that a cleared one stays clear. */
export const FORGET_LOST_PLAYS_SQL =
  "UPDATE lost_tracks SET data = json_set(data, '$.plays', json('[]'))"

export class LostTracks {
  private readonly statements
  /**
   * When the files that claimed something this session arrived. Their rows say
   * when the lost track did, which hides that they may be a second one's too.
   */
  private readonly claimedAt = new Map<number, number>()
  /** Whether what an interrupted earlier session left undone has been looked at. */
  private caughtUp = false

  constructor(private readonly db: Database.Database) {
    this.statements = prepareStatements(db)
  }

  /**
   * Ends a scan: deletes the tracks whose files are gone, sets aside what hung
   * off them, and hands on whatever belongs to a file that has turned up.
   * Returns the tracks that got something.
   *
   * To be run in one transaction, so that no crash can fall between a row going
   * and what was attached to it being kept. `since` is when the scan began.
   */
  settle(gone: readonly number[], since: number): number[] {
    const s = this.statements
    const journaled = new Set(
      (s.journaled.all() as Array<{ trackId: number }>).map((row) => row.trackId)
    )
    const vanished: TrackRow[] = []
    const lostNow: number[] = []
    for (const trackId of gone) {
      const track = s.track.get(trackId) as TrackDetail | undefined
      if (track === undefined) continue
      vanished.push(track)
      const lostId = this.setAside(track, since)
      if (lostId !== null) lostNow.push(lostId)
      // Off the id, which SQLite gives to the next track, and on to one that no
      // track has. `attach` finds it there.
      if (journaled.has(trackId)) s.moveJournal.run({ from: trackId, to: -(lostId ?? 0) })
      s.deleteTrack.run(trackId)
    }
    this.anchorEntries(lostNow)

    const anyLost = s.any.get() !== undefined
    if (!anyLost) return []
    const claimed = this.match(vanished, lostNow, since)
    const restored: RestoredEntry[] = []
    for (const [lost, trackId] of claimed) this.attach(lost, trackId, restored)
    this.placeEntries(restored)
    return [...new Set(claimed.map(([, trackId]) => trackId))]
  }

  /**
   * Writes down what hangs off a track that is about to be deleted. Returns the
   * row, or `null` for a track nobody ever did anything with.
   */
  private setAside(track: TrackDetail, now: number): number | null {
    const s = this.statements
    const trackId = track.id
    const data: LostTrackData = {
      trackId,
      indexedAt: track.indexedAt,
      playCount: track.playCount,
      lastPlayedAt: track.lastPlayedAt,
      rating: track.rating,
      gain:
        track.rgSource === 'computed'
          ? {
              trackGain: track.rgTrackGain,
              trackPeak: track.rgTrackPeak,
              albumGain: track.rgAlbumGain,
              albumPeak: track.rgAlbumPeak
            }
          : null,
      favoritedAt:
        (s.favorite.get(trackId) as { favoritedAt: number } | undefined)?.favoritedAt ?? null,
      corrections: (s.corrections.get(trackId) as Corrections | undefined) ?? null,
      tagCorrections: s.tagCorrections.all(trackId) as LostTrackData['tagCorrections'],
      cover: (s.cover.get(trackId) as LostTrackData['cover'] | undefined) ?? null,
      tags: s.tags.all(trackId) as LostTrackData['tags'],
      entries: s.entries.all(trackId) as LostEntry[],
      exclusions: s.exclusions.all(trackId) as LostTrackData['exclusions'],
      plays: s.plays.all(trackId) as LostTrackData['plays'],
      listens: s.listens.all(trackId) as LostTrackData['listens'],
      settings: s.settings.all(trackId) as LostTrackData['settings']
    }
    if (!holdsAnything(data)) return null

    const { id } = s.insert.get({
      ...track,
      titleKey: textKey(track.title),
      nameKey: textKey(basename(track.relPath)),
      imageHash: data.cover?.imageHash ?? null,
      now,
      data: JSON.stringify(data)
    }) as { id: number }
    return id
  }

  /**
   * Notes which entry each lost playlist entry came after, once every lost one
   * is gone: a neighbour that went in the same scan is no landmark.
   */
  private anchorEntries(lostIds: readonly number[]): void {
    const s = this.statements
    for (const lostId of lostIds) {
      const lost = s.lost.get(lostId) as LostRow
      const data = JSON.parse(lost.data) as LostTrackData
      if (data.entries.length === 0) continue
      for (const entry of data.entries) {
        entry.afterEntryId = (s.entryBefore.get(entry) as { id: number } | undefined)?.id ?? null
      }
      s.setData.run({ id: lostId, data: JSON.stringify(data) })
    }
  }

  /** Which lost track each newly arrived file turns out to be. */
  private match(
    vanished: readonly TrackRow[],
    lostNow: readonly number[],
    since: number
  ): Array<[LostRow, number]> {
    const s = this.statements
    const windowStart = since - MOVE_WINDOW_MS
    const arrivals = s.arrivals.all(windowStart) as TrackRow[]
    for (const [trackId, indexedAt] of this.claimedAt) {
      const track = s.track.get(trackId) as TrackRow | undefined
      if (track === undefined || indexedAt < windowStart) this.claimedAt.delete(trackId)
      else arrivals.push({ ...track, indexedAt })
    }

    const lost = new Map(lostNow.map((id) => [id, s.lost.get(id) as LostRow]))
    // What earlier scans lost can only be a file that this one found, or, the
    // first time round, one that a scan cut short had found and not got to.
    for (const track of arrivals) {
      if (this.caughtUp && track.indexedAt < since) continue
      const keys = { ...track, titleKey: textKey(track.title), nameKey: nameKey(track) }
      for (const row of s.candidates.all(keys) as LostRow[]) lost.set(row.id, row)
    }
    if (!this.caughtUp) {
      for (const row of s.lostButPresent.all() as LostRow[]) lost.set(row.id, row)
    }
    this.caughtUp = true
    if (lost.size === 0) return []

    const index = new Map<string, TrackRow[]>()
    for (const track of arrivals) {
      for (const key of lookupKeys(track)) {
        const same = index.get(key)
        if (same === undefined) index.set(key, [track])
        else same.push(track)
      }
    }
    const folders = movedFolders(
      vanished,
      arrivals.filter((track) => track.indexedAt >= since)
    )

    const levels: Array<Array<[LostRow, TrackRow]>> = [[], [], [], [], []]
    for (const row of lost.values()) {
      const arrivedAt = (JSON.parse(row.data) as LostTrackData).indexedAt
      const seen = new Set<number>()
      const consider = (track: TrackRow, level: number): void => {
        // One that was already there beside the lost track is another file,
        // however alike the two are.
        if (level === 0 || seen.has(track.id) || track.indexedAt <= arrivedAt) return
        seen.add(track.id)
        levels[level].push([row, track])
      }
      const place = s.byPath.get(row) as TrackRow | undefined
      if (place !== undefined) consider(place, likeness(row, place))
      for (const key of lookupKeys(row)) {
        for (const track of index.get(key) ?? []) consider(track, likeness(row, track))
      }
      const moved = folders.get(placeKey(row))
      if (moved !== undefined) consider(moved, 1)
    }

    // The surest first, over all of them, so that a file which clearly is one
    // lost track cannot be spent on another that merely resembles it.
    const claimed: Array<[LostRow, number]> = []
    const settled = new Set<number>()
    const taken = new Set<number>()
    for (let level = levels.length - 1; level > 0; level--) {
      const options = groupBy(levels[level], ([row]) => row)
      for (const [row, pairs] of options) {
        if (settled.has(row.id)) continue
        const tracks = pairs.map(([, track]) => track)
        const free = tracks.filter((track) => !taken.has(track.id))
        // Of two lost copies of one file only one may come back, and it then
        // stands for both. That takes the same bytes, not merely a likeness.
        const track = nearest(free.length > 0 || level < 3 ? free : tracks, row.relPath)
        if (track === null) continue
        settled.add(row.id)
        taken.add(track.id)
        this.claimedAt.set(track.id, track.indexedAt)
        claimed.push([row, track.id])
      }
    }
    return claimed
  }

  /**
   * Puts everything back, on a row that may have gathered some of its own since.
   * What the operator did more recently wins, and nothing is added twice.
   */
  private attach(lost: LostRow, trackId: number, restored: RestoredEntry[]): void {
    const s = this.statements
    const data = JSON.parse(lost.data) as LostTrackData

    s.restoreTrack.run({ ...data, trackId })
    if (data.gain !== null) s.restoreGain.run({ trackId, ...data.gain })
    if (data.favoritedAt !== null) s.restoreFavorite.run(trackId, data.favoritedAt)
    if (data.corrections !== null) this.attachCorrections(trackId, data.corrections)
    for (const row of data.tagCorrections) s.restoreTagCorrection.run({ trackId, ...row })
    if (data.cover !== null) s.restoreCover.run({ trackId, ...data.cover })
    for (const row of data.tags) {
      s.ensureTag.run(row)
      s.restoreTag.run({ trackId, ...row })
    }
    // One that the operator has since added again by hand stays where they put it.
    const already = new Set((s.entries.all(trackId) as LostEntry[]).map((row) => row.playlistId))
    for (const entry of data.entries) {
      if (already.has(entry.playlistId)) continue
      const row = s.restoreEntry.get({ trackId, ...entry }) as { id: number } | undefined
      if (row !== undefined) restored.push({ ...entry, id: row.id })
    }
    for (const row of data.exclusions) s.restoreExclusion.run({ trackId, ...row })
    for (const row of data.plays) s.restorePlay.run({ trackId, ...row })
    for (const row of data.listens) s.restoreListen.run({ trackId, ...row })
    for (const row of data.settings) s.restoreSetting.run({ trackId, ...row })
    s.moveJournal.run({ from: -lost.id, to: trackId })
    s.forget.run(lost.id)
  }

  /**
   * Puts restored entries where they were in a playlist that changed meanwhile.
   *
   * Unchanged, the number an entry had is still its place. After an edit the
   * numbers mean something else, and going by them would deal an album out among
   * the tracks added since. So those go behind the entry they used to follow,
   * together and in their own order, or to the end if that one is gone.
   */
  private placeEntries(restored: readonly RestoredEntry[]): void {
    const s = this.statements
    const blocks = new Map<string, RestoredEntry[]>()
    for (const entry of restored) {
      const { updatedAt } = s.playlist.get(entry.playlistId) as { updatedAt: number }
      if (updatedAt === entry.playlistUpdatedAt) continue
      const key = `${entry.playlistId} ${entry.afterEntryId}`
      blocks.set(key, [...(blocks.get(key) ?? []), entry])
    }
    for (const block of blocks.values()) {
      block.sort((a, b) => a.position - b.position || a.id - b.id)
      const { playlistId, afterEntryId } = block[0]
      const moving = new Set(block.map((entry) => entry.id))
      const order = (s.entryOrder.all(playlistId) as Array<{ id: number }>)
        .map((row) => row.id)
        .filter((id) => !moving.has(id))
      const after = afterEntryId === null ? 0 : order.indexOf(afterEntryId) + 1
      const at = afterEntryId !== null && after === 0 ? order.length : after
      order.splice(at, 0, ...block.map((entry) => entry.id))
      // Whole numbers again throughout, as after a rebalance: rare enough here
      // that finding room between two neighbours is not worth the code.
      order.forEach((id, index) => s.moveEntry.run(index + 1, id))
    }
  }

  private attachCorrections(trackId: number, lost: Corrections): void {
    const s = this.statements
    const standing = s.corrections.get(trackId) as Corrections | undefined
    const merged = standing === undefined ? lost : mergeCorrections(lost, standing)
    // The columns as they are now: one added since the row was set aside is
    // simply absent from it, and is NULL as it would be on any older row.
    const names = s.correctionColumns.filter((name) => name in merged)
    this.db
      .prepare(
        `INSERT OR REPLACE INTO track_overrides (track_id, ${names.join(', ')})
         VALUES (@trackId, ${names.map((name) => `@${name}`).join(', ')})`
      )
      .run({ ...merged, trackId })
  }
}

/** The later of two sets of corrections, filled in from the earlier one. */
function mergeCorrections(a: Corrections, b: Corrections): Corrections {
  const [older, newer] = Number(a.updated_at) <= Number(b.updated_at) ? [a, b] : [b, a]
  const merged = { ...older }
  for (const [name, value] of Object.entries(newer)) {
    if (value !== null) merged[name] = value
  }
  return merged
}

function holdsAnything(data: LostTrackData): boolean {
  return (
    data.playCount > 0 ||
    data.rating !== null ||
    data.favoritedAt !== null ||
    data.corrections !== null ||
    data.cover !== null ||
    [
      data.tagCorrections,
      data.tags,
      data.entries,
      data.exclusions,
      data.plays,
      data.listens,
      data.settings
    ].some((rows) => rows.length > 0)
  )
}

/**
 * How surely two descriptions are of one file, from 4 down to 0 for not at all.
 * Level 1 is {@link movedFolders}'s, whose evidence is not in a single file.
 *
 * Nothing about a file survives every kind of move: a tagger that renames also
 * rewrites, which changes the size and the time, and a copy to another drive
 * changes the time. The length of the audio survives them all, but it proves
 * little. Lengths come in steps of a frame, so in a large library many songs
 * share one. So it takes a name in common as well, or the size to the byte, for
 * an encoding where that is more than the length over again.
 */
function likeness(lost: Traits, track: Traits): number {
  const known = lost.durationMs !== null && track.durationMs !== null
  const apart = known ? Math.abs(lost.durationMs! - track.durationMs!) : null
  const named =
    sameText(lost.title, track.title) || sameText(basename(lost.relPath), basename(track.relPath))
  if (lost.rootId === track.rootId && lost.relPath === track.relPath) {
    // Back in its old place, unless a different song was given the name.
    if (apart === 0 || lost.size === track.size) return 4
    if (apart !== null && apart <= SAME_LENGTH_MS && sameText(lost.title, track.title)) return 4
  }
  if (lost.size === track.size && lost.mtime === track.mtime && (apart ?? 0) === 0) return 3
  if (apart !== 0 || streamKey(lost) !== streamKey(track)) return 0
  return named || (lost.size === track.size && SIZE_TELLS.test(track.codec ?? '')) ? 2 : 0
}

/**
 * Files that were renamed and rewritten in one go, by where they were.
 *
 * Nothing in common is left but the length and the number, which for one file
 * mean nothing. For a folder they do: when at least three of its tracks, and
 * most of them, have their counterpart in one new folder, it is that folder.
 */
function movedFolders(
  vanished: readonly TrackRow[],
  arrivals: readonly TrackRow[]
): Map<string, TrackRow> {
  const found = new Map<string, TrackRow>()
  if (vanished.length < FOLDER_MATCHES || arrivals.length < FOLDER_MATCHES) return found
  const audioKey = (track: Traits): string => `${streamKey(track)}|${track.trackNo}`
  const folderKey = (track: Traits): string => `${track.rootId}|${dirname(track.relPath)}`

  const byAudio = groupBy(
    arrivals.filter((track) => track.durationMs !== null && track.trackNo !== null),
    audioKey
  )
  for (const tracks of groupBy(vanished, folderKey).values()) {
    if (tracks.length < FOLDER_MATCHES) continue
    const partners = new Map<string, Array<[TrackRow, TrackRow]>>()
    for (const track of tracks) {
      for (const candidate of byAudio.get(audioKey(track)) ?? []) {
        const key = folderKey(candidate)
        const pairs = partners.get(key)
        if (pairs === undefined) partners.set(key, [[track, candidate]])
        else pairs.push([track, candidate])
      }
    }
    const best = [...partners.values()].sort((a, b) => b.length - a.length)
    const pairs = best[0]
    if (pairs === undefined || pairs.length === best[1]?.length) continue
    // Each on either side once, or the lengths are not telling them apart.
    const distinct = (side: 0 | 1): boolean =>
      new Set(pairs.map((pair) => pair[side].id)).size === pairs.length
    if (!distinct(0) || !distinct(1)) continue
    if (pairs.length < FOLDER_MATCHES || pairs.length * 2 <= tracks.length) continue
    for (const [track, candidate] of pairs) found.set(placeKey(track), candidate)
  }
  return found
}

/** The spellings under which two descriptions of one file are looked up. */
function lookupKeys(track: Traits): string[] {
  const keys = [`${track.size}|${track.mtime}`]
  if (track.durationMs === null) return keys
  keys.push(`${track.size}|l|${track.durationMs}`)
  const stream = streamKey(track)
  const title = textKey(track.title)
  if (title !== null) keys.push(`${stream}|t|${title}`)
  keys.push(`${stream}|n|${nameKey(track)}`)
  return keys
}

function placeKey(track: Traits): string {
  return `${track.rootId}|${track.relPath}`
}

function streamKey(track: Traits): string {
  return `${track.durationMs}|${track.codec}|${track.sampleRate}|${track.channels}`
}

function nameKey(track: Traits): string {
  return fold(basename(track.relPath))
}

function textKey(text: string | null): string | null {
  return text === null ? null : fold(text)
}

function sameText(a: string | null, b: string | null): boolean {
  return a !== null && b !== null && fold(a) === fold(b)
}

/** Case and composition aside, both of which a move between file systems changes. */
function fold(text: string): string {
  return text.normalize('NFC').toLowerCase()
}

/**
 * Of copies that match alike, the one whose path has most in common with the old
 * one, read from the end, where a move changes least.
 */
function nearest(tracks: readonly TrackRow[], relPath: string): TrackRow | null {
  if (tracks.length < 2) return tracks[0] ?? null
  const wanted = pathTail(relPath)
  let best: TrackRow | null = null
  let bestShared = -1
  for (const track of tracks) {
    const segments = pathTail(track.relPath)
    let shared = 0
    while (shared < Math.min(segments.length, wanted.length)) {
      if (segments[shared] !== wanted[shared]) break
      shared++
    }
    if (shared > bestShared) {
      best = track
      bestShared = shared
    }
  }
  return best
}

/** A path's segments from the last one back, without the extension. */
function pathTail(relPath: string): string[] {
  const segments = fold(relPath).split('/').reverse()
  segments[0] = fileStem(segments[0])
  return segments
}

function groupBy<T, K>(items: readonly T[], key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>()
  for (const item of items) {
    const group = groups.get(key(item))
    if (group === undefined) groups.set(key(item), [item])
    else group.push(item)
  }
  return groups
}

function prepareStatements(db: Database.Database) {
  return {
    correctionColumns: (
      db.prepare("SELECT name FROM pragma_table_info('track_overrides')").all() as Array<{
        name: string
      }>
    )
      .map((column) => column.name)
      .filter((name) => name !== 'track_id'),

    any: db.prepare('SELECT 1 FROM lost_tracks LIMIT 1'),
    lost: db.prepare(`SELECT id, ${TRAITS}, data FROM lost_tracks WHERE id = ?`),
    lostButPresent: db.prepare(`
      SELECT l.id, l.rel_path AS relPath, l.root_id AS rootId, l.size, l.mtime,
             l.duration_ms AS durationMs, l.codec, l.sample_rate AS sampleRate, l.channels,
             l.track_no AS trackNo, l.title, l.data
      FROM lost_tracks l JOIN tracks t ON t.root_id = l.root_id AND t.rel_path = l.rel_path
    `),
    byPath: db.prepare(`
      SELECT id, ${TRAITS}, indexed_at AS indexedAt FROM tracks
      WHERE root_id = @rootId AND rel_path = @relPath
    `),
    // By union, so that each part reads its own index.
    candidates: db.prepare(`
      SELECT id, ${TRAITS}, data FROM lost_tracks WHERE root_id = @rootId AND rel_path = @relPath
      UNION
      SELECT id, ${TRAITS}, data FROM lost_tracks WHERE size = @size AND mtime = @mtime
      UNION
      SELECT id, ${TRAITS}, data FROM lost_tracks
      WHERE size = @size AND duration_ms = @durationMs
      UNION
      SELECT id, ${TRAITS}, data FROM lost_tracks
      WHERE duration_ms = @durationMs AND title_key = @titleKey
      UNION
      SELECT id, ${TRAITS}, data FROM lost_tracks
      WHERE duration_ms = @durationMs AND name_key = @nameKey
    `),
    arrivals: db.prepare(`
      SELECT id, ${TRAITS}, indexed_at AS indexedAt FROM tracks WHERE indexed_at >= ?
    `),
    forget: db.prepare('DELETE FROM lost_tracks WHERE id = ?'),
    setData: db.prepare('UPDATE lost_tracks SET data = @data WHERE id = @id'),
    deleteTrack: db.prepare('DELETE FROM tracks WHERE id = ?'),
    journaled: db.prepare(
      `SELECT DISTINCT entity_id AS trackId FROM agent_changes WHERE entity_kind IN ${TRACK_CHANGES}`
    ),
    moveJournal: db.prepare(
      `UPDATE agent_changes SET entity_id = @to
       WHERE entity_id = @from AND entity_kind IN ${TRACK_CHANGES}`
    ),
    insert: db.prepare(`
      INSERT INTO lost_tracks (root_id, rel_path, size, mtime, duration_ms, codec, sample_rate,
        channels, track_no, title, title_key, name_key, image_hash, lost_at, data)
      VALUES (@rootId, @relPath, @size, @mtime, @durationMs, @codec, @sampleRate,
        @channels, @trackNo, @title, @titleKey, @nameKey, @imageHash, @now, @data)
      RETURNING id
    `),

    track: db.prepare(`
      SELECT id, ${TRAITS}, indexed_at AS indexedAt, play_count AS playCount,
             last_played_at AS lastPlayedAt, rating, rg_source AS rgSource,
             rg_track_gain AS rgTrackGain, rg_track_peak AS rgTrackPeak,
             rg_album_gain AS rgAlbumGain, rg_album_peak AS rgAlbumPeak
      FROM tracks WHERE id = ?
    `),
    favorite: db.prepare(
      'SELECT favorited_at AS favoritedAt FROM track_favorites WHERE track_id = ?'
    ),
    corrections: db.prepare('SELECT * FROM track_overrides WHERE track_id = ?'),
    tagCorrections: db.prepare(
      'SELECT field, value, updated_at AS updatedAt FROM track_tag_overrides WHERE track_id = ?'
    ),
    cover: db.prepare(
      `SELECT image_hash AS imageHash, mime, created_at AS createdAt
       FROM artwork_overrides WHERE track_id = ?`
    ),
    tags: db.prepare(`
      SELECT t.key, t.label, tt.source, tt.created_at AS createdAt
      FROM track_tags tt JOIN tags t ON t.id = tt.tag_id WHERE tt.track_id = ?
    `),
    // A playlist is named by its id and its birthday: SQLite gives a deleted
    // one's id to the next, which is not where these belong.
    entries: db.prepare(`
      SELECT e.playlist_id AS playlistId, p.created_at AS playlistCreatedAt,
             p.updated_at AS playlistUpdatedAt, e.position, NULL AS afterEntryId
      FROM playlist_entries e JOIN playlists p ON p.id = e.playlist_id
      WHERE e.track_id = ? ORDER BY e.id
    `),
    entryBefore: db.prepare(`
      SELECT id FROM playlist_entries
      WHERE playlist_id = @playlistId AND position <= @position
      ORDER BY position DESC, id DESC LIMIT 1
    `),
    entryOrder: db.prepare(
      'SELECT id FROM playlist_entries WHERE playlist_id = ? ORDER BY position, id'
    ),
    moveEntry: db.prepare('UPDATE playlist_entries SET position = ? WHERE id = ?'),
    playlist: db.prepare('SELECT updated_at AS updatedAt FROM playlists WHERE id = ?'),
    exclusions: db.prepare(`
      SELECT x.playlist_id AS playlistId, p.created_at AS playlistCreatedAt, x.source,
             x.created_at AS createdAt
      FROM playlist_exclusions x JOIN playlists p ON p.id = x.playlist_id WHERE x.track_id = ?
    `),
    plays: db.prepare(
      'SELECT id, played_at AS playedAt FROM play_history WHERE track_id = ? ORDER BY id'
    ),
    listens: db.prepare('SELECT id, started_at AS startedAt FROM listens WHERE track_id = ?'),
    settings: db.prepare(`
      SELECT key, value, version, updated_at AS updatedAt
      FROM settings WHERE scope_kind = 'track' AND scope_id = ?
    `),

    restoreTrack: db.prepare(`
      UPDATE tracks
      SET play_count = play_count + @playCount,
          last_played_at = CASE
            WHEN last_played_at IS NULL THEN @lastPlayedAt
            ELSE max(last_played_at, COALESCE(@lastPlayedAt, last_played_at))
          END,
          rating = COALESCE(rating, @rating),
          indexed_at = min(indexed_at, @indexedAt)
      WHERE id = @trackId
    `),
    restoreGain: db.prepare(`
      UPDATE tracks
      SET rg_track_gain = @trackGain, rg_track_peak = @trackPeak,
          rg_album_gain = @albumGain, rg_album_peak = @albumPeak, rg_source = 'computed'
      WHERE id = @trackId AND rg_source IS NULL
    `),
    restoreFavorite: db.prepare(
      'INSERT OR IGNORE INTO track_favorites (track_id, favorited_at) VALUES (?, ?)'
    ),
    restoreTagCorrection: db.prepare(`
      INSERT INTO track_tag_overrides (track_id, field, value, updated_at)
      VALUES (@trackId, @field, @value, @updatedAt)
      ON CONFLICT (track_id, field) DO UPDATE
      SET value = excluded.value, updated_at = excluded.updated_at
      WHERE excluded.updated_at > track_tag_overrides.updated_at
    `),
    restoreCover: db.prepare(`
      INSERT INTO artwork_overrides (track_id, image_hash, mime, created_at)
      VALUES (@trackId, @imageHash, @mime, @createdAt)
      ON CONFLICT (track_id) DO UPDATE
      SET image_hash = excluded.image_hash, mime = excluded.mime, created_at = excluded.created_at
      WHERE excluded.created_at > artwork_overrides.created_at
    `),
    ensureTag: db.prepare(`
      INSERT INTO tags (key, label, created_at) VALUES (@key, @label, @createdAt)
      ON CONFLICT (key) DO NOTHING
    `),
    restoreTag: db.prepare(`
      INSERT OR IGNORE INTO track_tags (track_id, tag_id, source, created_at)
      SELECT @trackId, id, @source, @createdAt FROM tags WHERE key = @key
    `),
    restoreEntry: db.prepare(`
      INSERT INTO playlist_entries (playlist_id, track_id, position)
      SELECT id, @trackId, @position FROM playlists
      WHERE id = @playlistId AND created_at = @playlistCreatedAt
      RETURNING id
    `),
    restoreExclusion: db.prepare(`
      INSERT OR IGNORE INTO playlist_exclusions (playlist_id, track_id, source, created_at)
      SELECT id, @trackId, @source, @createdAt FROM playlists
      WHERE id = @playlistId AND created_at = @playlistCreatedAt
    `),
    // Under its old id, because the trail is read in that order. One whose id has
    // been given to a newer play is dropped rather than shown as the latest.
    restorePlay: db.prepare(`
      INSERT OR IGNORE INTO play_history (id, track_id, played_at)
      VALUES (@id, @trackId, @playedAt)
    `),
    // The log keeps its rows when a track goes, only without the track.
    restoreListen: db.prepare(`
      UPDATE listens SET track_id = @trackId
      WHERE id = @id AND started_at = @startedAt AND track_id IS NULL
    `),
    restoreSetting: db.prepare(`
      INSERT OR IGNORE INTO settings (key, scope_kind, scope_id, value, version, updated_at)
      VALUES (@key, 'track', @trackId, @value, @version, @updatedAt)
    `)
  }
}
