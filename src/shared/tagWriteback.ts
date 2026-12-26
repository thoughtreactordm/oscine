import type { ArtworkRef } from './artwork'
import { isTagFieldKey, type TagFieldKey, type TagFieldValue } from './tagFields'

export type { ArtworkRef } from './artwork'

/**
 * The pending-write diff model — **W16-1**, design authority D28.
 *
 * D7 keeps every tag correction in the database and never on disk: overrides in
 * `track_overrides`, the free-form layer in `track_tags`. D28 adds the one
 * deliberate exception — an operator-initiated, staged, atomic flush of those
 * layers back into the actual file tags. The unit that flush stages, reviews and
 * reports on is the **pending write**: for a single track, the field-level delta
 * between what its file currently holds and what the merged correction layers say
 * it should hold.
 *
 * ## Why the shape lives in `src/shared`
 *
 * A pending write is minted in the main process (the merge reads the database and
 * the file), reviewed in the renderer (W16-6 draws the diff), and flushed back in
 * the main process (W16-2 writes the bytes). Three consumers across the process
 * boundary means one contract, and `src/shared` is the only place that boundary
 * is allowed to be crossed — the same reason W15's tag wire shapes live in
 * `tags.ts`. Nothing here reaches for the database or the filesystem; those types
 * are the merge's own, in `src/main/library/writeback`.
 *
 * ## What a diff records, and why `current` is a fresh read
 *
 * Each field carries both sides: `current` is what the file holds *right now* —
 * read live at merge time, never the cached `tracks` row — and `proposed` is the
 * merged target. Keeping both is what lets the review surface show the operator a
 * before/after rather than a bare list of new values, and what lets the flush
 * skip a file whose bytes already match. Reading `current` from the file rather
 * than the row is the R7 guarantee: a file another tool edited out-of-band since
 * the last scan surfaces as a diff *against the file*, so the flush reconciles it
 * instead of clobbering it with a stale cached value.
 */

/**
 * One scalar field's before/after.
 *
 * `null` on either side means the field is absent — the file carries no such tag,
 * or the merge proposes clearing it. `changed` is the precomputed verdict so the
 * renderer never re-derives equality (and so a null-vs-null non-change is decided
 * once, in one place).
 */
export interface FieldDiff<T> {
  /** What the file holds now, from a fresh read. `null` when the file omits it. */
  readonly current: T | null
  /** What the merged correction layers say it should hold. `null` clears it. */
  readonly proposed: T | null
  /** Whether `proposed` differs from `current`. Precomputed by the merge. */
  readonly changed: boolean
  /**
   * Everything the file holds in this field, set on a changed field when `current`
   * is only part of it: every artist of a track that has several, a full release
   * date behind a year. The review shows this one, so that nothing is replaced
   * without having been on screen.
   */
  readonly currentFull?: string
}

/**
 * An artist's or album artist's before/after.
 *
 * The library knows one name per field, so a correction corrects the first.
 * `proposedNames` is set when the file keeps others apart from it, and is what the
 * write puts there: the corrected name, then the ones that were not corrected.
 */
export interface NameDiff extends FieldDiff<string> {
  readonly proposedNames?: readonly string[]
}

/**
 * One genre in a diff: its grouping identity and its display spelling.
 *
 * The same `{ key, label }` pair the rest of the app groups genres by — `key` is
 * the casefolded identity from `@shared/genre`'s `normalizeLabel`, `label` is the
 * spelling that key is written to the file with. A genre frame is a *set*, so a
 * genre diff compares lists of these rather than one string.
 */
export interface GenreValue {
  /** Casefolded, whitespace-collapsed grouping identity. */
  readonly key: string
  /** The display spelling written to the file for this key. */
  readonly label: string
}

/**
 * The genre field's before/after — multi-valued, unlike every other field.
 *
 * `current` is the file's present genre frame — every value of it, not only the
 * first one the library indexes — split the same way the scanner derives
 * `track_genres`. `proposed` is the merged set: the base genres (the
 * operator's `genre` override, or the file's own when there is none) with the
 * user/suggested tag layer unioned on and canonicalization applied. `changed` is
 * true when the two lists differ in identity *or* spelling *or* order — any of
 * which is a real change to the bytes.
 */
export interface GenreDiff {
  readonly current: readonly GenreValue[]
  readonly proposed: readonly GenreValue[]
  readonly changed: boolean
}

/**
 * The cover field's before/after — **W16-12**.
 *
 * Both sides are an {@link ArtworkRef}: a hash the renderer re-addresses as an
 * `oscine://` thumbnail, never the image bytes. A batch is thousands of tracks,
 * so inline payloads cannot cross this seam. `present: false` is "— none" on
 * the current side and "✕ remove" on the proposed side when the file had a
 * cover; `changed` is the same precomputed verdict every other field carries.
 */
export interface ArtworkDiff {
  readonly current: ArtworkRef
  readonly proposed: ArtworkRef
  readonly changed: boolean
}

/**
 * The generic fields' before/after — **W16-17**, Decision E's registry tier.
 *
 * Keyed by registry key, and carrying only the fields the track has a
 * correction for: a generic field with no `track_tag_overrides` row is not a
 * pending change, and reading all ~30 of them for every track in a batch would
 * be the cost the on-demand read exists to avoid. `current` is a fresh taglib
 * read (R7), both sides in the canonical per-kind form — `null` is the kind's
 * empty value (an unset flag reads as `null`, not `false`), a list compares by
 * ordered value. Only flushable fields appear: a held or read-only key is never
 * offered to the review.
 */
export type TagFieldDiffs = Readonly<Partial<Record<TagFieldKey, FieldDiff<TagFieldValue>>>>

/**
 * A track's complete pending write — every writable field's diff, plus the one
 * summary flag the review and flush both branch on.
 *
 * The grouped fields are named rather than a list so each keeps its own value
 * type and no consumer has to narrow a union to read a track number; the generic
 * fields sit in {@link TagFieldDiffs} by registry key. Artwork is a
 * {@link ArtworkDiff} of references, never bytes. `hasChanges` is true when any
 * field changed: a pending write with `hasChanges: false` is a track whose file
 * already matches its corrections, kept in the batch so the report can say
 * "nothing to do" rather than dropped and made invisible.
 */
export interface PendingWrite {
  readonly trackId: number
  readonly title: FieldDiff<string>
  readonly artist: NameDiff
  readonly albumArtist: NameDiff
  readonly album: FieldDiff<string>
  readonly trackNo: FieldDiff<number>
  readonly discNo: FieldDiff<number>
  readonly year: FieldDiff<number>
  readonly genres: GenreDiff
  readonly artwork: ArtworkDiff
  /** The generic fields with a correction standing (W16-17). */
  readonly fields: TagFieldDiffs
  /** True when at least one field's `changed` is set. */
  readonly hasChanges: boolean
  /**
   * Which of this track's standing corrections an agent made — **W24-8**,
   * `oscine-mcp` → D36.6. Absent when none did. Resolved when the review
   * loads, by a join against the agent journal, not stored on the overrides.
   */
  readonly agent?: AgentProvenance
  /**
   * The album this row's staged ReplayGain album gain belongs to — **W25-6**,
   * `oscine-replaygain` R21. Present only when the row changes the album gain
   * and the track sits in an album, so the review can warn when a selection
   * would leave that album with mixed album gains. Joined when the review
   * loads, like {@link agent}.
   */
  readonly replayGain?: ReplayGainRowContext
}

/** A review row's ReplayGain grouping — **W25-6**. */
export interface ReplayGainRowContext {
  readonly albumId: number
}

/**
 * The agent provenance of one track's corrections — **W24-8**.
 *
 * A field counts when its correction is still exactly what an agent changeset
 * left: an operator edit made after it, or a revert, takes the field out.
 */
export interface AgentProvenance {
  /** The writable fields whose current correction an agent made. */
  readonly fields: readonly WritebackField[]
  /** The changesets those corrections came from, ascending. */
  readonly changesetIds: readonly number[]
}

/**
 * The staged review surface — **W16-6**, design authority D28 → "Staged review UI".
 *
 * Everything below is the wire between the review surface (renderer) and the
 * flush (main): the field keys the operator selects, the batch they approve, and
 * the outcome each file comes back with. It sits in `src/shared` for the same
 * reason the diff above does — the review draws it, main flushes it, and the two
 * cannot be allowed to disagree about the shape.
 */

/**
 * The grouped writable fields of a pending write, as keys — the named members
 * of {@link PendingWrite}, minus its identity, generic and summary fields.
 */
export type GroupedWritebackField =
  | 'title'
  | 'artist'
  | 'albumArtist'
  | 'album'
  | 'trackNo'
  | 'discNo'
  | 'year'
  | 'genres'
  | 'artwork'

/**
 * The writable fields of a pending write, as keys — the unit the review selects
 * and deselects and the flush applies one at a time.
 *
 * The grouped names, plus every generic field by its registry key (W16-17) —
 * joined from the registry rather than listed here, so a field added there is a
 * selectable key without an edit to this file. A selection is a subset of these
 * per track; the flush writes a field's `proposed` value only when its key is
 * selected, and does not touch the file's own value for the rest.
 */
export type WritebackField = GroupedWritebackField | TagFieldKey

/**
 * Every grouped writable field, in the order the review surface lays out its
 * columns. The generic keys are the registry's (`TAG_FIELDS`), not repeated here.
 */
export const WRITEBACK_FIELDS: readonly GroupedWritebackField[] = [
  'title',
  'artist',
  'albumArtist',
  'album',
  'trackNo',
  'discNo',
  'year',
  'genres',
  'artwork'
]

const GROUPED_WRITEBACK_FIELD_SET: ReadonlySet<string> = new Set(WRITEBACK_FIELDS)

/** Whether a key is one of the grouped fields rather than a registry key. */
export function isGroupedWritebackField(key: string): key is GroupedWritebackField {
  return GROUPED_WRITEBACK_FIELD_SET.has(key)
}

/** Whether a key names any writable field — grouped, or a registry key. */
export function isWritebackField(key: string): key is WritebackField {
  return isGroupedWritebackField(key) || isTagFieldKey(key)
}

/** One field's diff, whichever tier it is in. `undefined` for a generic field with no correction. */
export function writebackFieldDiff(
  pending: PendingWrite,
  field: WritebackField
): FieldDiff<string | number> | GenreDiff | ArtworkDiff | FieldDiff<TagFieldValue> | undefined {
  return isGroupedWritebackField(field) ? pending[field] : pending.fields[field]
}

/**
 * A short stand-in for what the review showed for one field: both sides of its
 * diff, hashed.
 *
 * The renderer sends it back with the approval and main compares it with the diff
 * it re-derives, so a correction or a file that changed after the review was drawn
 * is refused rather than written unseen. It guards against that accident and not
 * against forgery, which is why a small hash that both processes can run will do:
 * main never writes a value it was sent.
 */
export function reviewedDiff(pending: PendingWrite, field: WritebackField): string {
  const text = JSON.stringify(writebackFieldDiff(pending, field) ?? null)
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i)
    a = Math.imul(a ^ unit, 2654435761)
    b = Math.imul(b ^ unit, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0')
}

/** The length of a {@link reviewedDiff}. */
export const REVIEWED_DIFF_LENGTH = 16

/**
 * The most tracks one preview or flush request may carry.
 *
 * Generous enough for the "multi-thousand-track" batch the review is built for —
 * and for an album/artist/whole-selection scope — while bounding the fresh file
 * reads a single request can trigger. A caller with more chunks against it.
 */
export const MAX_WRITEBACK_TRACKS = 50_000

/**
 * The five codecs D28 writes in v1; a file in any other format is refused with
 * `unsupported-format`. Shared so the agent's `list_tag_fields` (W24-4) can say
 * which formats a staged correction can reach without a copy of the list.
 */
export const WRITEBACK_CODECS = ['flac', 'mp3', 'vorbis', 'opus', 'aac'] as const

export type WritebackCodec = (typeof WRITEBACK_CODECS)[number]

/**
 * One track's approved fields to flush — the subset of {@link WRITEBACK_FIELDS}
 * the operator left checked after reviewing its diff.
 *
 * A field absent from `fields` keeps the file's current value even where its
 * diff changed. A track the operator deselected entirely is not sent at all —
 * the batch carries only the writes that were asked for.
 *
 * `reviewed` holds the {@link reviewedDiff} of each selected field. The renderer
 * always sends it, and the IPC boundary insists on it.
 */
export interface WritebackSelection {
  readonly trackId: number
  readonly fields: readonly WritebackField[]
  readonly reviewed?: Readonly<Partial<Record<WritebackField, string>>>
}

/**
 * Why a flush did not write one file — the renderer-safe mirror of the engine's
 * failure code.
 *
 * The engine's own `WriteOutcome` carries a `reason` string and the absolute
 * `path`, and neither crosses the boundary: the reason can quote an OS error
 * that names the file, and an absolute path never reaches the renderer by
 * standing invariant. Only the typed code survives — the part the report
 * branches on — and the detail is logged in main.
 *
 * `changed` is a refusal, not a fault: the correction or the file is no longer what
 * the review showed, so nothing was written and the row is worth another look.
 * `not-restored` is the one the operator has to act on: the write did not check
 * out and the original could not be put back over it.
 */
export type WritebackFailureCode =
  'unsupported-format' | 'changed' | 'write-failed' | 'verify-failed' | 'not-restored'

/**
 * One file's result, keyed by track for the renderer.
 *
 * `written` is a completed atomic write; `skipped` is a track whose selected
 * fields needed no change against a fresh read (the file already matched, or a
 * diff that changed at review time no longer does); `failed` carries only the
 * typed {@link WritebackFailureCode}. No path, no raw reason — see that type.
 * `keptAs` comes with `not-restored`: the name, without its folder, of the hidden
 * file beside the song that still holds the untouched original.
 */
export type WritebackOutcome =
  | { readonly trackId: number; readonly status: 'written' }
  | { readonly trackId: number; readonly status: 'skipped' }
  | {
      readonly trackId: number
      readonly status: 'failed'
      readonly code: WritebackFailureCode
      readonly keptAs?: string
    }

/**
 * Cumulative progress of a flush, pushed as it runs — the live half of the
 * review's feedback.
 *
 * Counts rather than per-file rows: the event is coalesced in main so a
 * multi-thousand batch cannot flood the renderer (the frozen-Cancel failure
 * mode), and the per-file detail lands once in the final {@link WritebackReport}.
 * `done` equals `written + skipped + failed`.
 */
export interface WritebackProgress {
  readonly done: number
  readonly total: number
  readonly written: number
  readonly skipped: number
  readonly failed: number
}

/**
 * The complete result of a flush — the per-file summary the review shows when
 * the batch finishes.
 *
 * Returned by `tagWriteback.apply` so a renderer that missed a coalesced
 * progress event still has every outcome. `total` is the number of selections
 * the batch was asked to write; `cancelled` is true when the operator stopped it
 * mid-batch, in which case `outcomes` covers only the files it reached.
 */
export interface WritebackReport {
  readonly total: number
  readonly written: number
  readonly skipped: number
  readonly failed: number
  readonly cancelled: boolean
  readonly outcomes: readonly WritebackOutcome[]
}
