import { ABSENT_ARTWORK, artworkRef, type ArtworkRef } from '@shared/artwork'
import { normalizeLabel, splitGenres } from '@shared/genre'
import {
  TAG_FIELDS,
  tagFieldValuesEqual,
  type TagFieldKey,
  type TagFieldValue
} from '@shared/tagFields'
import type { TagSource } from '@shared/tags'
import type {
  ArtworkDiff,
  FieldDiff,
  GenreDiff,
  GenreValue,
  NameDiff,
  PendingWrite,
  TagFieldDiffs
} from '@shared/tagWriteback'
import type { HeldNames, TrackTags } from '../metadata'
import type { TagOverrideMap } from '../overrides/tagOverrides'
import { canonicalTagValue, refusedTagField, type TagFieldValues } from './genericFields'

/**
 * The pending-write merge — **W16-1**, design authority D28.
 *
 * The pure half of the diff engine: given a track's fresh file tags and its
 * correction layers, it produces the `PendingWrite` W16-6 reviews and W16-2
 * flushes. Pure so it can be tested against synthesised inputs without a database
 * or a file on disk — the IO (resolving the path, reading the file, querying the
 * override and tag rows) is the orchestrator's in `differ.ts`, exactly the split
 * `metadata.ts` draws between `toTrackTags` and `readTrackTags`.
 *
 * ## Merge precedence (D28)
 *
 * Per field, the merged target is:
 *   1. `track_overrides` (D7, extended with `genre` and `year`) — a set override
 *      replaces the file's value outright, the way `title` already does.
 *   2. `track_tags` where `source IN ('user','suggested')` (W15) — the free-form
 *      user layer, which unions onto the genre frame.
 *   3. Canonicalization (W16-5) — normalises the resulting genre spellings.
 *
 * Scalar fields (title, artist, album, track, disc, year) stop at step 1: an
 * override wins, otherwise the file's own value stands and the field is unchanged.
 * An artist or album artist override wins over the first name only; the others a
 * file keeps apart from it stay.
 * Only genre reaches all three steps, because only genre is a set the layers
 * combine into rather than a single value one layer claims.
 *
 * ## The genre merge
 *
 * "Override replaces base, tags union on." The base genre set is the operator's
 * `genre` override split into a frame when set, and the file's own genre frame
 * otherwise, every value of it — the same `splitGenres` the scanner derives
 * `track_genres` with, so a flush written here and re-scanned round-trips to the
 * same set. The
 * user/suggested tags union on by key, contributing only genres the base does not
 * already carry. Canonicalization then rewrites spellings across the whole set.
 */

/**
 * A `track_overrides` row, or the all-null stand-in for a track that has none.
 *
 * Column names match the table (`artist_name`, `album_title`, `track_no`,
 * `disc_no`) so the orchestrator can hand a `SELECT *` row straight in. Every
 * column is nullable: a null is "no override for this field", which falls through
 * to the file's value.
 */
export interface TrackOverrideRow {
  readonly title: string | null
  readonly artist_name: string | null
  /** W16-14. `''` is a deliberate "no album artist" — the flush clears the frame. */
  readonly album_artist_name: string | null
  readonly album_title: string | null
  readonly track_no: number | null
  readonly disc_no: number | null
  readonly genre: string | null
  readonly year: number | null
}

/** No override row for the track: every field falls through to the file. */
export const NO_OVERRIDE: TrackOverrideRow = {
  title: null,
  artist_name: null,
  album_artist_name: null,
  album_title: null,
  track_no: null,
  disc_no: null,
  genre: null,
  year: null
}

/** One user-layer assignment the genre frame unions in — label and provenance. */
export interface WritebackUserTag {
  readonly label: string
  readonly source: TagSource
}

/**
 * The genre canonicalizer seam — **W16-5**.
 *
 * Takes the merged genre set and returns it with spellings normalised and any
 * aliased keys folded together. W16-1 wires it as an injected parameter with an
 * identity default (`identityCanonicalizer`) so the diff is complete and testable
 * before W16-5's alias/rules table exists; W16-5 supplies the real implementation
 * without this file changing.
 */
export type GenreCanonicalizer = (genres: readonly GenreValue[]) => readonly GenreValue[]

/** The default: no canonicalization. Deduped by the merge already, returned as-is. */
export const identityCanonicalizer: GenreCanonicalizer = (genres) => genres

/** Everything the merge needs for one track. All of it read fresh at merge time. */
export interface PendingWriteInput {
  readonly trackId: number
  /** A fresh read of the file's tags — never the cached `tracks` row (R7). */
  readonly file: TrackTags
  /** The track's override row, or {@link NO_OVERRIDE}. */
  readonly override: TrackOverrideRow
  /** The track's `user`/`suggested` tag assignments. */
  readonly userTags: readonly WritebackUserTag[]
  /**
   * The file's current front cover as a reference — **W16-12**. Read from the
   * file itself when the track has a cover correction, since that is what the
   * correction is judged against; otherwise the album's, which spares a picture
   * parse of every file in a multi-thousand batch. Absent when there is none.
   */
  readonly fileArtwork?: ArtworkRef
  /**
   * The W16-9 artwork override row, or `null` when the track has none. A row
   * with `imageHash === null` is the tri-state *clear*.
   */
  readonly artworkOverride?: {
    readonly imageHash: string | null
    readonly mime: string | null
  } | null
  /** Genre canonicalization (W16-5); defaults to identity. */
  readonly canonicalize?: GenreCanonicalizer
  /** The track's generic corrections (W16-17). Absent means none. */
  readonly tagOverrides?: TagOverrideMap
  /**
   * A fresh taglib read of the fields {@link flushableOverrideKeys} names — the
   * generic `current` side (R7). A key missing here reads as absent.
   */
  readonly fileFields?: TagFieldValues
}

/** Normalises an authored text override the way `readTrackTags` reads a file: trimmed, blank → null. */
function normaliseText(value: string | null): string | null {
  if (value === null) return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/** One scalar field: the override wins when set, otherwise the file's value stands. */
function scalarDiff<T extends string | number>(
  current: T | null,
  override: T | null
): FieldDiff<T> {
  const proposed = override ?? current
  const changed =
    typeof proposed === 'string' && (typeof current === 'string' || current === null)
      ? normaliseText(proposed) !== normaliseText(current)
      : proposed !== current
  return { current, proposed, changed }
}

/**
 * A name field: a scalar that the file may hold more of than the app reads.
 *
 * Correcting the first name keeps the others, because the operator was only ever
 * shown the first. Clearing the field clears them all.
 */
function nameDiff(
  current: string | null,
  override: string | null,
  held: HeldNames | undefined
): NameDiff {
  const diff = scalarDiff(current, override)
  if (!diff.changed || held === undefined) return diff
  const name = diff.proposed?.trim() ?? ''
  const rest = (held.values ?? []).slice(1).filter((value) => value !== name)
  return {
    ...diff,
    currentFull: held.shown,
    ...(name === '' || rest.length === 0 ? {} : { proposedNames: [name, ...rest] })
  }
}

/** The year: a full date in the file is replaced whole, so the review shows it whole. */
function yearDiff(
  file: Pick<TrackTags, 'year' | 'date'>,
  override: number | null
): FieldDiff<number> {
  const diff = scalarDiff(file.year, override)
  return diff.changed && file.date !== undefined ? { ...diff, currentFull: file.date } : diff
}

/** Split a genre string into the `{ key, label }` frame the diff carries. */
function frame(genre: string | null): GenreValue[] {
  return splitGenres(genre).map(({ key, genre: label }) => ({ key, label }))
}

/**
 * The file's whole genre frame, every value of it.
 *
 * The library indexes only the first value (`primaryGenre`), but a genre write
 * replaces the frame, so a diff against the first alone would drop the others
 * without ever showing them.
 */
function fileFrame(file: Pick<TrackTags, 'genre' | 'genres'>): GenreValue[] {
  const byKey = new Map<string, GenreValue>()
  for (const value of (file.genres ?? [file.genre]).flatMap(frame)) {
    if (!byKey.has(value.key)) byKey.set(value.key, value)
  }
  return [...byKey.values()]
}

/** Whether two genre frames differ in identity, spelling, or order. */
function genreFramesDiffer(a: readonly GenreValue[], b: readonly GenreValue[]): boolean {
  if (a.length !== b.length) return true
  return a.some((value, i) => value.key !== b[i].key || value.label !== b[i].label)
}

/**
 * The genre field: base (override or file), union the tags on by key, canonicalise.
 *
 * Base order is preserved and tags append in the order given, so the result is
 * deterministic. A tag whose key the base already carries is dropped — the base's
 * spelling wins — which is what makes the override "replace" and the tags "union
 * on" rather than fight over the same key.
 */
function genreDiff(input: PendingWriteInput): GenreDiff {
  const current = fileFrame(input.file)

  // Base: the override's genre frame when set, the file's own otherwise.
  const base = input.override.genre !== null ? frame(input.override.genre) : current

  const byKey = new Map<string, GenreValue>()
  for (const value of base) if (!byKey.has(value.key)) byKey.set(value.key, value)
  for (const tag of input.userTags) {
    const norm = normalizeLabel(tag.label)
    if (norm !== null && !byKey.has(norm.key)) byKey.set(norm.key, norm)
  }

  const canonicalize = input.canonicalize ?? identityCanonicalizer
  const proposed = canonicalize([...byKey.values()])

  return { current, proposed, changed: genreFramesDiffer(current, proposed) }
}

/**
 * The cover field: the override wins when present (set or clear), otherwise
 * the file's own cover stands. Compared by hash, not mime — the same image
 * bytes are the same cover regardless of how a tagger labelled them.
 */
function artworkDiff(
  file: ArtworkRef,
  override: { readonly imageHash: string | null; readonly mime: string | null } | null | undefined
): ArtworkDiff {
  const current = file
  const proposed =
    override === null || override === undefined
      ? current
      : artworkRef(override.imageHash, override.mime)
  return {
    current,
    proposed,
    changed: current.present !== proposed.present || current.hash !== proposed.hash
  }
}

/**
 * The generic keys a track's corrections name that the flush may write — the
 * set the differ reads from the file and {@link computePendingWrite} diffs, in
 * registry order. A correction under a held key is left standing and out of
 * the review: it is not a pending write until its field is admitted. Read-only
 * keys are not excluded (D37 Decision B): their rows come only from ReplayGain
 * staging and are reviewed like any other correction.
 */
export function flushableOverrideKeys(overrides: TagOverrideMap | undefined): TagFieldKey[] {
  if (overrides === undefined || overrides.size === 0) return []
  return TAG_FIELDS.map((field) => field.key as TagFieldKey).filter(
    (key) => overrides.has(key) && refusedTagField([key]) === null
  )
}

/**
 * The generic fields: a correction replaces the file's value outright, like the
 * grouped scalars, compared in the canonical per-kind form on both sides.
 */
function tagFieldDiffs(input: PendingWriteInput): TagFieldDiffs {
  const overrides = input.tagOverrides
  const diffs: Partial<Record<TagFieldKey, FieldDiff<TagFieldValue>>> = {}
  if (overrides === undefined) return diffs
  const flushable = new Set(flushableOverrideKeys(overrides))
  for (const field of TAG_FIELDS) {
    const key = field.key as TagFieldKey
    if (!flushable.has(key)) continue
    const current = canonicalTagValue(field, input.fileFields?.get(key) ?? null)
    const proposed = canonicalTagValue(field, overrides.get(key) ?? null)
    diffs[key] = { current, proposed, changed: !tagFieldValuesEqual(field, current, proposed) }
  }
  return diffs
}

/**
 * Merges one track's correction layers into its pending write.
 *
 * The single entry point: every field's diff, plus the `hasChanges` summary the
 * review and flush branch on.
 */
export function computePendingWrite(input: PendingWriteInput): PendingWrite {
  const { file, override } = input

  const title = scalarDiff(file.title, override.title)
  const artist = nameDiff(file.artist, override.artist_name, file.artists)
  const albumArtist = nameDiff(file.albumArtist, override.album_artist_name, file.albumArtists)
  const album = scalarDiff(file.album, override.album_title)
  const trackNo = scalarDiff(file.trackNo, override.track_no)
  const discNo = scalarDiff(file.discNo, override.disc_no)
  const year = yearDiff(file, override.year)
  const genres = genreDiff(input)
  const artwork = artworkDiff(input.fileArtwork ?? ABSENT_ARTWORK, input.artworkOverride)
  const fields = tagFieldDiffs(input)

  const hasChanges =
    title.changed ||
    artist.changed ||
    albumArtist.changed ||
    album.changed ||
    trackNo.changed ||
    discNo.changed ||
    year.changed ||
    genres.changed ||
    artwork.changed ||
    Object.values(fields).some((diff) => diff?.changed === true)

  return {
    trackId: input.trackId,
    title,
    artist,
    albumArtist,
    album,
    trackNo,
    discNo,
    year,
    genres,
    artwork,
    fields,
    hasChanges
  }
}

/** A `track_overrides` column name a re-scan can retire. */
export type ReconcilableOverrideColumn = keyof TrackOverrideRow

/**
 * Re-scan reconciliation — **W16-7**, design authority D28.
 *
 * The set override columns whose value a freshly-scanned file now already holds,
 * and which a re-scan therefore retires: once the source reads back the
 * correction, the override has done its job, and a wiped-and-re-scanned library
 * must read clean with an empty `track_overrides`.
 *
 * "File == override" is decided column by column with the *same* equality
 * {@link computePendingWrite} uses — scalar identity, and genre by framed set
 * (key and spelling, order-sensitive) — so what a re-scan retires is exactly what
 * the review would show as no pending change, and the two can never disagree
 * about a field. A column with no override set is never returned: only a
 * correction the file has caught up to is redundant, never the file's own value.
 *
 * Note genre is compared against the override's frame alone, ignoring the
 * user/suggested tag layer: those union *on top* of the base either way, so an
 * override genre the file already carries is redundant regardless of them —
 * retiring it leaves the merged write unchanged.
 */
export function redundantOverrideColumns(
  file: TrackTags,
  override: TrackOverrideRow
): ReconcilableOverrideColumn[] {
  const redundant: ReconcilableOverrideColumn[] = []
  if (override.title !== null && normaliseText(override.title) === normaliseText(file.title)) {
    redundant.push('title')
  }
  if (
    override.artist_name !== null &&
    normaliseText(override.artist_name) === normaliseText(file.artist)
  ) {
    redundant.push('artist_name')
  }
  if (
    override.album_artist_name !== null &&
    normaliseText(override.album_artist_name) === normaliseText(file.albumArtist)
  ) {
    redundant.push('album_artist_name')
  }
  if (
    override.album_title !== null &&
    normaliseText(override.album_title) === normaliseText(file.album)
  ) {
    redundant.push('album_title')
  }
  if (override.track_no !== null && override.track_no === file.trackNo) redundant.push('track_no')
  if (override.disc_no !== null && override.disc_no === file.discNo) redundant.push('disc_no')
  if (override.year !== null && override.year === file.year) redundant.push('year')
  if (override.genre !== null && !genreFramesDiffer(frame(override.genre), fileFrame(file))) {
    redundant.push('genre')
  }
  return redundant
}
