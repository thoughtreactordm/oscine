import type Database from 'better-sqlite3'
import type {
  AlbumFacet,
  ArtistFacet,
  GetTracksByIdsQuery,
  LibraryBrowseFilters,
  LibraryOverview,
  ListAlbumsResult,
  ListArtistsResult,
  ListFacetIdsQuery,
  ListFacetIdsResult,
  ListFacetsQuery,
  ListTagFacetsQuery,
  ListTrackGroupsQuery,
  ListTrackGroupsResult,
  ListTrackIdsQuery,
  ListTrackIdsResult,
  ListTracksQuery,
  ListTracksResult,
  OrderTrackIdsQuery,
  TagFacet,
  Track,
  TrackAudioMetadata,
  TrackFacets,
  TrackGroup,
  TrackSortColumn
} from '@shared/library'
import type { AlbumCard } from '@shared/albums'
import { LIBRARY_COVERAGE_FIELDS } from '@shared/library'
import { normalizeLabel, splitGenres } from '@shared/genre'
import { artworkUrl } from '@shared/ipc'
import type { OverrideEditState, OverrideField, OverridePatch } from '@shared/overrides'
import { isFlushableTagField, REPLAYGAIN_TAG_KEYS, TAG_FIELDS } from '@shared/tagFields'
import type { GroupedWritebackField } from '@shared/tagWriteback'
import type { FavoriteBias, RelatedAlbum } from '@shared/related'
import { relateRoots, toAbsPath, type RootRelation } from '../db/paths'
import { PRESENCE_SQL } from './agentReads'
import type { TrackTags } from './metadata'
import { buildOverrideEditState, type OverrideEditRow } from './overrides/editState'
import { redundantOverrideColumns, type TrackOverrideRow } from './writeback/diff'

/** The `track_overrides` columns a metadata edit writes. A fixed whitelist. */
type OverrideColumn =
  | 'title'
  | 'artist_name'
  | 'album_artist_name'
  | 'album_title'
  | 'track_no'
  | 'disc_no'
  | 'year'
  | 'genre'

/** Trims a tag string to the reader's rule: whitespace-only is absent. */
function normText(value: string): string | null {
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/** Which `track_overrides` column each text write-back field's flush retires. */
const WRITEBACK_TO_OVERRIDE_COLUMN: {
  [K in Exclude<GroupedWritebackField, 'artwork'>]: OverrideColumn
} = {
  title: 'title',
  artist: 'artist_name',
  albumArtist: 'album_artist_name',
  album: 'album_title',
  trackNo: 'track_no',
  discNo: 'disc_no',
  year: 'year',
  genres: 'genre'
}

/**
 * The generic keys a flush can write (W16-17), as an SQL `IN` list — the
 * registry's own identifiers, never input. Admission decides, not read-only (D37
 * Decision B): a staged ReplayGain row is a pending write once its field is
 * admitted. A row under any other key (held, or unknown to this build) is
 * preserved but is not a pending write, so it neither lists the track nor marks
 * it modified.
 */
const FLUSHABLE_TAG_FIELDS_SQL = TAG_FIELDS.filter(isFlushableTagField)
  .map((field) => `'${field.key}'`)
  .join(', ')

/**
 * The ReplayGain registry keys as a SQL list — **W25-6**. Unlike the pending
 * set above this is *not* filtered by flushability: a measured value staged
 * while the fields are held is still staged, and the source label says so.
 */
const REPLAYGAIN_TAG_FIELDS_SQL = REPLAYGAIN_TAG_KEYS.map((key) => `'${key}'`).join(', ')

/** True once no correction column on a `track_overrides` row is set. */
const OVERRIDE_ROW_EMPTY =
  'title IS NULL AND artist_name IS NULL AND album_artist_name IS NULL AND album_title IS NULL' +
  ' AND track_no IS NULL AND disc_no IS NULL AND year IS NULL AND genre IS NULL'

/**
 * The corrections a re-scan must re-materialise: the still-set override columns
 * once the redundant ones are retired, mapped onto an {@link OverridePatch} the
 * editor's materialiser understands. `null` when nothing survives, so the caller
 * skips re-materialisation. See `LibraryStore.reconcileOverride`.
 */
function survivingOverridePatch(
  override: TrackOverrideRow,
  redundant: ReadonlySet<OverrideColumn>
): OverridePatch | null {
  const kept = <T extends string | number>(
    column: OverrideColumn,
    value: T | null
  ): T | undefined => (value !== null && !redundant.has(column) ? value : undefined)

  const patch: OverridePatch = {
    title: kept('title', override.title),
    artist: kept('artist_name', override.artist_name),
    albumArtist: kept('album_artist_name', override.album_artist_name),
    album: kept('album_title', override.album_title),
    trackNo: kept('track_no', override.track_no),
    discNo: kept('disc_no', override.disc_no),
    year: kept('year', override.year),
    genre: kept('genre', override.genre)
  }
  const survives = Object.values(patch).some((value) => value !== undefined)
  return survives ? patch : null
}
import type { RelatedQueries, RelatedSeed } from './related'
import { fileStem, type AudioFile } from './walk'
import { LostTracks } from './lostTracks'

/**
 * Every SQL statement the library layer issues. `./playlists` owns the
 * `playlists` and `playlist_entries` tables and issues its own, borrowing only
 * the track projection below so both produce identical display rows.
 *
 * Concentrated in one class so the scanner and the service stay free of schema
 * knowledge, and so the statements are prepared once rather than per row — on a
 * 100k-track scan that difference is measured in whole seconds.
 *
 * Electron-free by design, in the same spirit as `src/main/db`: the entire
 * scan-and-query path is exercisable under plain Node with a temp file.
 */

export interface RootRow {
  id: number
  path: string
  label: string
  /** Epoch milliseconds. */
  addedAt: number
  lastScanAt: number | null
  trackCount: number
}

/** The other drives mounted inside a root, as the last scans found them. */
export interface RootMounts {
  /** Mount points, relative to the root. */
  readonly relPaths: ReadonlySet<string>
  /** Whether a scan has seen every place the root's tracks live. */
  readonly known: boolean
}

/** A file the walk found and the parser understood. */
export interface ScannedTrack {
  file: AudioFile
  tags: TrackTags
}

/** The cheap on-disk identity used by incremental reconciliation. */
export interface StoredTrackFile {
  id: number
  relPath: string
  mtime: number
  size: number
}

export interface ArtworkAlbum {
  albumId: number
  artworkHash: string | null
  tracks: Array<{ trackId: number; absPath: string }>
}

/** A track's cover correction — **W16-9**. `null` `imageHash` is a clear-on-flush. */
export interface ArtworkOverride {
  imageHash: string | null
  mime: string | null
}

/**
 * One artwork override the re-scan reconcile pass must settle against the file,
 * carrying the abs path parts it rejoins to read the file's front cover fresh.
 */
export interface ArtworkOverrideTarget {
  trackId: number
  imageHash: string | null
  absPath: string
}

export interface RootConflict {
  relation: Exclude<RootRelation, 'unrelated'>
  existing: RootRow
}

interface SortKey {
  /**
   * A SQL fragment from the closed table below — never a value from a request.
   * `assertEveryChannelHandled`'s sibling guarantee: `sort` is validated at the
   * IPC boundary, and it is re-checked here because a fragment reaching an
   * ORDER BY on the strength of a type annotation alone is one refactor away
   * from being an injection point.
   */
  readonly expr: string
  /** Text keys fold case; numeric ones must not. */
  readonly text?: boolean
  /** Suppresses the nulls-last prefix for expressions that cannot be NULL. */
  readonly notNull?: boolean
  /**
   * A non-null column of the joined dimension: NULL only where the join found
   * no row.
   *
   * The joined-sort query's tagged half is an inner join, where such a key can
   * never be NULL, so it drops the nulls-last prefix there without changing a
   * single row's position. That matters because the prefix is an expression no
   * index holds — left in, it splits the ORDER BY from the dimension index and
   * SQLite sorts every equal-value group instead of reading it in order.
   */
  readonly joined?: boolean
  /**
   * Ascending whichever way the column is sorted.
   *
   * Only a tiebreaker uses this. Reversing the Album column should reverse the
   * albums, not play each one backwards, so the disc/track keys that order
   * within an album hold their direction while `al.title` flips.
   */
  readonly fixed?: boolean
}

/**
 * Disc before track, so a multi-disc album reads in playing order rather than
 * interleaving disc 2's track 1 with disc 1's. Single-disc albums tag no disc
 * at all, hence the COALESCE rather than a nulls-last prefix.
 */
const PLAYING_ORDER: readonly SortKey[] = [
  { expr: 'COALESCE(t.disc_no, 1)', notNull: true },
  { expr: 't.track_no' }
]

const SORT_KEYS: Record<TrackSortColumn, readonly SortKey[]> = {
  trackNo: PLAYING_ORDER,
  title: [{ expr: 't.title', text: true }],
  artist: [{ expr: 'ar.name', text: true }],
  // An album is only meaningful read in playing order: grouping by title alone
  // leaves `t.id` — scan order, which is the directory listing — deciding what
  // follows what, and a discography comes out alphabetised by song title.
  //
  // `t.album_id` rather than `al.id` because the joined-sort query shape has no
  // `al` alias, and rather than nothing at all because `albums` is unique on
  // (title, album_artist): two artists with a "Greatest Hits" share a title, and
  // without this their tracks interleave by disc and track number. Runs have to
  // be contiguous for `listTrackGroups` to describe them.
  album: [
    { expr: 'al.title', text: true },
    { expr: 't.album_id', fixed: true },
    ...PLAYING_ORDER.map((key) => ({ ...key, fixed: true }))
  ],
  // The album's year, then the album, then playing order. A year is shared by
  // hundreds of albums, and ordering within it by year alone would leave every
  // album released that year interleaved track by track. Reversing the column
  // reverses the years; the albums inside one still read A to Z, and each still
  // plays in order.
  //
  // `al.id` where the album sort says `t.album_id` — the same value wherever an
  // album exists, but `al.id` is the rowid every `albums` index ends in, so
  // migration 027's (year, title) indexes deliver all three album-level keys
  // already ordered and only the tracks inside each album are left to sort.
  year: [
    { expr: 'al.year' },
    { expr: 'al.title', text: true, fixed: true, joined: true },
    { expr: 'al.id', fixed: true, joined: true },
    ...PLAYING_ORDER.map((key) => ({ ...key, fixed: true }))
  ],
  durationSec: [{ expr: 't.duration_ms' }],
  // The cached columns, not `COUNT(*)` over `listens`. Sorting a hundred
  // thousand tracks by an aggregate over the fastest-growing table in the
  // database on every header click is the thing the cache exists to avoid, and
  // the cache is only worth having if the query that wants it actually reads it.
  //
  // `play_count` is `NOT NULL DEFAULT 0` (migration 001), hence `notNull`: a
  // nulls-last prefix over a column that cannot be NULL is a CASE evaluated a
  // hundred thousand times to answer no. `last_played_at` is genuinely nullable
  // — never listened to — and keeps the prefix, so the tracks with no answer
  // sort to the end in both directions rather than crowding the top of a
  // descending "most recent" list.
  playCount: [{ expr: 't.play_count', notNull: true }],
  lastPlayedAt: [{ expr: 't.last_played_at' }]
}

/**
 * The album-major ORDER BY, as SQL, without the `t.id` tiebreaker.
 *
 * Exported for `./playlists`, which orders entries by album so the contents
 * pane can draw the same headers the song list does. Exported rather than
 * restated for the reason `TRACK_PROJECTION` is: the runs `listTrackGroups`
 * and `listEntryGroups` describe are contiguous *only* under this exact
 * ordering, so a second copy that drifted by one key would put a header in the
 * middle of an album and nothing would report an error.
 *
 * Ascending only. The pane offers no direction — there is no sortable header
 * over a playlist, because position remains the truth underneath.
 */
export const ALBUM_MAJOR_ORDER = SORT_KEYS.album
  .map((key) => orderByFragment(key, 'ASC'))
  .join(', ')

/**
 * The ORDER BY for a *run* query, which needs only the keys it groups on.
 *
 * The first two keys of `SORT_KEYS.album` and no more: the remaining two order
 * rows *within* an album, and a GROUP BY has collapsed those away. Taken from
 * the same array as `ALBUM_MAJOR_ORDER` so that the runs and the rows they
 * describe cannot disagree about which album comes first.
 */
export function albumRunOrder(direction: 'ASC' | 'DESC'): string {
  return SORT_KEYS.album
    .slice(0, 2)
    .map((key) => orderByFragment(key, direction))
    .join(', ')
}

/**
 * The album-run GROUP BY key, and its projection.
 *
 * The two queries that draw headers share these so that "one row per run"
 * cannot come to mean different things in the library and in a playlist.
 */
export const ALBUM_GROUP_PROJECTION = `
  t.album_id      AS albumId,
  al.title        AS title,
  aa.name         AS albumArtist,
  al.year         AS year,
  al.artwork_hash AS artworkHash
`

type JoinedIndex =
  | 'idx_artists_order_name'
  | 'idx_albums_order_title'
  | 'idx_albums_order_year_asc'
  | 'idx_albums_order_year_desc'

interface JoinedSort {
  /** Table holding the displayed value, scanned in its indexed order. */
  readonly table: 'artists' | 'albums'
  /**
   * `year` takes `al`, the alias `TRACK_JOINS` gives albums, because its
   * tiebreakers are the album sort's keys and those read `al.title`. Neither
   * other sort has a tiebreaker that reads its dimension.
   */
  readonly alias: 'sort_ar' | 'sort_al' | 'al'
  /**
   * One index, scanned either way, when the dimension supplies a single key.
   * Per direction when it supplies more and some of them are `fixed`: a reverse
   * scan would reverse those too, so each direction needs an index of its own —
   * migration 002's reasoning for `tracks`, applied to a dimension.
   */
  readonly index: JoinedIndex | Readonly<Record<'ASC' | 'DESC', JoinedIndex>>
  readonly trackIndex: 'idx_tracks_artist' | 'idx_tracks_album'
  readonly foreignKey: 'artist_id' | 'album_id'
  readonly value: string
  /** Text values fold case, as `SortKey.text`. A year must not: the index is BINARY. */
  readonly text: boolean
  /**
   * The value can be NULL on a dimension row that exists.
   *
   * An artist always has a name and an album a title, so a track lacks the
   * value exactly when it lacks the foreign key. An album can lack a year, and
   * its tracks belong in the nulls-last tail alongside the album-less ones.
   */
  readonly nullable: boolean
}

/**
 * Sort keys that live across a join.
 *
 * Starting the ordinary track query from `tracks` makes SQLite look up the
 * artist/album for all 100k rows and sort the result. These definitions let the
 * query start at the already-ordered dimension instead, then find that
 * dimension's tracks through the existing foreign-key index. SQLite only has
 * to sort ids within one equal name/title group.
 */
const JOINED_SORTS: Partial<Record<TrackSortColumn, JoinedSort>> = {
  artist: {
    table: 'artists',
    alias: 'sort_ar',
    index: 'idx_artists_order_name',
    trackIndex: 'idx_tracks_artist',
    foreignKey: 'artist_id',
    value: 'sort_ar.name',
    text: true,
    nullable: false
  },
  album: {
    table: 'albums',
    alias: 'sort_al',
    index: 'idx_albums_order_title',
    trackIndex: 'idx_tracks_album',
    foreignKey: 'album_id',
    value: 'sort_al.title',
    text: true,
    nullable: false
  },
  year: {
    table: 'albums',
    alias: 'al',
    index: { ASC: 'idx_albums_order_year_asc', DESC: 'idx_albums_order_year_desc' },
    trackIndex: 'idx_tracks_album',
    foreignKey: 'album_id',
    value: 'al.year',
    text: false,
    nullable: true
  }
}

/**
 * Joins and projection shared by every list shape.
 *
 * `aa` is the album's artist, which is a different join from the track's own —
 * a compilation has one album artist and a different artist per track.
 *
 * `fav` is D18's heart, and it is a join here rather than a correlated
 * `EXISTS` in the projection because `track_favorites.track_id` is an `INTEGER
 * PRIMARY KEY` — the rowid — so this is one b-tree probe per row and cannot
 * multiply rows however few or many favorites exist. That matters for the two
 * queries below that select only `t.id`: SQLite's omit-noop-join optimisation
 * drops a LEFT JOIN whose table is unique-keyed and unread, so ordering and
 * counting pay nothing for a column they never project.
 */
export const TRACK_JOINS = `
  LEFT JOIN artists ar ON ar.id = t.artist_id
  LEFT JOIN albums  al ON al.id = t.album_id
  LEFT JOIN artists aa ON aa.id = al.album_artist_id
  LEFT JOIN track_favorites fav ON fav.track_id = t.id
  LEFT JOIN track_overrides ovr ON ovr.track_id = t.id
  LEFT JOIN artwork_overrides awo ON awo.track_id = t.id
`

/**
 * The Artist browser is an album-artist dimension. A loose track without an
 * album (or legacy data with no album artist) falls back to its performer.
 */
const BROWSE_ARTIST_ID = 'COALESCE(al.album_artist_id, t.artist_id)' as const

/**
 * Exported alongside `TRACK_JOINS` and `toTrack` so `./playlists` can widen a
 * page of entries into the *same* display rows the track list produces. Three
 * columns copied into a second module is three columns that stop matching, and
 * the symptom would be a playlist showing no artwork after someone adds a
 * field here.
 */
export const TRACK_PROJECTION = `
  t.id           AS id,
  t.root_id      AS rootId,
  t.title        AS title,
  ar.name        AS artist,
  al.title       AS album,
  aa.name        AS albumArtist,
  t.track_no     AS trackNo,
  t.disc_no      AS discNo,
  al.year        AS year,
  t.duration_ms  AS durationMs,
  t.codec        AS codec,
  t.size         AS encodedBytes,
  t.sample_rate  AS sampleRate,
  t.channels     AS channels,
  t.bit_depth    AS bitDepth,
  t.play_count     AS playCount,
  t.last_played_at AS lastPlayedAt,
  -- D18's heart, resolved with the page rather than fetched after it. SQLite has
  -- no boolean, so this arrives as 0 or 1 and toTrack is where it becomes one.
  fav.track_id IS NOT NULL AS favorite,
  -- W16: an unwritten correction stands for this track. Text overrides, an
  -- artwork override (W16-12) *or* a flushable generic one (W16-17): together
  -- the pending set the review flushes, so the mark and the pending list agree.
  -- SQLite drops the joins for the id-only queries that never read it.
  (ovr.track_id IS NOT NULL OR awo.track_id IS NOT NULL OR EXISTS (
    SELECT 1 FROM track_tag_overrides tto
    WHERE tto.track_id = t.id AND tto.field IN (${FLUSHABLE_TAG_FIELDS_SQL})
  )) AS modified,
  -- W16-9: the override-aware cover. A tri-state artwork_overrides row wins over
  -- the album's own art -- set to its image_hash, or blank when the row clears
  -- the cover (NULL hash) -- so a chosen cover resolves through the same oscine
  -- thumbnail path everywhere the moment it is set, before any flush. No row (the
  -- overwhelming majority) falls through to al.artwork_hash unchanged, and the
  -- PK-unique join drops out of the id-only queries that never read it.
  CASE WHEN awo.track_id IS NOT NULL THEN awo.image_hash ELSE al.artwork_hash END AS artworkHash,
  t.rg_track_gain AS rgTrackGain,
  t.rg_track_peak AS rgTrackPeak,
  t.rg_album_gain AS rgAlbumGain,
  t.rg_album_peak AS rgAlbumPeak,
  t.rg_source     AS rgSource,
  -- W25-6: a measured value is staged for write-back. Read by the source
  -- label ("measured — staged"), so it ignores the hold the pending set honours.
  EXISTS (
    SELECT 1 FROM track_tag_overrides rgo
    WHERE rgo.track_id = t.id AND rgo.field IN (${REPLAYGAIN_TAG_FIELDS_SQL})
  ) AS rgStaged
`

export interface TrackRow {
  id: number
  rootId: number
  title: string | null
  artist: string | null
  album: string | null
  albumArtist: string | null
  trackNo: number | null
  discNo: number | null
  year: number | null
  durationMs: number | null
  codec: string | null
  encodedBytes: number
  sampleRate: number | null
  channels: number | null
  bitDepth: number | null
  playCount: number | null
  lastPlayedAt: number | null
  /** 0 or 1 — SQLite has no boolean type. */
  favorite: number
  modified: number
  artworkHash: string | null
  rgTrackGain: number | null
  rgTrackPeak: number | null
  rgAlbumGain: number | null
  rgAlbumPeak: number | null
  rgSource: 'tag' | 'computed' | null
  /** 0 or 1 — a ReplayGain row is staged (W25-6). */
  rgStaged: number
}

/**
 * W10-9's favorite bias, as SQL that is inert when it is off.
 *
 * Three modes and one prepared statement per strand, rather than three
 * statements per strand, and the reason is not brevity: with `@favoritesOnly`
 * and `@favoriteWeight` both bound to 0 every fragment below collapses to a
 * constant, so "the existing callers keep their current results exactly" stops
 * being a promise somebody has to re-check and becomes a property of the text.
 * SQLite short-circuits `OR` left to right and `CASE` evaluates only the branch
 * it takes, so the default path also does not *run* any of this — no correlated
 * subquery is entered when the bias is `ignore`.
 *
 * `FavoriteBias` is the renderer-facing spelling; `favoriteBinds` is where it
 * turns into the two integers these fragments read. `only` does not also weight
 * because under `only` every row is a favorite and the rank would be constant.
 */

/**
 * An album counts as favorited when **any** of its tracks is hearted.
 *
 * Judged on the album rather than on the track the strand matched, which is the
 * looser and more useful of the two readings: an operator who hearted one track
 * off a record has said something about the record. The strict reading — the
 * matched track must itself be hearted — would make the genre strand's answer
 * depend on which track carried the genre tag, which is not a distinction
 * anybody means.
 *
 * `track_favorites.track_id` is an `INTEGER PRIMARY KEY`, so the inner half is
 * a rowid probe; the outer half rides `idx_tracks_album`, which every one of
 * these statements already joins through.
 */
const albumHasFavorite = (albumId: string): string => `EXISTS (
              SELECT 1 FROM tracks ft
              JOIN track_favorites ff ON ff.track_id = ft.id
              WHERE ft.album_id = ${albumId}
            )`

/** A `WHERE` term that admits everything unless `only` is asked for. */
const favoritesFilter = (predicate: string): string => `(@favoritesOnly = 0 OR ${predicate})`

/**
 * The leading `ORDER BY` term under `prefer`, and a constant otherwise.
 *
 * `NOT predicate` rather than a `DESC` on the predicate so it reads in the same
 * direction as everything after it: 0 sorts first and 0 means hearted. Neither
 * side is ever NULL — `EXISTS` and `IS NOT NULL` are total — so there is no
 * three-valued surprise waiting in the sorter.
 */
const favoritesFirst = (predicate: string): string =>
  `CASE WHEN @favoriteWeight = 1 THEN NOT ${predicate} ELSE 0 END`

/**
 * The bias as the two integers the fragments above read.
 *
 * SQLite has no boolean and better-sqlite3 refuses to bind a JavaScript one, so
 * the mapping is explicit rather than a cast. Both zero for `ignore` — which is
 * the only line in this file that has to stay true for the pre-W10-9 callers to
 * keep their results.
 */
function favoriteBinds(favorites: FavoriteBias): {
  favoritesOnly: number
  favoriteWeight: number
} {
  return {
    favoritesOnly: favorites === 'only' ? 1 : 0,
    favoriteWeight: favorites === 'prefer' ? 1 : 0
  }
}

/**
 * Prepared once per connection.
 *
 * A free function rather than an inline object so the field type is inferred
 * from the statements themselves — spelling out fifteen `Statement` annotations
 * would add nothing a reader cannot see and one more place to get out of step.
 */
function prepareStatements(db: Database.Database) {
  return {
    listRoots: db.prepare(`
      SELECT r.id           AS id,
             r.path         AS path,
             r.label        AS label,
             r.added_at     AS addedAt,
             r.last_scan_at AS lastScanAt,
             (SELECT count(*) FROM tracks t WHERE t.root_id = r.id) AS trackCount
      FROM roots r
      ORDER BY r.added_at ASC, r.id ASC
    `),
    getRoot: db.prepare(`
      SELECT r.id           AS id,
             r.path         AS path,
             r.label        AS label,
             r.added_at     AS addedAt,
             r.last_scan_at AS lastScanAt,
             (SELECT count(*) FROM tracks t WHERE t.root_id = r.id) AS trackCount
      FROM roots r
      WHERE r.id = ?
    `),
    insertRoot: db.prepare(
      'INSERT INTO roots (label, path, added_at) VALUES (?, ?, ?) RETURNING id'
    ),
    markScanned: db.prepare('UPDATE roots SET last_scan_at = ? WHERE id = ?'),
    listMounts: db.prepare('SELECT rel_path AS relPath FROM root_mounts WHERE root_id = ?'),
    mountsKnown: db.prepare('SELECT mounts_known AS known FROM roots WHERE id = ?'),
    clearMounts: db.prepare('DELETE FROM root_mounts WHERE root_id = ?'),
    addMount: db.prepare('INSERT OR IGNORE INTO root_mounts (root_id, rel_path) VALUES (?, ?)'),
    setMountsKnown: db.prepare('UPDATE roots SET mounts_known = ? WHERE id = ?'),
    listTrackFiles: db.prepare(`
      SELECT id, rel_path AS relPath, mtime, size
      FROM tracks
      WHERE root_id = ?
    `),
    // Removing a root removes its tracks by cascade, and their history and
    // playlist entries by cascade from those. What no cascade reaches is the
    // two shared dimension tables: `albums` and `artists` are keyed by name
    // rather than by root, so a root's departure leaves behind every album and
    // artist that only it had. They are invisible in the browser — every facet
    // query is over `tracks` — which is exactly why they need sweeping here
    // rather than being left for someone to notice.
    //
    // Except a row that carries something the operator made: a star, an identity
    // picked by hand, an equalizer preset. A folder is often removed to be added
    // again from somewhere else, and its tags find the same row by name, so what
    // is kept here comes back with the music. Until then it stays unlisted, like
    // any row with no tracks.
    deleteRoot: db.prepare('DELETE FROM roots WHERE id = ?'),
    deleteOrphanAlbums: db.prepare(`
      DELETE FROM albums
      WHERE NOT EXISTS (SELECT 1 FROM tracks t WHERE t.album_id = albums.id)
        AND NOT EXISTS (
          SELECT 1 FROM settings s WHERE s.scope_kind = 'album' AND s.scope_id = albums.id
        )
    `),
    // After the albums, because an album is the other thing that can hold an
    // artist reference alive. An artist who is nobody's performer and nobody's
    // album artist is not in the library any more.
    deleteOrphanArtists: db.prepare(`
      DELETE FROM artists
      WHERE NOT EXISTS (SELECT 1 FROM tracks t WHERE t.artist_id = artists.id)
        AND NOT EXISTS (SELECT 1 FROM albums al WHERE al.album_artist_id = artists.id)
        AND mbid_source IS NOT 'manual'
        AND NOT EXISTS (SELECT 1 FROM artist_favorites f WHERE f.artist_id = artists.id)
        AND NOT EXISTS (
          SELECT 1 FROM settings s WHERE s.scope_kind = 'artist' AND s.scope_id = artists.id
        )
    `),

    // What a correction leaves on the row it moved the tracks off. Every one of
    // these gives way to what the new row already has, and moves rather than
    // copies, so reverting the correction carries it back.
    trackEntities: db.prepare(`
      SELECT t.id AS trackId, t.artist_id AS artistId, t.album_id AS albumId,
             al.album_artist_id AS albumArtistId
      FROM json_each(@ids) requested
      JOIN tracks t ON t.id = requested.value
      LEFT JOIN albums al ON al.id = t.album_id
    `),
    artistInUse: db.prepare(`
      SELECT EXISTS (SELECT 1 FROM tracks t WHERE t.artist_id = @id)
          OR EXISTS (SELECT 1 FROM albums al JOIN tracks t ON t.album_id = al.id
                     WHERE al.album_artist_id = @id) AS used
    `),
    albumInUse: db.prepare('SELECT EXISTS (SELECT 1 FROM tracks t WHERE t.album_id = @id) AS used'),
    moveArtistFavorite: db.prepare(
      'UPDATE OR IGNORE artist_favorites SET artist_id = @toId WHERE artist_id = @fromId'
    ),
    moveEntitySettings: db.prepare(
      `UPDATE OR IGNORE settings SET scope_id = @toId
       WHERE scope_kind = @kind AND scope_id = @fromId`
    ),
    // "None of these" (a manual NULL) is a judgement on the old name's matches,
    // and correcting the name is often how it gets better ones. It stays behind.
    copyManualIdentity: db.prepare(`
      UPDATE artists
      SET mbid = (SELECT mbid FROM artists WHERE id = @fromId), mbid_source = 'manual'
      WHERE id = @toId AND mbid IS NULL AND mbid_source IS NULL
        AND EXISTS (
          SELECT 1 FROM artists
          WHERE id = @fromId AND mbid_source = 'manual' AND mbid IS NOT NULL
        )
    `),
    clearIdentity: db.prepare('UPDATE artists SET mbid = NULL, mbid_source = NULL WHERE id = ?'),
    findTrackAlbum: db.prepare(
      'SELECT id, album_id AS albumId FROM tracks WHERE root_id = ? AND rel_path = ?'
    ),

    findArtist: db.prepare('SELECT id FROM artists WHERE name = ?'),
    insertArtist: db.prepare('INSERT INTO artists (name) VALUES (?) RETURNING id'),

    // `album_artist_id IS ?` rather than `= ?`. The UNIQUE(title,
    // album_artist_id) constraint does not constrain rows whose album artist is
    // NULL — SQLite treats every NULL as distinct — so an equality lookup would
    // miss the existing row and quietly create one album per track for any
    // album whose artist could not be determined.
    findAlbum: db.prepare('SELECT id FROM albums WHERE title = ? AND album_artist_id IS ?'),
    insertAlbum: db.prepare(
      'INSERT INTO albums (title, album_artist_id, year) VALUES (?, ?, ?) RETURNING id'
    ),
    // Only fills a gap. The first track of an album may be the untagged one.
    fillAlbumYear: db.prepare('UPDATE albums SET year = ? WHERE id = ? AND year IS NULL'),
    // A metadata edit that re-keys a track into a freshly minted album row
    // carries the cover it was showing, so the album does not go blank until the
    // next artwork pass. Only fills: an album that already has a cover keeps it.
    carryAlbumArtwork: db.prepare(
      `UPDATE albums SET artwork_hash = (SELECT artwork_hash FROM albums WHERE id = @fromId)
       WHERE id = @toId AND artwork_hash IS NULL`
    ),
    setAlbumArtwork: db.prepare('UPDATE albums SET artwork_hash = ? WHERE id = ?'),
    // The Quick Menu's Recent Additions — albums by arrival, newest first
    // (D25/D26). Arrival is `MAX(indexed_at)` over the album's tracks and never
    // `mtime`: a re-tag or a rescan moves the file clock but not the arrival
    // stamp, so ordering by it would reshuffle "recent" on a rescan — the exact
    // failure D25 names. `indexed_at IS NOT NULL` drops any album that predates
    // the column *and* somehow escaped the 016 backfill, so `addedAt` is never
    // the `null` `AlbumCard` forbids; the backfill makes that unreachable in
    // practice. `album_id DESC` breaks ties for a stable order across reopens.
    recentlyAddedAlbums: db.prepare(`
      SELECT
        al.id           AS albumId,
        al.title        AS title,
        aa.name         AS artist,
        al.year         AS year,
        al.artwork_hash AS artworkHash,
        MAX(t.indexed_at) AS addedAt
      FROM albums al
      JOIN tracks t ON t.album_id = al.id
      LEFT JOIN artists aa ON aa.id = al.album_artist_id
      WHERE t.indexed_at IS NOT NULL
      GROUP BY al.id
      ORDER BY addedAt DESC, al.id DESC
      LIMIT @limit
    `),
    listReferencedArtworkHashes: db.prepare(`
      SELECT DISTINCT al.artwork_hash AS artworkHash
      FROM albums al
      WHERE al.artwork_hash IS NOT NULL
        AND EXISTS (SELECT 1 FROM tracks t WHERE t.album_id = al.id)
      UNION
      SELECT DISTINCT p.artwork_hash AS artworkHash
      FROM podcasts p
      WHERE p.artwork_hash IS NOT NULL
      UNION
      SELECT DISTINCT awo.image_hash AS artworkHash
      FROM artwork_overrides awo
      WHERE awo.image_hash IS NOT NULL
      UNION
      SELECT DISTINCT lt.image_hash AS artworkHash
      FROM lost_tracks lt
      WHERE lt.image_hash IS NOT NULL
    `),
    listAlbumsUnderDirectory: db.prepare(`
      SELECT DISTINCT t.album_id AS albumId
      FROM tracks t
      WHERE t.root_id = @rootId
        AND t.album_id IS NOT NULL
        AND (@directory = '' OR substr(t.rel_path, 1, length(@prefix)) = @prefix)
    `),

    upsertTrack: db.prepare(`
      INSERT INTO tracks (
        root_id, rel_path, mtime, size, duration_ms, codec, sample_rate, channels,
        bit_depth, title, artist_id, album_id, track_no, disc_no, genre,
        rg_track_gain, rg_track_peak, rg_album_gain, rg_album_peak, rg_source,
        indexed_at, tag_album_artist, tag_year
      ) VALUES (
        @rootId, @relPath, @mtime, @size, @durationMs, @codec, @sampleRate, @channels,
        @bitDepth, @title, @artistId, @albumId, @trackNo, @discNo, @genre,
        @rgTrackGain, @rgTrackPeak, @rgAlbumGain, @rgAlbumPeak, @rgSource,
        @indexedAt, @tagAlbumArtist, @tagYear
      )
      -- D25: indexed_at is the arrival clock. It is set on INSERT and deliberately
      -- absent from this UPDATE set — a rescan is not an arrival, so an existing
      -- row keeps the stamp it was first indexed with. Stamped once, never on rescan.
      ON CONFLICT(root_id, rel_path) DO UPDATE SET
        mtime = excluded.mtime, size = excluded.size, duration_ms = excluded.duration_ms,
        codec = excluded.codec, sample_rate = excluded.sample_rate,
        channels = excluded.channels, bit_depth = excluded.bit_depth,
        title = excluded.title, artist_id = excluded.artist_id,
        album_id = excluded.album_id, track_no = excluded.track_no,
        disc_no = excluded.disc_no, genre = excluded.genre,
        tag_album_artist = excluded.tag_album_artist, tag_year = excluded.tag_year,
        rg_track_gain = CASE
          WHEN excluded.rg_source IS NULL AND tracks.rg_source = 'computed'
            THEN tracks.rg_track_gain
          ELSE excluded.rg_track_gain
        END,
        rg_track_peak = CASE
          WHEN excluded.rg_source IS NULL AND tracks.rg_source = 'computed'
            THEN tracks.rg_track_peak
          ELSE excluded.rg_track_peak
        END,
        rg_album_gain = CASE
          WHEN excluded.rg_source IS NULL AND tracks.rg_source = 'computed'
            THEN tracks.rg_album_gain
          ELSE excluded.rg_album_gain
        END,
        rg_album_peak = CASE
          WHEN excluded.rg_source IS NULL AND tracks.rg_source = 'computed'
            THEN tracks.rg_album_peak
          ELSE excluded.rg_album_peak
        END,
        rg_source = CASE
          WHEN excluded.rg_source IS NULL AND tracks.rg_source = 'computed'
            THEN tracks.rg_source
          ELSE excluded.rg_source
        END
      RETURNING id
    `),

    // Migration 013's derived rows. Delete-then-insert rather than a diff: a
    // track has a handful of genres, and the rewrite is what guarantees a
    // retagged file leaves nothing of its old genres behind.
    clearTrackGenres: db.prepare('DELETE FROM track_genres WHERE track_id = ?'),
    insertTrackGenre: db.prepare(
      // album_id denormalized from tracks (W12-8): kept in sync on the write-back
      // paths by the schema's track_genres_album_sync trigger.
      'INSERT INTO track_genres (track_id, genre_key, genre, album_id) VALUES (?, ?, ?, ?)'
    ),

    // W16-7 re-scan reconciliation: read once per scanned track to decide
    // whether the file has caught up to any correction. Pre-prepared like the
    // rest of the scan hot loop — one indexed probe per row that returns nothing
    // for the overwhelming majority of tracks that carry no override.
    findOverrideRow: db.prepare(
      `SELECT title, artist_name, album_artist_name, album_title, track_no, disc_no, genre, year,
              updated_at
       FROM track_overrides WHERE track_id = ?`
    ),
    deleteEmptyOverride: db.prepare(
      `DELETE FROM track_overrides WHERE track_id = ? AND ${OVERRIDE_ROW_EMPTY}`
    ),

    // W16-9 artwork override layer. The row is tri-state: `image_hash` set is a
    // chosen cover, `image_hash IS NULL` is a clear-on-flush, no row is absent.
    upsertArtworkOverride: db.prepare(
      `INSERT INTO artwork_overrides (track_id, image_hash, mime, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(track_id) DO UPDATE SET
         image_hash = excluded.image_hash, mime = excluded.mime, created_at = excluded.created_at`
    ),
    findArtworkOverride: db.prepare(
      'SELECT image_hash AS imageHash, mime FROM artwork_overrides WHERE track_id = ?'
    ),
    deleteArtworkOverride: db.prepare('DELETE FROM artwork_overrides WHERE track_id = ?'),
    retireArtworkOverride: db.prepare(
      'DELETE FROM artwork_overrides WHERE track_id = ? AND created_at <= ?'
    ),
    // Every override, with the abs-path parts the reconcile pass needs to read
    // the file's front cover fresh (R7). Joined to roots so the path is rejoined
    // per-platform on read — never an absolute path stored on the row.
    listArtworkOverrideTargets: db.prepare(`
      SELECT ao.track_id AS trackId,
             ao.image_hash AS imageHash,
             r.path AS rootPath,
             t.rel_path AS relPath
      FROM artwork_overrides ao
      JOIN tracks t ON t.id = ao.track_id
      JOIN roots r ON r.id = t.root_id
      ORDER BY ao.track_id
    `),
    // The refcount source for the originals-store GC: the hashes a live override
    // still names. A clear row (NULL hash) references nothing.
    listReferencedOverrideImageHashes: db.prepare(
      `SELECT image_hash AS imageHash FROM artwork_overrides WHERE image_hash IS NOT NULL
       UNION
       SELECT image_hash FROM lost_tracks WHERE image_hash IS NOT NULL`
    ),

    resolveTrack: db.prepare(`
      SELECT r.path AS rootPath, t.rel_path AS relPath
      FROM tracks t
      JOIN roots r ON r.id = t.root_id
      WHERE t.id = ?
    `),
    trackAudioMetadata: db.prepare(`
      SELECT t.duration_ms AS durationMs,
             t.size        AS encodedBytes,
             t.channels    AS channels,
             t.rg_track_gain AS rgTrackGain,
             t.rg_track_peak AS rgTrackPeak,
             t.rg_album_gain AS rgAlbumGain,
             t.rg_album_peak AS rgAlbumPeak,
             t.rg_source     AS rgSource
      FROM tracks t
      WHERE t.id = ?
    `),
    // The album and album-artist a track sits in, for the Tags pane's batch
    // scope. `artistId` is the browse dimension's own `COALESCE`, not the bare
    // performer, so the pair feeds straight back into `listTrackIds` and picks
    // the same set the Artist and Album facets do — the seed track included.
    trackFacets: db.prepare(`
      SELECT t.album_id AS albumId,
             COALESCE(al.album_artist_id, t.artist_id) AS artistId
      FROM tracks t
      LEFT JOIN albums al ON al.id = t.album_id
      WHERE t.id = ?
    `),
    // Widens a page of already-chosen ids. Taking the ids as one JSON array
    // rather than an IN-list of placeholders keeps this a single prepared
    // statement whatever the page size — a placeholder list re-compiles on every
    // distinct length, which for a virtualized list is most of them.
    hydrateTracks: db.prepare(`
      SELECT ${TRACK_PROJECTION}
      FROM json_each(@ids) page
      JOIN tracks t ON t.id = page.value
      ${TRACK_JOINS}
    `),

    // ---- W7-5, the related pane ------------------------------------------
    //
    // Every strand below takes its own `@limit` and none of them joins to a
    // browse filter. That is deliberate: relatedness is a property of the seed
    // track, not of whatever the operator happens to have typed in the search
    // box, and a pane that quietly hid an artist's other albums because a
    // filter was active would be answering a question nobody asked.

    /** Everything the strands need about the seed, in one lookup. */
    relatedSeed: db.prepare(`
      SELECT t.id            AS trackId,
             t.root_id       AS rootId,
             t.rel_path      AS relPath,
             t.album_id      AS albumId,
             t.artist_id     AS artistId,
             t.genre         AS genre,
             al.album_artist_id AS albumArtistId,
             al.title        AS albumTitle,
             al.year         AS year,
             ar.name         AS artistName,
             aa.name         AS albumArtistName
      FROM tracks t
      ${TRACK_JOINS}
      WHERE t.id = @trackId
    `),

    /**
     * The rest of the seed's album, in playing order.
     *
     * Disc before track before title, so a multi-disc album reads the way it is
     * pressed rather than interleaved. `NULLS LAST` is spelled as the `IS NULL`
     * sort key because SQLite orders NULL first by default and an untagged
     * track would otherwise head the album.
     *
     * The only strand whose rows are tracks, so it is the only one whose bias is
     * judged on the row itself rather than through `albumHasFavorite` — and
     * `fav` is already joined by `TRACK_JOINS` and already projected, so it
     * costs this statement nothing at all.
     */
    relatedAlbumTracks: db.prepare(`
      SELECT ${TRACK_PROJECTION}
      FROM tracks t
      ${TRACK_JOINS}
      WHERE t.album_id = @albumId AND t.id <> @trackId
        AND ${favoritesFilter('fav.track_id IS NOT NULL')}
      ORDER BY ${favoritesFirst('fav.track_id IS NOT NULL')},
               t.disc_no IS NULL, t.disc_no,
               t.track_no IS NULL, t.track_no,
               t.title
      LIMIT @limit
    `),

    /** The discography: albums credited to the seed's album artist. */
    relatedArtistAlbums: db.prepare(`
      SELECT al.id      AS albumId,
             al.title   AS title,
             aa.name    AS artist,
             al.year    AS year,
             COUNT(t.id) AS trackCount
      FROM albums al
      LEFT JOIN artists aa ON aa.id = al.album_artist_id
      JOIN tracks t ON t.album_id = al.id
      WHERE al.album_artist_id = @artistId AND al.id IS NOT @albumId
        AND ${favoritesFilter(albumHasFavorite('al.id'))}
      GROUP BY al.id
      ORDER BY ${favoritesFirst(albumHasFavorite('al.id'))},
               al.year IS NULL, al.year, al.title
      LIMIT @limit
    `),

    /**
     * Compilations: albums the artist plays on without being credited for.
     *
     * `album_artist_id IS NOT @artistId` is the whole definition, and it is why
     * this is a separate strand rather than more rows on the discography — an
     * album where the artist *is* the album artist is their record, and one
     * where they are a track artist on someone else's record is an appearance.
     * `IS NOT` rather than `<>` because an album with no album artist at all
     * would drop out of a comparison against NULL.
     *
     * Served by `idx_tracks_artist_album`, which already existed.
     *
     * The bias is filtered *inside* the candidate subquery and ranked outside,
     * and that split is the same on all three strands that have one. The filter
     * has to be inside because the `LIMIT` is: narrowing after a bounded page
     * has already been chosen would return a handful of favorites out of a page
     * of fifty rather than a page of fifty favorites. The rank has to be outside
     * because putting it inside would mean ordering the whole genre — see the
     * note on `relatedSameGenre` for why that is the one thing these subqueries
     * exist to avoid.
     */
    relatedCompilations: db.prepare(`
      SELECT al.id      AS albumId,
             al.title   AS title,
             aa.name    AS artist,
             al.year    AS year,
             COUNT(t.id) AS trackCount
      FROM albums al
      LEFT JOIN artists aa ON aa.id = al.album_artist_id
      JOIN tracks t ON t.album_id = al.id
      WHERE al.id IN (
              SELECT t2.album_id
              FROM tracks t2
              WHERE t2.artist_id = @artistId AND t2.album_id IS NOT NULL
                AND ${favoritesFilter(albumHasFavorite('t2.album_id'))}
              GROUP BY t2.album_id
              LIMIT @limit
            )
        AND al.album_artist_id IS NOT @artistId
        AND al.id IS NOT @albumId
      GROUP BY al.id
      ORDER BY ${favoritesFirst(albumHasFavorite('al.id'))},
               al.year IS NULL, al.year, al.title
      LIMIT @limit
    `),

    /**
     * The genre neighbourhood — widened to the user-tag layer (W15-6).
     *
     * The file branch is unchanged and load-bearing: a broad genre over a
     * 100k-track library matches tens of thousands of rows, and its inner
     * `GROUP BY ... LIMIT` is what lets `idx_tracks_genre_album` (migration 10)
     * satisfy the grouping from the index in order and stop as soon as the limit
     * is met — the difference between a pane that opens within the frame budget
     * and one that does not. It stays exactly that shape.
     *
     * The tag branch is the union: the seed's genre and a user tag are the same
     * bucket when they fold to one casefold key (`@shared/genre`), so an album a
     * user hand-tagged with the seed's genre joins the neighbourhood alongside
     * the ones whose files carry it. `@genreKey` is that fold of `@genre`; the
     * arm resolves `tags.key` through its UNIQUE index to a `tag_id`, then
     * `idx_track_tags_tag` to the tracks, so it needs no new index and stays
     * user-scale. Each arm is a bounded subquery of album ids and `UNION` dedups
     * them, so an album carrying the key in *both* vocabularies counts once. The
     * `album_id IS NOT @albumId` guard on both arms is what stops the seed's own
     * tags from making its album related to itself.
     *
     * Newest first here, unlike the discography: a genre is a browsing surface
     * rather than a body of work, and chronological order from 1954 is not what
     * anyone wants to read first.
     */
    relatedSameGenre: db.prepare(`
      SELECT al.id      AS albumId,
             al.title   AS title,
             aa.name    AS artist,
             al.year    AS year,
             COUNT(t.id) AS trackCount
      FROM albums al
      LEFT JOIN artists aa ON aa.id = al.album_artist_id
      JOIN tracks t ON t.album_id = al.id
      WHERE al.id IN (
              SELECT album_id FROM (
                SELECT gt.album_id AS album_id
                FROM tracks gt
                WHERE gt.genre = @genre AND gt.album_id IS NOT NULL AND gt.album_id IS NOT @albumId
                  AND ${favoritesFilter(albumHasFavorite('gt.album_id'))}
                GROUP BY gt.album_id
                LIMIT @limit
              )
              UNION
              SELECT album_id FROM (
                SELECT tt2.album_id AS album_id
                FROM track_tags tt
                JOIN tags gtag ON gtag.id = tt.tag_id
                JOIN tracks tt2 ON tt2.id = tt.track_id
                WHERE gtag.key = @genreKey AND tt2.album_id IS NOT NULL AND tt2.album_id IS NOT @albumId
                  AND ${favoritesFilter(albumHasFavorite('tt2.album_id'))}
                GROUP BY tt2.album_id
                LIMIT @limit
              )
            )
      GROUP BY al.id
      ORDER BY ${favoritesFirst(albumHasFavorite('al.id'))},
               al.year IS NULL, al.year DESC, al.title
      LIMIT @limit
    `),

    /** The year neighbourhood. Straight off `idx_albums_year`. */
    relatedSameYear: db.prepare(`
      SELECT al.id      AS albumId,
             al.title   AS title,
             aa.name    AS artist,
             al.year    AS year,
             COUNT(t.id) AS trackCount
      FROM albums al
      LEFT JOIN artists aa ON aa.id = al.album_artist_id
      JOIN tracks t ON t.album_id = al.id
      WHERE al.year = @year AND al.id IS NOT @albumId
        AND ${favoritesFilter(albumHasFavorite('al.id'))}
      GROUP BY al.id
      ORDER BY ${favoritesFirst(albumHasFavorite('al.id'))},
               al.title
      LIMIT @limit
    `),

    /**
     * The folder neighbourhood: albums sitting under the seed's parent folder.
     *
     * A half-open range over `rel_path` rather than the `substr(...)` prefix
     * test `listAlbumsUnderDirectory` uses. Both are correct; only this one is
     * sargable, and the difference matters because this runs on every track
     * change while that runs once per artwork reconciliation. `@prefixEnd` is
     * the prefix with its final byte incremented, so the range covers exactly
     * the subtree — see `folderNeighbourhood` for how it is derived and why
     * paths are safe to compare as bytes here.
     */
    relatedSameFolder: db.prepare(`
      SELECT al.id      AS albumId,
             al.title   AS title,
             aa.name    AS artist,
             al.year    AS year,
             COUNT(t.id) AS trackCount
      FROM albums al
      LEFT JOIN artists aa ON aa.id = al.album_artist_id
      JOIN tracks t ON t.album_id = al.id
      WHERE al.id IN (
              SELECT pt.album_id
              FROM tracks pt
              WHERE pt.root_id = @rootId
                AND pt.rel_path >= @prefix AND pt.rel_path < @prefixEnd
                AND pt.album_id IS NOT NULL AND pt.album_id IS NOT @albumId
                AND ${favoritesFilter(albumHasFavorite('pt.album_id'))}
              GROUP BY pt.album_id
              LIMIT @limit
            )
      GROUP BY al.id
      ORDER BY ${favoritesFirst(albumHasFavorite('al.id'))},
               al.year IS NULL, al.year, al.title
      LIMIT @limit
    `)
  }
}

/**
 * The ORDER BY that defines the track list.
 *
 * Nulls last in both directions: an untagged artist belongs at the bottom of
 * the list whichever way it is sorted, and SQLite's default puts NULL first
 * ascending. `t.id` is the tiebreaker — without a total order, two rows that
 * compare equal can swap between pages and a virtualized list shows one row
 * twice while skipping another.
 *
 * A free function because three query shapes need the identical clause. Any of
 * them growing its own copy is how a Shift-range selection ends up one row out
 * from the rows on screen.
 */
function orderByFragment(key: SortKey, direction: 'ASC' | 'DESC'): string {
  const nullsLast = key.notNull ? '' : `${key.expr} IS NULL ASC, `
  const collate = key.text ? ' COLLATE NOCASE' : ''
  return `${nullsLast}${key.expr}${collate} ${key.fixed ? 'ASC' : direction}`
}

function orderByClause(keys: readonly SortKey[], direction: 'ASC' | 'DESC'): string {
  const ordered = keys.map((key) => orderByFragment(key, direction)).join(', ')
  return `${ordered}, t.id ASC`
}

/**
 * The tiebreakers after a joined sort's own column, as SQL.
 *
 * `listTrackIdsByJoinedSort` cannot call `orderByClause`: its leading term is
 * the aliased dimension column rather than the key's own expression, and its
 * nulls-last half is a separate query instead of a prefix. It still has to
 * agree with `orderByClause` to the row, so it takes the remaining keys from
 * the same table rather than restating them.
 *
 * `inner` is the tagged half, where the dimension row exists and a `joined` key
 * needs no nulls-last prefix.
 */
function joinedTiebreakers(
  keys: readonly SortKey[],
  direction: 'ASC' | 'DESC',
  inner: boolean
): string {
  return keys
    .slice(1)
    .map((key) => (inner && key.joined ? { ...key, notNull: true } : key))
    .map((key) => `${orderByFragment(key, direction)}, `)
    .join('')
}

function idsOf(rows: unknown[]): number[] {
  return (rows as Array<{ id: number }>).map((row) => row.id)
}

export class LibraryStore {
  private readonly statements: ReturnType<typeof prepareStatements>
  private readonly lost: LostTracks

  /**
   * Memoised id lookups, valid for the life of the process.
   *
   * Safe only because nothing deletes an artist or an album — M1 has no such
   * operation. Whoever adds one in M3 must clear these, or a rescan will attach
   * tracks to a row that no longer exists.
   */
  private readonly artistIds = new Map<string, number>()
  private readonly albumIds = new Map<string, number>()

  constructor(private readonly db: Database.Database) {
    this.statements = prepareStatements(db)
    this.lost = new LostTracks(db)
  }

  listRoots(): RootRow[] {
    return this.statements.listRoots.all() as RootRow[]
  }

  /**
   * Counts, formats, roots and per-field coverage in one read — **W24-1**.
   *
   * Coverage is over the *effective* value, the same one `overrideEditState`
   * reads: title, artist, album, numbering and year are materialised into the
   * indexed rows, while album artist, genre and artwork resolve through their
   * override tables here. Four aggregate statements over indexed columns, which
   * stays well inside a frame at the 100k-track scale target.
   */
  libraryOverview(): LibraryOverview {
    const totals = this.db
      .prepare(
        `SELECT COUNT(*)                          AS tracks,
                COUNT(DISTINCT album_id)          AS albums,
                COALESCE(SUM(duration_ms), 0)     AS totalDurationMs,
                COALESCE(SUM(size), 0)            AS totalBytes
         FROM tracks`
      )
      .get() as { tracks: number; albums: number; totalDurationMs: number; totalBytes: number }
    const { artists } = this.db
      .prepare(
        `SELECT COUNT(*) AS artists FROM artists a
         WHERE EXISTS (SELECT 1 FROM tracks t WHERE t.artist_id = a.id)
            OR EXISTS (SELECT 1 FROM albums al JOIN tracks t ON t.album_id = al.id
                       WHERE al.album_artist_id = a.id)`
      )
      .get() as { artists: number }
    const formats = this.db
      .prepare(
        `SELECT codec, COUNT(*) AS tracks FROM tracks
         GROUP BY codec ORDER BY tracks DESC, codec`
      )
      .all() as LibraryOverview['formats']
    const roots = this.db
      .prepare(
        `SELECT r.id, r.label AS name, COUNT(t.id) AS tracks
         FROM roots r LEFT JOIN tracks t ON t.root_id = r.id
         GROUP BY r.id ORDER BY r.id`
      )
      .all() as LibraryOverview['roots']
    // One definition of "has a value" per field, shared with `find_tracks`'s
    // present/missing filter (W24-4), so a count and the tracks it counts agree.
    const coverage = this.db
      .prepare(
        `SELECT ${LIBRARY_COVERAGE_FIELDS.map(
          (field) => `COALESCE(SUM(${PRESENCE_SQL[field]}), 0) AS ${field}`
        ).join(',\n                ')}
         FROM tracks t
         LEFT JOIN albums  al ON al.id = t.album_id
         LEFT JOIN artists aa ON aa.id = al.album_artist_id
         LEFT JOIN track_overrides   o   ON o.track_id   = t.id
         LEFT JOIN artwork_overrides awo ON awo.track_id = t.id`
      )
      .get() as LibraryOverview['coverage']
    const { tracksWithCorrections } = this.db
      .prepare(
        `SELECT COUNT(*) AS tracksWithCorrections FROM (
           SELECT track_id FROM track_overrides
           UNION SELECT track_id FROM track_tag_overrides
           UNION SELECT track_id FROM artwork_overrides
         )`
      )
      .get() as { tracksWithCorrections: number }
    return { ...totals, artists, formats, roots, coverage, tracksWithCorrections }
  }

  getRoot(rootId: number): RootRow | null {
    return (this.statements.getRoot.get(rootId) as RootRow | undefined) ?? null
  }

  /**
   * The first registered root that would overlap `candidatePath`, if any.
   *
   * Linear over the roots table, which holds a handful of rows — the user picks
   * these by hand. Containment cannot be expressed as a SQL predicate anyway
   * without reimplementing the platform's path semantics in SQLite.
   */
  findRootConflict(candidatePath: string): RootConflict | null {
    for (const existing of this.listRoots()) {
      const relation = relateRoots(existing.path, candidatePath)
      if (relation !== 'unrelated') return { relation, existing }
    }
    return null
  }

  insertRoot(path: string, label: string, addedAt: number): RootRow {
    const { id } = this.statements.insertRoot.get(label, path, addedAt) as { id: number }
    return { id, path, label, addedAt, lastScanAt: null, trackCount: 0 }
  }

  /**
   * Forgets a root and everything only it was holding up.
   *
   * One transaction, because the intermediate state — a root gone but its
   * albums still standing — is one a concurrent read could see and would
   * render as albums with no tracks.
   *
   * The prune is "delete what nothing references", not "delete what this root
   * referenced", and the difference is deliberate in both directions. It has to
   * be this way round to be correct — an artist two roots share must survive
   * one of them leaving — and the side effect is that a removal also sweeps any
   * orphan that was already lying about. Those rows are dead either way: every
   * facet query is over `tracks`, and the artwork cache already treats an album
   * with no tracks as unreferenced. Collecting them here costs one extra
   * `NOT EXISTS` pass and saves inventing a second, scoped prune that would be
   * wrong in the shared case. A row the operator has attached something to is
   * not dead, and stays — see `deleteOrphanAlbums`.
   *
   * The two id caches are cleared afterwards and that is not housekeeping: they
   * memoise name-to-id for the scanner's upserts, and the prune has just
   * deleted rows they are still holding ids for. A later scan that trusted a
   * stale entry would attach tracks to an artist that no longer exists, which
   * SQLite would accept — the column is nullable and the foreign key is not
   * enforced on a value that never gets re-checked — and the tracks would
   * simply stop appearing under any artist.
   *
   * Returns false when the root was already gone, which is not an error: two
   * windows, or a double-click, and the second caller wants the same end state
   * the first one produced.
   */
  removeRoot(rootId: number): boolean {
    const removed = this.db.transaction(() => {
      if (this.statements.deleteRoot.run(rootId).changes === 0) return false
      this.statements.deleteOrphanAlbums.run()
      this.statements.deleteOrphanArtists.run()
      return true
    })()

    if (removed) {
      this.artistIds.clear()
      this.albumIds.clear()
    }
    return removed
  }

  markScanned(rootId: number, at: number): void {
    this.statements.markScanned.run(at, rootId)
  }

  listMounts(rootId: number): RootMounts {
    const rows = this.statements.listMounts.all(rootId) as { relPath: string }[]
    const row = this.statements.mountsKnown.get(rootId) as { known: number } | undefined
    return { relPaths: new Set(rows.map(({ relPath }) => relPath)), known: row?.known === 1 }
  }

  /** Replaces what is written down, as only a whole scan is entitled to. */
  setMounts(rootId: number, mounts: RootMounts): void {
    this.db.transaction(() => {
      this.statements.clearMounts.run(rootId)
      for (const relPath of mounts.relPaths) this.statements.addMount.run(rootId, relPath)
      this.statements.setMountsKnown.run(mounts.known ? 1 : 0, rootId)
    })()
  }

  addMounts(rootId: number, relPaths: Iterable<string>): void {
    this.db.transaction(() => {
      for (const relPath of relPaths) this.statements.addMount.run(rootId, relPath)
    })()
  }

  listTrackFiles(rootId: number): StoredTrackFile[] {
    return this.statements.listTrackFiles.all(rootId) as StoredTrackFile[]
  }

  /**
   * Deletes a set of vanished logical files atomically, which ends a scan.
   *
   * The schema's track-delete triggers remove the corresponding FTS rows in
   * this same transaction, so a watcher deletion cannot leave stale search
   * results behind.
   *
   * What the operator attached to them is set aside, and whatever belongs to a
   * file that has turned up is handed to it, so this is called when nothing
   * vanished too. See {@link LostTracks}. `since` is when the scan began.
   */
  deleteTracks(
    rootId: number,
    relPaths: readonly string[],
    since: number = Date.now()
  ): Set<number> {
    const albumIds = new Set<number>()
    const noteAlbum = (albumId: number | null): void => {
      if (albumId !== null) albumIds.add(albumId)
    }
    this.writeWithIds(() => {
      const gone: number[] = []
      for (const relPath of relPaths) {
        const track = this.statements.findTrackAlbum.get(rootId, relPath) as
          { id: number; albumId: number | null } | undefined
        if (track === undefined) continue
        gone.push(track.id)
        noteAlbum(track.albumId)
      }
      for (const trackId of this.lost.settle(gone, since)) {
        noteAlbum(this.trackAlbumId(trackId))
        this.materialiseOverride(trackId)
        noteAlbum(this.trackAlbumId(trackId))
      }
    })
    return albumIds
  }

  /**
   * Writes one batch inside a single transaction.
   *
   * Batching is what keeps a scan from blocking the main process for long
   * stretches: better-sqlite3 is synchronous, so the whole batch is one
   * uninterruptible span and the caller yields to the event loop between calls.
   *
   * The transaction also makes the id caches safe. They are populated as rows
   * are written, so a rollback would leave them naming rows that no longer
   * exist — hence {@link writeWithIds}.
   */
  writeTracks(
    rootId: number,
    entries: readonly ScannedTrack[],
    indexedAt: number = Date.now()
  ): Set<number> {
    const albumIds = new Set<number>()
    if (entries.length === 0) return albumIds

    this.writeWithIds(() => {
      for (const item of entries) {
        for (const albumId of this.writeTrack(rootId, item, indexedAt)) albumIds.add(albumId)
      }
    })
    return albumIds
  }

  /**
   * Runs a write that finds or creates artists and albums, in one transaction.
   *
   * The id caches must never name a row that was rolled back: the next write to
   * trust the entry would fail on its foreign key. So they are emptied when this
   * write fails, and also when it was nested in a caller's transaction, which
   * can still roll back after this returns.
   */
  private writeWithIds(write: () => void): void {
    let kept = false
    try {
      this.db.transaction(write)()
      kept = !this.db.inTransaction
    } finally {
      if (!kept) {
        this.artistIds.clear()
        this.albumIds.clear()
      }
    }
  }

  private writeTrack(rootId: number, { file, tags }: ScannedTrack, indexedAt: number): Set<number> {
    const affected = new Set<number>()
    const previous = this.statements.findTrackAlbum.get(rootId, file.relPath) as
      { albumId: number | null } | undefined
    if (previous?.albumId !== null && previous?.albumId !== undefined) {
      affected.add(previous.albumId)
    }
    const artistId = tags.artist === null ? null : this.upsertArtist(tags.artist)

    // The card's compilation rule. Without the fallback, an album whose tracks
    // carry no ALBUMARTIST resolves to album_artist_id NULL for every track —
    // and because NULLs do not collide in a UNIQUE constraint, the album
    // shatters into one row per track.
    const albumArtistId = tags.albumArtist === null ? artistId : this.upsertArtist(tags.albumArtist)

    const albumId =
      tags.album === null ? null : this.upsertAlbum(tags.album, albumArtistId, tags.year)
    if (albumId !== null) affected.add(albumId)

    // Foobar's behaviour, and the reason `Track.title` is non-nullable across
    // IPC: a file with no title tag shows its filename rather than a blank row.
    // The correction path for a wrong title is `track_overrides` (D7), not this.
    const title = tags.title ?? fileStem(file.relPath)

    const gain = tags.replayGain
    const { id: trackId } = this.statements.upsertTrack.get({
      rootId,
      relPath: file.relPath,
      mtime: file.mtime,
      size: file.size,
      durationMs: tags.durationMs,
      codec: tags.codec,
      sampleRate: tags.sampleRate,
      channels: tags.channels,
      bitDepth: tags.bitDepth,
      title,
      artistId,
      albumId,
      trackNo: tags.trackNo,
      discNo: tags.discNo,
      genre: tags.genre,
      rgTrackGain: gain?.trackGainDb ?? null,
      rgTrackPeak: gain?.trackPeak ?? null,
      rgAlbumGain: gain?.albumGainDb ?? null,
      rgAlbumPeak: gain?.albumPeak ?? null,
      rgSource: gain === null ? null : 'tag',
      // D25: the arrival stamp. Ignored by the upsert's UPDATE set on a rescan,
      // so it only ever takes effect on the row's first insert.
      indexedAt,
      // Migration 028's scan facts, for `find_issues` (W24-4): whether the file
      // itself named an album artist (the grouping above falls back to the
      // performer, which hides it), and the file's own year (albums keep one).
      tagAlbumArtist: tags.albumArtist === null ? 0 : 1,
      tagYear: tags.year
    }) as { id: number }

    // Migration 013's `track_genres` is derived, and this is where it is
    // derived: rebuilt from the genre we just wrote, in the caller's
    // transaction. That is what makes Rescan the operator gesture that
    // normalises genres, with no separate action to discover — and what stops a
    // retag from leaving the previous genres behind as rows nothing points at.
    // The reverse direction is the schema's job: ON DELETE CASCADE covers a
    // vanished file and a removed root alike.
    this.statements.clearTrackGenres.run(trackId)
    for (const { key, genre } of splitGenres(tags.genre)) {
      this.statements.insertTrackGenre.run(trackId, key, genre, albumId)
    }

    // W16-7: the re-scan that just read these tags is where an override retires.
    // Runs in the scan's write transaction, off the raw tags in hand — a file an
    // incremental scan skips (mtime/size unchanged) is never reconciled, having
    // offered no fresh read to reconcile against.
    this.reconcileOverride(trackId, tags, indexedAt)

    // Migration 4's metadata triggers update FTS in the same transaction as
    // this row. Keeping it in SQL also covers direct deletes and root cascades.
    return affected
  }

  /**
   * Re-scan reconciliation — **W16-7**, design authority D28.
   *
   * A re-scan reads a file's tags fresh and (in {@link writeTrack}) has just
   * stamped them onto the track's display row. This settles the override against
   * that read, in both directions:
   *
   * - **Retire** every override column the file now already holds — by whatever
   *   route it got there: a flush, an out-of-band edit by another tagger, or a
   *   correction set to a value the file already carried. The row is dropped once
   *   nothing is corrected on it, so a wiped-and-re-scanned library reproduces the
   *   corrected library from the files alone with an empty `track_overrides`. This
   *   is the counterpart to {@link retireWrittenOverrides}, which retires because
   *   *we* wrote the file; here the file simply caught up.
   * - **Re-materialise** every override column that survives. The scan upsert just
   *   overwrote the display row with the file's tag, so a still-pending correction
   *   would silently revert to the value the operator overrode unless it is
   *   re-stamped — the correction stays visible and pending until it is actually
   *   flushed.
   *
   * Equality is {@link redundantOverrideColumns}, shared with the write-back
   * differ, so a re-scan retires exactly the corrections the review would show as
   * already satisfied.
   */
  private reconcileOverride(trackId: number, tags: TrackTags, now: number): void {
    const override = this.statements.findOverrideRow.get(trackId) as TrackOverrideRow | undefined
    if (override === undefined) return

    const redundant = new Set<OverrideColumn>(redundantOverrideColumns(tags, override))
    for (const column of redundant) this.clearOverrideColumn(trackId, column, now)
    if (redundant.size > 0) this.statements.deleteEmptyOverride.run(trackId)

    this.materialiseOverride(trackId, redundant)
  }

  /**
   * Stamps a track's standing corrections onto its display row again. They keep
   * the time they were made, being the same corrections and not new ones.
   */
  private materialiseOverride(
    trackId: number,
    except: ReadonlySet<OverrideColumn> = new Set()
  ): void {
    const override = this.statements.findOverrideRow.get(trackId) as
      (TrackOverrideRow & { updated_at: number }) | undefined
    if (override === undefined) return
    const patch = survivingOverridePatch(override, except)
    if (patch !== null) this.applyOverride(trackId, patch, override.updated_at)
  }

  private upsertArtist(name: string): number {
    const cached = this.artistIds.get(name)
    if (cached !== undefined) return cached

    const found = this.statements.findArtist.get(name) as { id: number } | undefined
    const id = found?.id ?? (this.statements.insertArtist.get(name) as { id: number }).id

    this.artistIds.set(name, id)
    return id
  }

  private upsertAlbum(title: string, albumArtistId: number | null, year: number | null): number {
    // Keyed on the pair, because album identity is the pair: two artists with an
    // album called "Greatest Hits" have two different albums. JSON rather than a
    // separator character — any separator can also occur inside a title, and
    // then two distinct pairs spell one key and the albums merge.
    const key = JSON.stringify([albumArtistId, title])
    const cached = this.albumIds.get(key)
    if (cached !== undefined) {
      if (year !== null) this.statements.fillAlbumYear.run(year, cached)
      return cached
    }

    const found = this.statements.findAlbum.get(title, albumArtistId) as { id: number } | undefined
    let id: number
    if (found) {
      id = found.id
      if (year !== null) this.statements.fillAlbumYear.run(year, id)
    } else {
      id = (this.statements.insertAlbum.get(title, albumArtistId, year) as { id: number }).id
    }

    this.albumIds.set(key, id)
    return id
  }

  listTracks(query: ListTracksQuery): ListTracksResult {
    const { ids, total } = this.listTrackIds(query)
    return { tracks: this.hydrateTracks(ids), total }
  }

  /**
   * The same window as `listTracks`, resolved to ids without the display
   * projection.
   *
   * This is the ordering authority, and `listTracks` is deliberately built on
   * top of it rather than beside it. The renderer resolves a Shift-range that
   * crosses unloaded pages through this call, so the two results must agree
   * about which row sits at which offset; two ORDER BY clauses that merely
   * looked alike would drift, and the symptom would be a range selection
   * silently off by a row somewhere past the end of what is on screen.
   *
   * Ids also let a large range be resolved without mounting or retaining a
   * single `Track` — the reason the page ceiling here is ten times the row one.
   */
  listTrackIds(query: ListTrackIdsQuery): ListTrackIdsResult {
    const keys = SORT_KEYS[query.sort]
    if (!keys) throw new Error(`Unsupported sort column: ${String(query.sort)}`)
    const direction = query.direction === 'desc' ? 'DESC' : 'ASC'
    const filtered =
      query.artistIds !== undefined ||
      query.albumIds !== undefined ||
      query.tagKeys !== undefined ||
      query.searchText !== undefined
    if (filtered) return this.listFilteredTrackIds(query, keys, direction)

    const where = query.rootId === undefined ? '' : 'WHERE t.root_id = @rootId'
    const params = { rootId: query.rootId ?? null, limit: query.limit, offset: query.offset }

    const { total } = this.db
      .prepare(`SELECT count(*) AS total FROM tracks t ${where}`)
      .get(params) as { total: number }

    const joinedSort = JOINED_SORTS[query.sort]
    if (joinedSort) {
      return { ids: this.listTrackIdsByJoinedSort(query, joinedSort, direction), total }
    }

    const rows = this.db
      .prepare(
        `SELECT t.id AS id
         FROM tracks t
         ${where}
         ORDER BY ${orderByClause(keys, direction)}
         LIMIT @limit OFFSET @offset`
      )
      .all(params)

    return { ids: idsOf(rows), total }
  }

  /**
   * Orders an arbitrary id set the way the track list would.
   *
   * The renderer's selection is a set of ids, which has no inherent order; this
   * is how a consumer gets those tracks back in list order without scraping
   * rendered rows or holding a position for every one of them.
   *
   * Two properties are contractual. Browse filters are not accepted, because a
   * selection outlives the search that was active when it was made and
   * filtering here would drop exactly the rows that promise keeps. And ids no
   * longer in the library are omitted rather than reported — a caller about to
   * add tracks to a playlist wants the surviving ones, and the shrunken result
   * is how it learns the rest are gone.
   */
  orderTrackIds(query: OrderTrackIdsQuery): number[] {
    const keys = SORT_KEYS[query.sort]
    if (!keys) throw new Error(`Unsupported sort column: ${String(query.sort)}`)
    const unique = [...new Set(query.ids)]
    if (unique.length === 0) return []

    const direction = query.direction === 'desc' ? 'DESC' : 'ASC'
    const rows = this.db
      .prepare(
        `SELECT t.id AS id
         FROM json_each(@ids) page
         JOIN tracks t ON t.id = page.value
         ${TRACK_JOINS}
         ORDER BY ${orderByClause(keys, direction)}`
      )
      .all({ ids: JSON.stringify(unique) })

    return idsOf(rows)
  }

  /**
   * Display rows for an id list the caller already ordered.
   *
   * The public face of `hydrateTracks`, which every paged read here already
   * goes through — so an explicit id list costs the same wide projection as a
   * page of the list does, and drops deleted ids the same way.
   */
  getTracksByIds(query: GetTracksByIdsQuery): Track[] {
    return this.hydrateTracks(query.ids)
  }

  /**
   * The album and album-artist facet a track belongs to — the Tags pane's batch
   * scope. Two `null`s for a track that has left the library, which is the batch
   * option quietly not applying rather than a failure the pane has to catch.
   */
  trackFacets(trackId: number): TrackFacets {
    const row = this.statements.trackFacets.get(trackId) as
      { albumId: number | null; artistId: number | null } | undefined
    return { albumId: row?.albumId ?? null, artistId: row?.artistId ?? null }
  }

  /**
   * Widens a chosen page of ids into display rows, preserving the given order.
   *
   * Reapplying the order in JS rather than asking SQLite for it a second time is
   * not a micro-optimisation: the wide projection reaches through three
   * dimension joins, and re-deriving the sort keys across them was the
   * expensive half of the query this replaced. The ids are already in order, so
   * a lookup table is all that is needed.
   */
  private hydrateTracks(ids: readonly number[]): Track[] {
    if (ids.length === 0) return []
    const rows = this.statements.hydrateTracks.all({ ids: JSON.stringify(ids) }) as TrackRow[]
    const byId = new Map(rows.map((row) => [row.id, row]))
    // A track deleted between the two queries drops out rather than arriving as
    // a hole the renderer would have to recognise.
    return ids
      .map((id) => byId.get(id))
      .filter((row): row is TrackRow => row !== undefined)
      .map(toTrack)
  }

  /**
   * The related pane's six strands, as data access and nothing else.
   *
   * Handed out as an interface rather than composed here because the composition
   * — which strands to run, in what order, and which of them a better
   * implementation may replace — is W7-5's seam and lives in `./related`. That
   * module is then testable against a hand-written `RelatedQueries` with no
   * database at all, which is the whole reason the split is worth a method.
   */
  relatedQueries(): RelatedQueries {
    const s = this.statements
    return {
      seed: (trackId) => (s.relatedSeed.get({ trackId }) as RelatedSeed | undefined) ?? null,
      albumTracks: ({ albumId, trackId, limit, favorites }) =>
        (
          s.relatedAlbumTracks.all({
            albumId,
            trackId,
            limit,
            ...favoriteBinds(favorites)
          }) as TrackRow[]
        ).map(toTrack),
      artistAlbums: ({ artistId, albumId, limit, favorites }) =>
        s.relatedArtistAlbums.all({
          artistId,
          albumId,
          limit,
          ...favoriteBinds(favorites)
        }) as RelatedAlbum[],
      compilations: ({ artistId, albumId, limit, favorites }) =>
        s.relatedCompilations.all({
          artistId,
          albumId,
          limit,
          ...favoriteBinds(favorites)
        }) as RelatedAlbum[],
      sameGenre: ({ genre, albumId, limit, favorites }) =>
        s.relatedSameGenre.all({
          genre,
          // The tag arm matches on the shared casefold key, not the display
          // spelling — fold the seed's genre the same way `track_genres.genre_key`
          // and `tags.key` are folded (W15-6). A genre that normalises to nothing
          // (`normalizeLabel` returns null) can never equal a stored key, so the
          // arm is simply empty and the strand falls back to the file layer.
          genreKey: normalizeLabel(genre)?.key ?? '',
          albumId,
          limit,
          ...favoriteBinds(favorites)
        }) as RelatedAlbum[],
      sameYear: ({ year, albumId, limit, favorites }) =>
        s.relatedSameYear.all({
          year,
          albumId,
          limit,
          ...favoriteBinds(favorites)
        }) as RelatedAlbum[],
      sameFolder: ({ rootId, prefix, prefixEnd, albumId, limit, favorites }) =>
        s.relatedSameFolder.all({
          rootId,
          prefix,
          prefixEnd,
          albumId,
          limit,
          ...favoriteBinds(favorites)
        }) as RelatedAlbum[]
    }
  }

  listArtists(query: ListFacetsQuery): ListArtistsResult {
    const filter = buildFilter(query)
    const params = { ...filter.params, limit: query.limit, offset: query.offset }
    const rows = this.db
      .prepare(
        `SELECT browse_artist.id AS id,
                browse_artist.name AS name,
                count(*) AS trackCount,
                count(*) OVER () AS facetTotal
         FROM tracks t
         ${filter.ftsJoin}
         LEFT JOIN albums al ON al.id = t.album_id
         JOIN artists browse_artist ON browse_artist.id = ${BROWSE_ARTIST_ID}
         ${filter.where}
         GROUP BY browse_artist.id
         ORDER BY browse_artist.name COLLATE NOCASE ASC, browse_artist.id ASC
         LIMIT @limit OFFSET @offset`
      )
      .all(params) as Array<ArtistFacet & { facetTotal: number }>

    const total = rows[0]?.facetTotal ?? facetTotal(this.db, BROWSE_ARTIST_ID, filter, params)
    return {
      artists: rows.map(({ facetTotal: _, ...artist }) => artist),
      total
    }
  }

  listAlbums(query: ListFacetsQuery): ListAlbumsResult {
    const filter = buildFilter(query)
    const params = { ...filter.params, limit: query.limit, offset: query.offset }
    const total = facetTotal(this.db, 't.album_id', filter, params)
    const rows = this.db
      .prepare(
        `SELECT al.id AS id,
                al.title AS title,
                aa.name AS albumArtist,
                al.year AS year,
                al.artwork_hash AS artworkHash,
                count(*) AS trackCount
         FROM tracks t
         ${filter.ftsJoin}
         JOIN albums al ON al.id = t.album_id
         LEFT JOIN artists aa ON aa.id = al.album_artist_id
         ${filter.where}
         GROUP BY al.id
         ORDER BY al.title COLLATE NOCASE ASC, al.id ASC
         LIMIT @limit OFFSET @offset`
      )
      .all(params) as Array<Omit<AlbumFacet, 'artwork'> & { artworkHash: string | null }>

    return {
      albums: rows.map(({ artworkHash, ...album }) => ({
        ...album,
        artwork: artworkUrls(artworkHash)
      })),
      total
    }
  }

  /**
   * The unified genre/tag browse vocabulary under a predicate — **W15-5**.
   *
   * A `UNION ALL` of the two vocabularies keyed by the shared casefold — file
   * genres out of `track_genres` by `genre_key`, user tags out of `track_tags`
   * joined to `tags` by `tags.key` — grouped so a file genre `hip-hop` and a user
   * tag `Hip-Hop` fold to one row. `trackCount` is `COUNT(DISTINCT track_id)`
   * because a track carrying the key in *both* vocabularies must count once, and
   * the display label prefers a user spelling over the file's. Every row is joined
   * back through `tracks t` so the same `buildFilter` predicate the artist/album
   * facets use — root, search, a narrowing artist or album selection — narrows
   * this vocabulary too.
   *
   * Unpaged: the vocabulary is human-scale, so it ships whole the way the album
   * runs do, which is what lets the browse list size itself before it draws a row.
   */
  listTagFacets(query: ListTagFacetsQuery): TagFacet[] {
    const filter = buildFilter(query)
    const rows = this.db
      .prepare(
        `WITH keyed AS (
           SELECT genre_key AS key, genre AS label, track_id, 1 AS is_file, 0 AS is_user
             FROM track_genres
           UNION ALL
           SELECT gt.key AS key, gt.label AS label, tt.track_id AS track_id, 0 AS is_file, 1 AS is_user
             FROM track_tags tt
             JOIN tags gt ON gt.id = tt.tag_id
         )
         SELECT k.key AS key,
                COALESCE(MAX(CASE WHEN k.is_user = 1 THEN k.label END), MAX(k.label)) AS label,
                COUNT(DISTINCT k.track_id) AS trackCount,
                MAX(k.is_file) AS hasFile,
                MAX(k.is_user) AS hasUser
         FROM keyed k
         JOIN tracks t ON t.id = k.track_id
         ${filter.ftsJoin}
         LEFT JOIN albums al ON al.id = t.album_id
         ${filter.where}
         GROUP BY k.key
         ORDER BY label COLLATE NOCASE, k.key`
      )
      .all(filter.params) as Array<{
      key: string
      label: string
      trackCount: number
      hasFile: number
      hasUser: number
    }>

    return rows.map((row) => ({
      key: row.key,
      label: row.label,
      trackCount: row.trackCount,
      hasFile: row.hasFile === 1,
      hasUser: row.hasUser === 1
    }))
  }

  /**
   * Albums by arrival, newest first — the Quick Menu's Recent Additions
   * (D25/D26).
   *
   * A bare capped array rather than a window: it is a short drawer list computed
   * on open, not a paged collection with a scrollbar to size, so there is no
   * `total`. The rows are already the `AlbumCard` shape — `artworkHash` is the
   * raw cache key rather than an artwork URL, because a drawer row addresses its
   * own thumbnail through `artworkUrl` on the renderer side.
   */
  recentlyAddedAlbums(limit: number): AlbumCard[] {
    return this.statements.recentlyAddedAlbums.all({ limit }) as AlbumCard[]
  }

  /**
   * The artist facet window, resolved to ids.
   *
   * The projection is narrower than `listArtists` but the FROM, the GROUP BY and
   * above all the ORDER BY are the same clause, because a Shift-range in the
   * pane is expressed in index positions: the ids at positions 40 to 900 have to
   * be the ids the user would have seen there. Two ORDER BY clauses that merely
   * looked alike would drift, and the symptom would be a range selection
   * silently off by a row somewhere past what is on screen.
   */
  listArtistIds(query: ListFacetIdsQuery): ListFacetIdsResult {
    const filter = buildFilter(query)
    const params = { ...filter.params, limit: query.limit, offset: query.offset }
    const rows = this.db
      .prepare(
        `SELECT browse_artist.id AS id,
                count(*) OVER () AS facetTotal
         FROM tracks t
         ${filter.ftsJoin}
         LEFT JOIN albums al ON al.id = t.album_id
         JOIN artists browse_artist ON browse_artist.id = ${BROWSE_ARTIST_ID}
         ${filter.where}
         GROUP BY browse_artist.id
         ORDER BY browse_artist.name COLLATE NOCASE ASC, browse_artist.id ASC
         LIMIT @limit OFFSET @offset`
      )
      .all(params) as Array<{ id: number; facetTotal: number }>

    return {
      ids: rows.map((row) => row.id),
      total: rows[0]?.facetTotal ?? facetTotal(this.db, BROWSE_ARTIST_ID, filter, params)
    }
  }

  /** The album facet window, resolved to ids. Mirrors `listAlbums` clause for clause. */
  listAlbumIds(query: ListFacetIdsQuery): ListFacetIdsResult {
    const filter = buildFilter(query)
    const params = { ...filter.params, limit: query.limit, offset: query.offset }
    const rows = this.db
      .prepare(
        `SELECT al.id AS id,
                count(*) OVER () AS facetTotal
         FROM tracks t
         ${filter.ftsJoin}
         JOIN albums al ON al.id = t.album_id
         ${filter.where}
         GROUP BY al.id
         ORDER BY al.title COLLATE NOCASE ASC, al.id ASC
         LIMIT @limit OFFSET @offset`
      )
      .all(params) as Array<{ id: number; facetTotal: number }>

    return {
      ids: rows.map((row) => row.id),
      total: rows[0]?.facetTotal ?? facetTotal(this.db, 't.album_id', filter, params)
    }
  }

  /**
   * The album runs the track list falls into, under the same predicate.
   *
   * Album-major orderings only. Under `title` the albums interleave, so there
   * are no runs to describe and a caller asking for them has misunderstood the
   * list it is about to draw; that is a programming error rather than an empty
   * result, hence the throw.
   *
   * The ORDER BY is the album-level prefix of `SORT_KEYS.album` rather than a
   * restatement of it. The runs and the rows have to agree on which album comes
   * first and, thanks to the `t.album_id` tiebreaker, on the fact that each one
   * is contiguous — a header placed against a run that the rows do not actually
   * form would put every subsequent row under the wrong album.
   */
  listTrackGroups(query: ListTrackGroupsQuery): ListTrackGroupsResult {
    if (query.sort !== 'album') {
      throw new Error(`Track groups are album-major only; got sort: ${String(query.sort)}`)
    }
    const direction = query.direction === 'desc' ? 'DESC' : 'ASC'
    const filter = buildFilter(query)

    const rows = this.db
      .prepare(
        `SELECT ${ALBUM_GROUP_PROJECTION},
                count(*) AS trackCount
         FROM tracks t
         ${filter.ftsJoin}
         ${TRACK_JOINS}
         ${filter.where}
         GROUP BY t.album_id
         ORDER BY ${albumRunOrder(direction)}`
      )
      .all(filter.params) as Array<Omit<TrackGroup, 'artwork'> & { artworkHash: string | null }>

    let total = 0
    const groups = rows.map(({ artworkHash, ...group }) => {
      total += group.trackCount
      return { ...group, artwork: artworkUrls(artworkHash) }
    })

    return { groups, total }
  }

  getTrackAudioMetadata(trackId: number): TrackAudioMetadata | null {
    const row = this.statements.trackAudioMetadata.get(trackId) as
      | {
          durationMs: number | null
          encodedBytes: number
          channels: number | null
          rgTrackGain: number | null
          rgTrackPeak: number | null
          rgAlbumGain: number | null
          rgAlbumPeak: number | null
          rgSource: 'tag' | 'computed' | null
        }
      | undefined
    if (!row) return null
    return {
      durationSec: row.durationMs === null ? null : row.durationMs / 1000,
      encodedBytes: row.encodedBytes,
      channels: row.channels,
      rgTrackGainDb: row.rgTrackGain,
      rgTrackPeak: row.rgTrackPeak,
      rgAlbumGainDb: row.rgAlbumGain,
      rgAlbumPeak: row.rgAlbumPeak,
      rgSource: row.rgSource
    }
  }

  /**
   * Reads an artist/album page without sorting the whole track table.
   *
   * The dimension table supplies non-null rows in indexed order. Null rows are
   * a separate tail ordered by the remaining keys, which exactly matches
   * listTracks' nulls-last contract. Splitting the query also makes a page that
   * crosses that boundary cheap instead of forcing a compound-query sort.
   */
  private listTrackIdsByJoinedSort(
    query: ListTrackIdsQuery,
    sort: JoinedSort,
    direction: 'ASC' | 'DESC'
  ): number[] {
    const rootPredicate = query.rootId === undefined ? '' : 'AND t.root_id = @rootId'
    const keys = SORT_KEYS[query.sort]
    const index = typeof sort.index === 'string' ? sort.index : sort.index[direction]
    const collate = sort.text ? ' COLLATE NOCASE' : ''
    const params = { rootId: query.rootId ?? null, limit: query.limit, offset: query.offset }
    // A nullable value needs the dimension row to tell the two halves apart; a
    // non-null one is present exactly when the foreign key is.
    const dimension = `${sort.table} ${sort.alias} ON ${sort.alias}.id = t.${sort.foreignKey}`
    const tagged = sort.nullable
      ? { join: `JOIN ${dimension}`, where: `${sort.value} IS NOT NULL` }
      : { join: '', where: `t.${sort.foreignKey} IS NOT NULL` }
    const untagged = sort.nullable
      ? { join: `LEFT JOIN ${dimension}`, where: `${sort.value} IS NULL` }
      : { join: '', where: `t.${sort.foreignKey} IS NULL` }

    const { total: taggedTotal } = this.db
      .prepare(
        `SELECT count(*) AS total
         FROM tracks t
         ${tagged.join}
         WHERE ${tagged.where}
         ${rootPredicate}`
      )
      .get(params) as { total: number }

    const ids: number[] = []
    const taggedAvailable = Math.max(0, taggedTotal - query.offset)
    const taggedLimit = Math.min(query.limit, taggedAvailable)

    if (taggedLimit > 0) {
      ids.push(
        ...idsOf(
          this.db
            .prepare(
              `SELECT t.id AS id
               FROM ${sort.table} ${sort.alias} INDEXED BY ${index}
               JOIN tracks t INDEXED BY ${sort.trackIndex}
                 ON t.${sort.foreignKey} = ${sort.alias}.id
               WHERE ${sort.nullable ? tagged.where : '1 = 1'}
               ${rootPredicate}
               ORDER BY ${sort.value}${collate} ${direction},
                        ${joinedTiebreakers(keys, direction, true)}t.id ASC
               LIMIT @limit OFFSET @offset`
            )
            .all({ ...params, limit: taggedLimit })
        )
      )
    }

    const nullLimit = query.limit - ids.length
    if (nullLimit > 0) {
      const nullOffset = Math.max(0, query.offset - taggedTotal)
      ids.push(
        ...idsOf(
          this.db
            .prepare(
              `SELECT t.id AS id
               FROM tracks t
               ${untagged.join}
               WHERE ${untagged.where}
               ${rootPredicate}
               ORDER BY ${joinedTiebreakers(keys, direction, false)}t.id ASC
               LIMIT @limit OFFSET @offset`
            )
            .all({ ...params, limit: nullLimit, offset: nullOffset })
        )
      )
    }

    return ids
  }

  /**
   * Filtered browse/search shape.
   *
   * FTS and dimension predicates first reduce the candidate ids. Only that
   * bounded set is ordered and windowed; the wide display projection happens
   * after the page has been chosen.
   */
  private listFilteredTrackIds(
    query: ListTrackIdsQuery,
    keys: readonly SortKey[],
    direction: 'ASC' | 'DESC'
  ): ListTrackIdsResult {
    const filter = buildFilter(query)
    const params = { ...filter.params, limit: query.limit, offset: query.offset }
    const { total } = this.db
      .prepare(
        `SELECT count(*) AS total
         FROM tracks t
         ${filter.ftsJoin}
         LEFT JOIN albums al ON al.id = t.album_id
         ${filter.where}`
      )
      .get(params) as { total: number }

    const rows = this.db
      .prepare(
        `SELECT t.id AS id
         FROM tracks t
         ${filter.ftsJoin}
         ${TRACK_JOINS}
         ${filter.where}
         ORDER BY ${orderByClause(keys, direction)}
         LIMIT @limit OFFSET @offset`
      )
      .all(params)

    return { ids: idsOf(rows), total }
  }

  /**
   * Absolute path for a track, or `null` if the id is unknown or the stored
   * `rel_path` no longer resolves inside its root.
   *
   * The containment check is `toAbsPath`'s, and it is the last line of defence
   * for the `oscine://` handler — see the note in `db/paths.ts`.
   */
  resolveTrackPath(trackId: number): string | null {
    const row = this.statements.resolveTrack.get(trackId) as
      { rootPath: string; relPath: string } | undefined
    return row ? toAbsPath(row.rootPath, row.relPath) : null
  }

  /**
   * The metadata editor's prefill for a set of tracks — **W16 (editor)**.
   *
   * Reads each track's *effective* (materialised) value per field, plus whether
   * a correction already stands, and folds the batch into one form state. Genre
   * is the effective string — the override when set, the file's own otherwise.
   */
  overrideEditState(trackIds: readonly number[]): OverrideEditState {
    const unique = [...new Set(trackIds)]
    if (unique.length === 0) return buildOverrideEditState([])
    const rows = this.db
      .prepare(
        `SELECT
           COALESCE(o.title, t.title) AS title,
           ar.name  AS artist,
           COALESCE(o.album_artist_name, aa.name) AS albumArtist,
           al.title AS album,
           t.track_no AS trackNo,
           t.disc_no  AS discNo,
           al.year    AS year,
           COALESCE(o.genre, t.genre) AS genre,
           (o.title       IS NOT NULL) AS ovTitle,
           (o.artist_name IS NOT NULL) AS ovArtist,
           (o.album_artist_name IS NOT NULL) AS ovAlbumArtist,
           (o.album_title IS NOT NULL) AS ovAlbum,
           (o.track_no    IS NOT NULL) AS ovTrackNo,
           (o.disc_no     IS NOT NULL) AS ovDiscNo,
           (o.year        IS NOT NULL) AS ovYear,
           (o.genre       IS NOT NULL) AS ovGenre,
           CASE WHEN awo.track_id IS NOT NULL THEN awo.image_hash ELSE al.artwork_hash END AS artworkHash,
           CASE WHEN awo.track_id IS NOT NULL THEN awo.mime ELSE NULL END AS artworkMime,
           (awo.track_id IS NOT NULL) AS ovArtwork
         FROM json_each(@ids) page
         JOIN tracks t          ON t.id = page.value
         LEFT JOIN artists ar   ON ar.id = t.artist_id
         LEFT JOIN albums  al   ON al.id = t.album_id
         LEFT JOIN artists aa   ON aa.id = al.album_artist_id
         LEFT JOIN track_overrides o ON o.track_id = t.id
         LEFT JOIN artwork_overrides awo ON awo.track_id = t.id`
      )
      .all({ ids: JSON.stringify(unique) }) as OverrideEditRow[]
    return buildOverrideEditState(rows)
  }

  /**
   * Applies one edit to a batch — **W16 (editor)**, D7's correction layer.
   *
   * Each field is *materialised* into the live display (the `tracks` row, its
   * artist/album links, the album's year) so the edit shows at once everywhere a
   * row is drawn, and *recorded* in `track_overrides` so the write-back review
   * and flush know what to write to the file. Artist and album resolve to real
   * entity ids through the same find-or-create the scanner uses, which is what
   * lets a corrected artist/album re-group and re-facet the browse immediately.
   * The FTS triggers on `tracks` keep search consistent for free.
   */
  setOverrides(trackIds: readonly number[], patch: OverridePatch, now: number): void {
    const unique = [...new Set(trackIds)]
    if (unique.length === 0) return
    this.writeWithIds(() => {
      this.carryingEntityData(unique, () => {
        for (const trackId of unique) this.applyOverride(trackId, patch, now)
      })
    })
  }

  /**
   * Runs an edit that re-keys tracks, and takes what the operator attached to an
   * artist or album along when the edit renamed it.
   *
   * To the operator a corrected name is the same artist, spelled right; to the
   * schema it is another row. The old row keeps its star, its hand-picked
   * identity and its equalizer preset while it has tracks left — then the edit
   * split it rather than renamed it — and hands them over once it has none. The
   * last of several edits is the one that empties it, so correcting an artist
   * album by album ends in the same place.
   */
  private carryingEntityData(trackIds: readonly number[], edit: () => void): void {
    type Entities = {
      trackId: number
      artistId: number | null
      albumId: number | null
      albumArtistId: number | null
    }
    const ids = JSON.stringify([...trackIds])
    const before = this.statements.trackEntities.all({ ids }) as Entities[]
    edit()
    const after = new Map(
      (this.statements.trackEntities.all({ ids }) as Entities[]).map((row) => [row.trackId, row])
    )

    /** Where each row's tracks went, by the row they left. */
    const moves = (field: 'artistId' | 'albumId' | 'albumArtistId'): Map<number, Set<number>> => {
      const found = new Map<number, Set<number>>()
      for (const row of before) {
        const from = row[field]
        const to = after.get(row.trackId)?.[field] ?? null
        if (from === null || to === null || from === to) continue
        found.set(from, (found.get(from) ?? new Set()).add(to))
      }
      return found
    }

    // The performer decides where both changed: an album artist can be corrected
    // to "Various Artists", which is nobody's new name.
    const artists = new Map([...moves('albumArtistId'), ...moves('artistId')])
    for (const [fromId, targets] of artists) {
      // Several new names is a split as well, with no telling whose the star is.
      if (targets.size !== 1 || this.inUse('artistInUse', fromId)) continue
      const [toId] = targets
      this.statements.moveArtistFavorite.run({ fromId, toId })
      this.statements.moveEntitySettings.run({ kind: 'artist', fromId, toId })
      if (this.statements.copyManualIdentity.run({ fromId, toId }).changes > 0) {
        this.statements.clearIdentity.run(fromId)
      }
    }
    for (const [fromId, targets] of moves('albumId')) {
      if (targets.size !== 1 || this.inUse('albumInUse', fromId)) continue
      const [toId] = targets
      this.statements.moveEntitySettings.run({ kind: 'album', fromId, toId })
    }
  }

  private inUse(statement: 'artistInUse' | 'albumInUse', id: number): boolean {
    return (this.statements[statement].get({ id }) as { used: number }).used === 1
  }

  private applyOverride(trackId: number, patch: OverridePatch, now: number): void {
    const base = this.albumKeyBase(trackId)
    if (base === undefined) return

    let artistId = base.artistId

    if (patch.title !== undefined) {
      this.db
        .prepare('UPDATE tracks SET title = ? WHERE id = ?')
        .run(this.displayTitle(trackId, normText(patch.title)), trackId)
      this.setOverrideColumn(trackId, 'title', patch.title, now)
    }
    if (patch.trackNo !== undefined) {
      this.db.prepare('UPDATE tracks SET track_no = ? WHERE id = ?').run(patch.trackNo, trackId)
      this.setOverrideColumn(trackId, 'track_no', patch.trackNo, now)
    }
    if (patch.discNo !== undefined) {
      this.db.prepare('UPDATE tracks SET disc_no = ? WHERE id = ?').run(patch.discNo, trackId)
      this.setOverrideColumn(trackId, 'disc_no', patch.discNo, now)
    }
    if (patch.artist !== undefined) {
      const name = normText(patch.artist)
      artistId = name === null ? null : this.upsertArtist(name)
      this.db.prepare('UPDATE tracks SET artist_id = ? WHERE id = ?').run(artistId, trackId)
      this.setOverrideColumn(trackId, 'artist_name', patch.artist, now)
    }
    if (patch.album !== undefined || patch.albumArtist !== undefined) {
      // Album identity is the pair (title, album artist), so either half moving
      // re-keys the track — and each half must honour the other's standing
      // correction: an album edit keeps a pending album artist, and an
      // album-artist edit keeps a corrected title.
      const title = patch.album !== undefined ? normText(patch.album) : base.albumTitle
      const albumArtistName = patch.albumArtist ?? base.albumArtistOverride
      const albumArtistId =
        albumArtistName !== null
          ? this.albumArtistIdFor(albumArtistName, artistId)
          : // No album-artist correction: keep the album's own artist where it
            // has one; otherwise the performer.
            (base.albumArtistId ?? artistId)
      this.rekeyAlbum(trackId, base.albumId, title, albumArtistId, patch.year ?? base.albumYear)
      if (patch.albumArtist !== undefined) {
        this.setOverrideColumn(trackId, 'album_artist_name', patch.albumArtist, now)
      }
      if (patch.album !== undefined) {
        this.setOverrideColumn(trackId, 'album_title', patch.album, now)
      }
    }
    if (patch.year !== undefined) {
      // Year is album-level in the schema — materialise onto the track's album.
      const albumId = this.trackAlbumId(trackId)
      if (albumId !== null)
        this.db.prepare('UPDATE albums SET year = ? WHERE id = ?').run(patch.year, albumId)
      this.setOverrideColumn(trackId, 'year', patch.year, now)
    }
    if (patch.genre !== undefined) {
      // Genre feeds the write-back review and flush; browse genre stays W15's.
      this.setOverrideColumn(trackId, 'genre', patch.genre, now)
    }
  }

  /**
   * The title a row shows, by the scanner's rule (`writeTrack`): a file with no
   * title reads as its filename. A NULL here would be a blank row, and one whose
   * plays are never recorded, because a listen needs a title.
   */
  private displayTitle(trackId: number, title: string | null): string | null {
    if (title !== null) return title
    const row = this.statements.resolveTrack.get(trackId) as { relPath: string } | undefined
    return row === undefined ? null : fileStem(row.relPath)
  }

  /** What an edit or revert needs to know about a track's current album key. */
  private albumKeyBase(trackId: number):
    | {
        artistId: number | null
        albumId: number | null
        albumTitle: string | null
        albumArtistId: number | null
        albumYear: number | null
        albumArtistOverride: string | null
      }
    | undefined {
    return this.db
      .prepare(
        `SELECT t.artist_id AS artistId, t.album_id AS albumId, al.title AS albumTitle,
                al.album_artist_id AS albumArtistId, al.year AS albumYear,
                o.album_artist_name AS albumArtistOverride
         FROM tracks t
         LEFT JOIN albums al ON al.id = t.album_id
         LEFT JOIN track_overrides o ON o.track_id = t.id
         WHERE t.id = ?`
      )
      .get(trackId) as ReturnType<LibraryStore['albumKeyBase']>
  }

  /**
   * The album artist a name resolves to — the scanner's rule (`writeTrack`): an
   * empty name is no album-artist frame, which falls back to the performer.
   */
  private albumArtistIdFor(name: string, performerId: number | null): number | null {
    const normalized = normText(name)
    return normalized === null ? performerId : this.upsertArtist(normalized)
  }

  /**
   * Moves a track onto the `(title, album artist)` album row, minting it if need be.
   *
   * The row it leaves is not pruned here. Every browse and facet query is over
   * `tracks`, so an album or artist nothing references any more is invisible, and
   * keeping it makes a revert land back on the same row — cover and all — rather
   * than a fresh one. `removeRoot`'s orphan sweep collects it.
   */
  private rekeyAlbum(
    trackId: number,
    fromAlbumId: number | null,
    title: string | null,
    albumArtistId: number | null,
    year: number | null
  ): void {
    const albumId = title === null ? null : this.upsertAlbum(title, albumArtistId, year)
    if (albumId === fromAlbumId) return
    this.db.prepare('UPDATE tracks SET album_id = ? WHERE id = ?').run(albumId, trackId)
    if (albumId !== null && fromAlbumId !== null) {
      this.statements.carryAlbumArtwork.run({ fromId: fromAlbumId, toId: albumId })
    }
  }

  /**
   * Reverts fields to what the file holds — the undo half of {@link setOverrides}.
   *
   * The caller resolves each track's fresh file tags (main reads the file; the
   * store does not); this re-materialises those values and drops the correction
   * columns, deleting the override row once nothing is corrected on it any more.
   */
  revertOverrides(
    entries: readonly { trackId: number; file: TrackTags }[],
    fields: readonly OverrideField[],
    now: number
  ): void {
    if (entries.length === 0 || fields.length === 0) return
    this.writeWithIds(() => {
      this.carryingEntityData(
        entries.map((entry) => entry.trackId),
        () => {
          for (const entry of entries) this.revertOverride(entry.trackId, entry.file, fields, now)
        }
      )
    })
  }

  private revertOverride(
    trackId: number,
    file: TrackTags,
    fields: readonly OverrideField[],
    now: number
  ): void {
    const has = (field: OverrideField): boolean => fields.includes(field)
    const base = this.albumKeyBase(trackId)
    if (base === undefined) return

    let artistId = base.artistId
    if (has('title')) {
      this.db
        .prepare('UPDATE tracks SET title = ? WHERE id = ?')
        .run(this.displayTitle(trackId, file.title), trackId)
      this.clearOverrideColumn(trackId, 'title', now)
    }
    if (has('trackNo')) {
      this.db.prepare('UPDATE tracks SET track_no = ? WHERE id = ?').run(file.trackNo, trackId)
      this.clearOverrideColumn(trackId, 'track_no', now)
    }
    if (has('discNo')) {
      this.db.prepare('UPDATE tracks SET disc_no = ? WHERE id = ?').run(file.discNo, trackId)
      this.clearOverrideColumn(trackId, 'disc_no', now)
    }
    if (has('artist')) {
      artistId = file.artist ? this.upsertArtist(file.artist) : null
      this.db.prepare('UPDATE tracks SET artist_id = ? WHERE id = ?').run(artistId, trackId)
      this.clearOverrideColumn(trackId, 'artist_name', now)
    }
    if (has('album') || has('albumArtist')) {
      // The mirror of the edit's re-key: whichever half is reverted comes from
      // the file, the other half keeps whatever correction still stands.
      const title = has('album') ? file.album : base.albumTitle
      let albumArtistId: number | null
      if (has('albumArtist')) {
        albumArtistId = this.albumArtistIdFor(file.albumArtist ?? '', artistId)
      } else if (base.albumArtistOverride !== null) {
        albumArtistId = this.albumArtistIdFor(base.albumArtistOverride, artistId)
      } else {
        albumArtistId = base.albumArtistId ?? artistId
      }
      const year = has('album') ? file.year : base.albumYear
      this.rekeyAlbum(trackId, base.albumId, title, albumArtistId, year)
      if (has('albumArtist')) this.clearOverrideColumn(trackId, 'album_artist_name', now)
      if (has('album')) this.clearOverrideColumn(trackId, 'album_title', now)
    }
    if (has('year')) {
      const albumId = this.trackAlbumId(trackId)
      if (albumId !== null)
        this.db.prepare('UPDATE albums SET year = ? WHERE id = ?').run(file.year, albumId)
      this.clearOverrideColumn(trackId, 'year', now)
    }
    if (has('genre')) this.clearOverrideColumn(trackId, 'genre', now)

    this.db
      .prepare(`DELETE FROM track_overrides WHERE track_id = ? AND ${OVERRIDE_ROW_EMPTY}`)
      .run(trackId)
  }

  private trackAlbumId(trackId: number): number | null {
    const row = this.db.prepare('SELECT album_id AS id FROM tracks WHERE id = ?').get(trackId) as
      { id: number | null } | undefined
    return row?.id ?? null
  }

  /** Upserts one override column, minting the row on first touch. Whitelisted column. */
  private setOverrideColumn(
    trackId: number,
    column: OverrideColumn,
    value: string | number | null,
    now: number
  ): void {
    this.db
      .prepare(
        `INSERT INTO track_overrides (track_id, ${column}, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(track_id) DO UPDATE SET ${column} = excluded.${column}, updated_at = excluded.updated_at`
      )
      .run(trackId, value, now)
  }

  /** Nulls one override column. A no-op when the track has no override row. */
  private clearOverrideColumn(trackId: number, column: OverrideColumn, now: number): void {
    this.db
      .prepare(`UPDATE track_overrides SET ${column} = NULL, updated_at = ? WHERE track_id = ?`)
      .run(now, trackId)
  }

  /**
   * The tracks carrying an unwritten correction — the write-back's pending set.
   *
   * Deliberate edits only: every track with a `track_overrides` row, an
   * `artwork_overrides` row, or a flushable `track_tag_overrides` row (W16-17). W15's free-form tag layer (including auto
   * *suggestions*) is *not* swept in here — it would flood the review with
   * genres the operator never chose to flush, and it is the same set the
   * "modified" mark counts, so the list and the marks agree. The review still
   * merges a track's user tags into its genre write; this only decides which
   * tracks appear by default.
   */
  pendingWritebackTrackIds(): number[] {
    const rows = this.db
      .prepare(
        `SELECT track_id AS id FROM track_overrides
         UNION
         SELECT track_id AS id FROM artwork_overrides
         UNION
         SELECT track_id AS id FROM track_tag_overrides
         WHERE field IN (${FLUSHABLE_TAG_FIELDS_SQL})
         ORDER BY id`
      )
      .all() as Array<{ id: number }>
    return rows.map((row) => row.id)
  }

  /**
   * Retires the override columns for fields just flushed — **W16-6 / W16-7**.
   *
   * After a successful write the file holds the correction, so the override for
   * those fields has done its job: it is cleared, and the row dropped once
   * nothing is corrected on it any more. That is what takes the track off the
   * pending list and clears its "modified" mark; fields left unflushed keep
   * their override and stay pending. Grouped fields only — the generic
   * corrections are `TagOverrideStore`'s to retire.
   *
   * `readAt` is when the flush read the corrections it wrote. One edited after
   * that is not in the file, so it stays. The row has a single timestamp, so an
   * edit to one field also holds back the others; the re-scan the write brings on
   * retires those, as it does any correction the file has caught up with.
   */
  retireWrittenOverrides(
    trackId: number,
    fields: readonly GroupedWritebackField[],
    now: number,
    readAt: number = now
  ): void {
    if (fields.length === 0) return
    const retire = this.db.transaction(() => {
      if (fields.includes('artwork')) {
        this.statements.retireArtworkOverride.run(trackId, readAt)
      }
      const row = this.db
        .prepare('SELECT 1 FROM track_overrides WHERE track_id = ? AND updated_at <= ?')
        .get(trackId, readAt)
      if (row === undefined) return
      for (const field of fields) {
        if (field === 'artwork') continue
        this.clearOverrideColumn(trackId, WRITEBACK_TO_OVERRIDE_COLUMN[field], now)
      }
      this.db
        .prepare(`DELETE FROM track_overrides WHERE track_id = ? AND ${OVERRIDE_ROW_EMPTY}`)
        .run(trackId)
    })
    retire()
  }

  /**
   * Sets a track's cover override to a chosen image — **W16-9**, Decision A.
   *
   * `imageHash` is the SHA-256 the override-originals store keyed the full-res
   * bytes under, and `mime` their media type; the pair is what a flush needs to
   * write the front-cover frame. Upserts the row, so re-choosing a cover on a
   * track that already has one replaces it — the old hash is released by the next
   * originals-store GC once nothing references it. Album-granularity fan-out
   * (Decision C) is the caller's: it calls this once per selected track.
   */
  setArtworkOverride(trackId: number, imageHash: string, mime: string | null, now: number): void {
    this.statements.upsertArtworkOverride.run(trackId, imageHash, mime, now)
  }

  /**
   * Clears a track's cover on flush — **W16-9**, the tri-state's NULL-hash row.
   *
   * A present row with no `image_hash`: distinct from *absent* (no row, leave the
   * file's own cover) exactly as a text override distinguishes clear from absent.
   * Resolves to no cover now, and instructs the flush to strip the front cover.
   */
  clearArtworkOverride(trackId: number, now: number): void {
    this.statements.upsertArtworkOverride.run(trackId, null, null, now)
  }

  /** Drops the override row entirely — back to *absent*, the file's own cover. */
  removeArtworkOverride(trackId: number): void {
    this.statements.deleteArtworkOverride.run(trackId)
  }

  /**
   * Decision C's album fan-out in one transaction — **W16-10**. Sets the same
   * chosen cover on every track of a selection; a compilation whose tracks were
   * given different covers is the caller's concern, not this method's.
   */
  setArtworkOverrides(
    trackIds: readonly number[],
    imageHash: string,
    mime: string | null,
    now: number
  ): void {
    const unique = [...new Set(trackIds)]
    if (unique.length === 0) return
    this.db.transaction(() => {
      for (const trackId of unique) this.setArtworkOverride(trackId, imageHash, mime, now)
    })()
  }

  /** The batch tri-state *clear* — **W16-10**, one NULL-hash row per track. */
  clearArtworkOverrides(trackIds: readonly number[], now: number): void {
    const unique = [...new Set(trackIds)]
    if (unique.length === 0) return
    this.db.transaction(() => {
      for (const trackId of unique) this.clearArtworkOverride(trackId, now)
    })()
  }

  /** The batch *revert* — **W16-10**, drops the override row for every track. */
  removeArtworkOverrides(trackIds: readonly number[]): void {
    const unique = [...new Set(trackIds)]
    if (unique.length === 0) return
    this.db.transaction(() => {
      for (const trackId of unique) this.removeArtworkOverride(trackId)
    })()
  }

  /** A track's cover override, or `null` when it has none (absent). */
  getArtworkOverride(trackId: number): ArtworkOverride | null {
    const row = this.statements.findArtworkOverride.get(trackId) as
      { imageHash: string | null; mime: string | null } | undefined
    return row ?? null
  }

  /**
   * Every artwork override with the abs path the reconcile pass reads its file's
   * front cover from — **W16-9**. Bounded to override-carrying tracks (few), so
   * the reconcile reads covers only where one might have caught up.
   */
  listArtworkOverrideTargets(): ArtworkOverrideTarget[] {
    const rows = this.statements.listArtworkOverrideTargets.all() as Array<{
      trackId: number
      imageHash: string | null
      rootPath: string
      relPath: string
    }>
    const targets: ArtworkOverrideTarget[] = []
    for (const row of rows) {
      const absPath = toAbsPath(row.rootPath, row.relPath)
      if (absPath === null) continue
      targets.push({ trackId: row.trackId, imageHash: row.imageHash, absPath })
    }
    return targets
  }

  /**
   * The hashes a live override still names — the refcount source for the
   * originals-store GC. A clear row (NULL hash) references nothing, so a retired
   * or cleared override releases its bytes on the next sweep.
   */
  listReferencedOverrideImageHashes(): Set<string> {
    const rows = this.statements.listReferencedOverrideImageHashes.all() as Array<{
      imageHash: string
    }>
    return new Set(rows.map((row) => row.imageHash))
  }

  /**
   * Candidate tracks are ordered by stored root id and POSIX relative path.
   * Reconciliation uses this order for embedded and folder-art discovery.
   */
  listArtworkAlbums(albumIds?: readonly number[]): ArtworkAlbum[] {
    if (albumIds?.length === 0) return []
    const filter =
      albumIds && albumIds.length <= 500
        ? `WHERE al.id IN (${albumIds.map(() => '?').join(', ')})`
        : ''
    const params = filter === '' ? [] : [...albumIds!]
    const rows = this.db
      .prepare(
        `SELECT al.id AS albumId,
                al.artwork_hash AS artworkHash,
                t.id AS trackId,
                r.path AS rootPath,
                t.rel_path AS relPath
         FROM albums al
         JOIN tracks t ON t.album_id = al.id
         JOIN roots r ON r.id = t.root_id
         ${filter}
         ORDER BY al.id ASC, t.root_id ASC, t.rel_path COLLATE BINARY ASC, t.id ASC`
      )
      .all(...params) as Array<{
      albumId: number
      artworkHash: string | null
      trackId: number
      rootPath: string
      relPath: string
    }>

    const wanted = albumIds && filter === '' ? new Set(albumIds) : null
    const albums = new Map<number, ArtworkAlbum>()
    for (const row of rows) {
      if (wanted && !wanted.has(row.albumId)) continue
      const absPath = toAbsPath(row.rootPath, row.relPath)
      if (!absPath) continue
      const album =
        albums.get(row.albumId) ??
        ({
          albumId: row.albumId,
          artworkHash: row.artworkHash,
          tracks: []
        } satisfies ArtworkAlbum)
      album.tracks.push({ trackId: row.trackId, absPath })
      albums.set(row.albumId, album)
    }
    return [...albums.values()]
  }

  setAlbumArtwork(albumId: number, artworkHash: string | null): void {
    this.statements.setAlbumArtwork.run(artworkHash, albumId)
  }

  listReferencedArtworkHashes(): Set<string> {
    const rows = this.statements.listReferencedArtworkHashes.all() as Array<{
      artworkHash: string
    }>
    return new Set(rows.map((row) => row.artworkHash))
  }

  /**
   * Albums with tracks in or below a POSIX-relative directory.
   *
   * Folder artwork applies to descendants as well as direct children so an
   * album-level image can cover CD1/CD2 subdirectories.
   */
  listAlbumIdsUnderDirectories(rootId: number, directories: readonly string[]): Set<number> {
    const albumIds = new Set<number>()
    for (const directory of new Set(directories)) {
      const rows = this.statements.listAlbumsUnderDirectory.all({
        rootId,
        directory,
        prefix: `${directory}/`
      }) as Array<{ albumId: number }>
      for (const row of rows) albumIds.add(row.albumId)
    }
    return albumIds
  }
}

interface FilterSql {
  readonly ftsJoin: string
  readonly where: string
  readonly params: Record<string, string | number>
}

/**
 * Turns plain user text into ANDed literal FTS5 phrases, never query syntax.
 *
 * Terms shorter than a trigram are ignored when a longer term is present, so
 * natural searches such as "A Night" remain indexed rather than becoming an
 * impossible one-character MATCH.
 */
function ftsLiteral(text: string): string {
  const terms = text
    .split(/\s+/u)
    .filter((term) => [...term].length >= 3)
    .map((term) => `"${term.replaceAll('"', '""')}"`)
  return terms.join(' AND ')
}

/**
 * Constrains a dimension to a set of ids.
 *
 * The set arrives as a JSON array bound to one parameter and joined through
 * `json_each`, not as generated `@id0, @id1, …` placeholders. Two reasons: the
 * statement text no longer varies with the size of the selection, so SQLite's
 * statement cache holds one plan for every selection rather than one per arity;
 * and the 999-parameter limit stops being a ceiling the selection can reach.
 */
function addIdPredicate(
  predicates: string[],
  params: Record<string, string | number>,
  dimension: string,
  name: 'artistIds' | 'albumIds',
  ids: readonly number[] | undefined
): void {
  if (ids === undefined || ids.length === 0) return
  if (ids.length === 1) {
    predicates.push(`${dimension} = @${name}`)
    params[name] = ids[0] as number
    return
  }
  predicates.push(`${dimension} IN (SELECT value FROM json_each(@${name}))`)
  params[name] = JSON.stringify([...ids])
}

function buildFilter(filters: LibraryBrowseFilters): FilterSql {
  const predicates: string[] = []
  const params: Record<string, string | number> = {}

  if (filters.rootId !== undefined) {
    predicates.push('t.root_id = @rootId')
    params.rootId = filters.rootId
  }
  // A single id still becomes `= @id` rather than a one-element `IN`. SQLite
  // plans the equality against the index directly, and the facet dimensions are
  // the two predicates every browse query in the app carries — the common case
  // of one selected artist should not pay for a table-valued function.
  addIdPredicate(predicates, params, BROWSE_ARTIST_ID, 'artistIds', filters.artistIds)
  addIdPredicate(predicates, params, 't.album_id', 'albumIds', filters.albumIds)
  // The genre/tag dimension is a *string* set, not an id set: a file genre has no
  // numeric id, only the casefold key it shares with a user tag. A track matches
  // when it carries any of the keys in either vocabulary — `track_genres` by
  // `genre_key`, or `track_tags` by the joined `tags.key`. Two `IN` subqueries
  // ORed, both driven by one `json_each` over the same bound array.
  if (filters.tagKeys !== undefined && filters.tagKeys.length > 0) {
    predicates.push(
      `(t.id IN (SELECT track_id FROM track_genres
                 WHERE genre_key IN (SELECT value FROM json_each(@tagKeys)))
        OR t.id IN (SELECT tt.track_id FROM track_tags tt
                    JOIN tags gt ON gt.id = tt.tag_id
                    WHERE gt.key IN (SELECT value FROM json_each(@tagKeys))))`
    )
    params.tagKeys = JSON.stringify([...filters.tagKeys])
  }
  if (filters.searchText !== undefined) {
    predicates.push('tracks_fts MATCH @search')
    params.search = ftsLiteral(filters.searchText)
  }

  return {
    ftsJoin: filters.searchText === undefined ? '' : 'JOIN tracks_fts ON tracks_fts.rowid = t.id',
    where: predicates.length === 0 ? '' : `WHERE ${predicates.join(' AND ')}`,
    params
  }
}

function facetTotal(
  db: Database.Database,
  dimension: typeof BROWSE_ARTIST_ID | 't.album_id',
  filter: FilterSql,
  params: Record<string, string | number>
): number {
  const { total } = db
    .prepare(
      `SELECT count(*) AS total
       FROM (
         SELECT ${dimension}
         FROM tracks t
         ${filter.ftsJoin}
         LEFT JOIN albums al ON al.id = t.album_id
         ${filter.where}
           ${filter.where === '' ? 'WHERE' : 'AND'} ${dimension} IS NOT NULL
         GROUP BY ${dimension}
       ) facets`
    )
    .get(params) as { total: number }
  return total
}

export function toTrack(row: TrackRow): Track {
  return {
    id: row.id,
    rootId: row.rootId,
    // Never NULL in practice — `writeTrack` always supplies a title — but the
    // column permits it, and a row written by an older build might not have.
    title: row.title ?? '',
    artist: row.artist,
    album: row.album,
    albumArtist: row.albumArtist,
    trackNo: row.trackNo,
    discNo: row.discNo,
    year: row.year,
    durationSec: row.durationMs === null ? null : row.durationMs / 1000,
    codec: row.codec,
    encodedBytes: row.encodedBytes,
    sampleRateHz: row.sampleRate,
    channels: row.channels,
    bitDepth: row.bitDepth,
    // `NOT NULL DEFAULT 0` since migration 001, so the fallback is for a row a
    // hand-edited or partially-migrated database produced — the same defence
    // `title` gets above. Zero is also the honest answer for one: an unknown
    // play count and no play count are the same statement about the log.
    playCount: row.playCount ?? 0,
    lastPlayedAt: row.lastPlayedAt,
    // `=== 1` rather than a truthiness test, so a projection that ever stopped
    // selecting this column becomes `false` — the state that renders nothing —
    // instead of `undefined` leaking into a `v-if`.
    favorite: row.favorite === 1,
    modified: row.modified === 1,
    artwork: artworkUrls(row.artworkHash),
    rgTrackGainDb: row.rgTrackGain,
    rgTrackPeak: row.rgTrackPeak,
    rgAlbumGainDb: row.rgAlbumGain,
    rgAlbumPeak: row.rgAlbumPeak,
    rgSource: row.rgSource,
    rgStaged: row.rgStaged === 1
  }
}

/** Exported alongside `ALBUM_GROUP_PROJECTION`, which selects the hash it takes. */
export function artworkUrls(hash: string | null): Track['artwork'] {
  return {
    small: artworkUrl(hash, 'small'),
    large: artworkUrl(hash, 'large')
  }
}
