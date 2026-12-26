import { extname } from 'node:path'
import {
  ByteVector,
  Mpeg4AppleDataBoxFlagType,
  Mpeg4AppleTag,
  Mpeg4BoxType,
  Picture,
  PictureType,
  StringType,
  TagTypes,
  type File as TagFile,
  type IPicture
} from 'node-taglib-sharp'
import { sniffImageMime } from '@shared/artwork'
import type { TagFieldKey, TagFieldPatch, TagFieldValue } from '@shared/tagFields'
import type {
  FieldDiff,
  GenreValue,
  GroupedWritebackField,
  NameDiff,
  PendingWrite,
  WritebackCodec,
  WritebackField
} from '@shared/tagWriteback'
import { applyTagFields, tagAccessContext } from './genericFields'

/**
 * The per-codec tag writer — **W16-3**, design authority `oscine-tag-writeback`
 * → "The write engine". Owns **R6 (tag-write corruption)**'s field-mapping half;
 * `engine.ts` owns the atomic-IO half.
 *
 * ## Per-codec writers, behind one interface
 *
 * D28 wants "per-codec writers behind one interface: an ID3v2 writer for mp3/aac
 * and a Vorbis-comment writer for flac/vorbis/opus". `node-taglib-sharp` already
 * *is* that interface: its `Tag` abstraction routes one set of setters to the tag
 * family a container actually uses — ID3v2 on an mp3, a Xiph comment on a
 * flac/ogg/opus, and the iTunes atoms on an mp4/m4a (which is how the v1 "aac"
 * codec is actually stored, MP4-wrapped, not as raw ADTS with an ID3 tail). The
 * per-codec decision that remains in *our* code is therefore not a second write
 * path per family — that would duplicate identical setter calls and diverge from
 * the exact CombinedTag path the W16-3 corpus gate proves green on all five
 * codecs — but two things this file owns:
 *
 *   1. **The in-set gate.** {@link resolveCodecWriter} maps a file's extension to
 *      one of the five v1 codecs, or refuses. "Refuses out-of-set formats
 *      explicitly" is a literal acceptance criterion — a `.wav` or a `.wma` must
 *      never reach the container.
 *   2. **The field mapping.** {@link applyWritableTags} sets exactly the scalar
 *      fields the diff models, plus the artwork intent when it is not
 *      `unchanged`. A field the flush does not change, custom frames, and
 *      ReplayGain unless a staged ReplayGain field names it, survive the write
 *      untouched — the corpus's `preserved:*` checks. Pictures follow Decision
 *      B: replace or clear only the front cover, leave the rest.
 *
 * The `tagFamily` each writer declares is documentation of the routing above and
 * the label a per-file report names; the bytes are written through the container
 * taglib opened, which is what makes the routing correct rather than asserted.
 */

/** The five codecs D28 writes in v1. Anything else is refused. */
export type { WritebackCodec }

/** The tag family a codec's container stores its tags in. */
export type TagFamily = 'vorbis' | 'id3v2' | 'mp4'

/** One codec's write descriptor: what it is, and which tag family it routes to. */
export interface CodecWriter {
  readonly codec: WritebackCodec
  readonly tagFamily: TagFamily
}

/**
 * Extension → codec, the explicit in-set gate.
 *
 * Keyed by the lower-cased extension `node:path` reports (leading dot included).
 * The set mirrors the W16-3 corpus's five files plus the obvious container
 * variants: `.oga` is Ogg-Vorbis and `.mp4` is an MP4/AAC the same way `.m4a`
 * is. An `.ogg` carrying Opus still writes a Xiph comment — the tag family is
 * right regardless of which codec the Ogg wraps — so the reported `codec` label
 * is a best-effort read of the extension while the write itself is not.
 */
const BY_EXTENSION: ReadonlyMap<string, CodecWriter> = new Map([
  ['.flac', { codec: 'flac', tagFamily: 'vorbis' }],
  ['.mp3', { codec: 'mp3', tagFamily: 'id3v2' }],
  ['.ogg', { codec: 'vorbis', tagFamily: 'vorbis' }],
  ['.oga', { codec: 'vorbis', tagFamily: 'vorbis' }],
  ['.opus', { codec: 'opus', tagFamily: 'vorbis' }],
  ['.m4a', { codec: 'aac', tagFamily: 'mp4' }],
  ['.mp4', { codec: 'aac', tagFamily: 'mp4' }]
])

/**
 * The codec writer for a path, or `null` when the format is out of the v1 set.
 *
 * `null` is the explicit refusal the engine turns into an `unsupported-format`
 * outcome — the write never opens the file, so a format we cannot round-trip is
 * rejected before a single byte is at risk.
 */
export function resolveCodecWriter(absPath: string): CodecWriter | null {
  return BY_EXTENSION.get(extname(absPath).toLowerCase()) ?? null
}

/**
 * What a flush does to the front-cover picture — **W16-11**, Decision B.
 *
 * Bytes live here, on the engine input, never on a `PendingWrite`: the review
 * carries an `ArtworkRef` (W16-12) and the apply path resolves the override
 * store fresh (R7) into this intent. `unchanged` is the default and the only
 * value that must not even assign `tag.pictures`.
 */
export type ArtworkWriteIntent =
  | { readonly kind: 'unchanged' }
  | { readonly kind: 'clear' }
  | { readonly kind: 'set'; readonly bytes: Uint8Array; readonly mime: string }

/** The no-op artwork intent — omit pictures entirely. */
export const ARTWORK_UNCHANGED: ArtworkWriteIntent = { kind: 'unchanged' }

/**
 * The resolved target values a flush writes into a file's tags.
 *
 * Every tag here is optional, and omitted means *untouched*: the writer never
 * assigns it, so the file keeps exactly what it holds. That matters because the
 * reader these values come from is lossy — one artist, one genre value, a year
 * out of a full date — so a value written back "unchanged" is not unchanged.
 * `null` clears. A rip, which authors the file, sets them all.
 */
export interface WritableTags {
  readonly title?: string | null
  /** One name, or every name the field is to hold, in order. */
  readonly artist?: string | readonly string[] | null
  readonly album?: string | null
  readonly trackNo?: number | null
  readonly discNo?: number | null
  readonly year?: number | null
  readonly albumArtist?: string | readonly string[] | null
  /** The genre frame, written as one delimited string. Empty clears. */
  readonly genres?: readonly GenreValue[]
  /** Front-cover intent, resolved from the override store at apply time. */
  readonly artwork: ArtworkWriteIntent
  /**
   * The generic fields to write, by registry key (W16-17). Exactly the keys
   * present are assigned — a value sets, `null` clears — and every other generic
   * frame is left as the file holds it. Omitted or empty writes none.
   */
  readonly fields?: TagFieldPatch
}

/**
 * The genre frame as the one delimited string a scan reads back to the same set.
 *
 * The app reads a file's genres as `splitGenres(primaryGenre(common.genre))`: the
 * *first* genre value, then split on `;`, `/`, `,`. Writing one native frame per
 * genre therefore loses everything after the first on the next scan, so the only
 * form that survives the app's own pipeline is a single `'; '`-joined value — the
 * same convention the W16-3 corpus documents and verifies. An empty frame yields
 * an empty list, which clears the tag.
 */
export function writtenGenreValue(genres: readonly GenreValue[]): string[] {
  return genres.length === 0 ? [] : [genres.map((genre) => genre.label).join('; ')]
}

/**
 * The names a field is to hold. A blank one (`''`, "no artist") clears the frame
 * rather than writing an empty value a tagger would still show as present.
 */
export function writtenNames(names: string | readonly string[] | null): string[] {
  const list = typeof names === 'string' ? [names.trim()] : [...(names ?? [])]
  return list.filter((name) => name !== '')
}

/**
 * Writes several names as several values in an mp4. taglib's own setter joins them
 * into one string, which would read back as a single long name.
 */
function separateMp4Names(file: TagFile, box: ByteVector, names: readonly string[]): void {
  if (names.length < 2) return
  const tag = file.getTag(TagTypes.Apple, false)
  if (!(tag instanceof Mpeg4AppleTag)) return
  tag.setQuickTimeData(
    box,
    names.map((name) => ByteVector.fromString(name, StringType.UTF8)),
    Mpeg4AppleDataBoxFlagType.ContainsText
  )
}

/**
 * Sets the fields present on `desired` and, when asked, the front-cover picture.
 *
 * Only what `desired` carries is assigned; an omitted field is left as the file
 * holds it, second artists, second genres and full dates included. A `null`
 * clears the field: an empty string or list, or `0`, are node-taglib-sharp's
 * "unset" for these, and the app reader normalises a blank read back to `null`
 * besides. {@link ARTWORK_UNCHANGED} likewise never assigns `tag.pictures`, so
 * back covers, booklet scans and artist images survive a scalar-only flush by
 * construction. `set` / `clear` replace or remove only the front-cover slot
 * (Decision B). Generic fields (W16-17) are written only for the keys in
 * `desired.fields`, through the registry's taglib property — on an Opus file,
 * ReplayGain gains as `R128_*` (D37 Decision E). Any custom frame, and every
 * ReplayGain key not in `desired.fields`, remains untouched.
 */
export function applyWritableTags(file: TagFile, desired: WritableTags): void {
  const tag = file.tag
  if (desired.title !== undefined) tag.title = desired.title ?? ''
  if (desired.artist !== undefined) {
    const names = writtenNames(desired.artist)
    tag.performers = names
    separateMp4Names(file, Mpeg4BoxType.ART, names)
  }
  if (desired.albumArtist !== undefined) {
    const names = writtenNames(desired.albumArtist)
    tag.albumArtists = names
    separateMp4Names(file, Mpeg4BoxType.AART, names)
  }
  if (desired.album !== undefined) tag.album = desired.album ?? ''
  if (desired.genres !== undefined) tag.genres = writtenGenreValue(desired.genres)
  if (desired.year !== undefined) tag.year = desired.year ?? 0
  if (desired.trackNo !== undefined) tag.track = desired.trackNo ?? 0
  if (desired.discNo !== undefined) tag.disc = desired.discNo ?? 0
  // Apple's `covr` holds pictures without a type, and taglib calls each a front.
  const typed = ((file.tagTypes ?? TagTypes.None) & TagTypes.Apple) === 0
  applyArtwork(tag, desired.artwork, typed)
  if (desired.fields !== undefined) applyTagFields(tag, desired.fields, tagAccessContext(file))
}

/**
 * The front-cover slot Decision B writes and clears.
 *
 * A typed {@link PictureType.FrontCover} (ID3 APIC type 3 / Vorbis picture type
 * 3) always counts. A file carrying exactly one {@link PictureType.Other}
 * picture treats it as the de-facto front — the common single-cover case an
 * older tagger left untyped, and the same rule the read-path front-cover
 * resolver uses. A lone picture typed something else (back cover, disc
 * label) is not a front cover and is left alone.
 */
function isFrontCoverSlot(picture: IPicture, all: readonly IPicture[]): boolean {
  if (picture.type === PictureType.FrontCover) return true
  return all.length === 1 && picture.type === PictureType.Other
}

/**
 * Decision B: replace or remove only the front-cover slot; never assign on
 * `unchanged`. In a container that does not type its pictures (`typed` false) the
 * first is the cover, so a set replaces that one and keeps the rest. A clear takes
 * them all: whichever was left would be the cover.
 */
function applyArtwork(
  tag: { pictures: IPicture[] },
  intent: ArtworkWriteIntent,
  typed: boolean
): void {
  if (intent.kind === 'unchanged') return

  const existing = tag.pictures ?? []
  const kept =
    typed || intent.kind === 'clear'
      ? existing.filter((picture) => !isFrontCoverSlot(picture, existing))
      : existing.slice(1)

  if (intent.kind === 'clear') {
    tag.pictures = kept
    return
  }

  const front = Picture.fromFullData(
    ByteVector.fromByteArray(intent.bytes),
    PictureType.FrontCover,
    intent.mime,
    'cover'
  )
  tag.pictures = [front, ...kept]
}

/**
 * Maps a W16-9 artwork override (or its absence) onto an engine intent.
 *
 * This is the R7 fresh-read for the binary payload: the apply path asks the
 * override row and the originals store *now*, never bytes the review held.
 * No row is `unchanged`; a row with `imageHash === null` is `clear`; a row
 * with a hash is `set` once the original bytes are in hand. A missing original
 * throws rather than skipping — writing the file without the cover the operator
 * chose would pass scalar verify and silently drop the correction.
 */
export async function resolveArtworkIntent(input: {
  readonly override: { readonly imageHash: string | null; readonly mime: string | null } | null
  readonly readOriginal: (hash: string) => Promise<Uint8Array | null>
}): Promise<ArtworkWriteIntent> {
  if (input.override === null) return ARTWORK_UNCHANGED
  if (input.override.imageHash === null) return { kind: 'clear' }

  const bytes = await input.readOriginal(input.override.imageHash)
  if (bytes === null || bytes.byteLength === 0) {
    throw new Error(
      `artwork original ${input.override.imageHash} is missing from the override store`
    )
  }
  const mime = input.override.mime ?? sniffImageMime(bytes)
  if (mime === null) {
    throw new Error(`artwork original ${input.override.imageHash} has no usable MIME type`)
  }
  return { kind: 'set', bytes, mime }
}

/**
 * The bridge from a reviewed pending write (W16-1) to the engine's input.
 *
 * A `PendingWrite` carries both sides of every field; the flush wants only the
 * `proposed` side of the ones that change the file. Kept here so the engine's
 * public input is the small {@link WritableTags} and not the whole diff.
 */
export function writableTagsFromPending(pending: PendingWrite): WritableTags {
  return changedTags(pending, () => true)
}

function proposedNames(diff: NameDiff): string | readonly string[] | null {
  return diff.proposedNames ?? diff.proposed
}

/**
 * Every field that `include` admits and whose value actually changes the file,
 * at its `proposed` value. The rest are omitted, so the writer never assigns them.
 */
function changedTags(
  pending: PendingWrite,
  include: (field: WritebackField) => boolean
): WritableTags {
  const writes = (field: Exclude<GroupedWritebackField, 'artwork'>): boolean =>
    pending[field].changed && include(field)
  return {
    ...(writes('title') ? { title: pending.title.proposed } : {}),
    ...(writes('artist') ? { artist: proposedNames(pending.artist) } : {}),
    ...(writes('albumArtist') ? { albumArtist: proposedNames(pending.albumArtist) } : {}),
    ...(writes('album') ? { album: pending.album.proposed } : {}),
    ...(writes('trackNo') ? { trackNo: pending.trackNo.proposed } : {}),
    ...(writes('discNo') ? { discNo: pending.discNo.proposed } : {}),
    ...(writes('year') ? { year: pending.year.proposed } : {}),
    ...(writes('genres') ? { genres: pending.genres.proposed } : {}),
    // Artwork bytes never live on the pending write; the apply path overlays a
    // freshly resolved intent, and only when the review selected the field (R7,
    // W16-12) — see {@link TagWritebackService}.
    artwork: ARTWORK_UNCHANGED,
    fields: changedTagFields(pending, include)
  }
}

/**
 * The generic fields to write: every diffed key that `include` admits and whose
 * value actually changes the file, at its `proposed` value. An unchanged or
 * excluded key is omitted, so the writer never assigns it.
 */
function changedTagFields(
  pending: PendingWrite,
  include: (key: TagFieldKey) => boolean
): TagFieldPatch {
  const fields: Partial<Record<TagFieldKey, TagFieldValue | null>> = {}
  for (const [key, diff] of Object.entries(pending.fields) as Array<
    [TagFieldKey, FieldDiff<TagFieldValue> | undefined]
  >) {
    if (diff !== undefined && diff.changed && include(key)) fields[key] = diff.proposed
  }
  return fields
}

/**
 * A flush target honouring the review's per-field selection — **W16-6**.
 *
 * Only a selected field that changes the file is written, at its `proposed`
 * value from the pending write the flush re-derived at apply time (R7). Every
 * other field is omitted rather than written back at its `current` value: that
 * value is what the app's reader made of the tag, and rewriting it would cut a
 * second artist, a second genre or a full date the operator never touched.
 */
export function writableTagsFromSelection(
  pending: PendingWrite,
  selected: ReadonlySet<WritebackField>
): WritableTags {
  return changedTags(pending, (field) => selected.has(field))
}

/**
 * Whether a selection still changes anything against a freshly re-derived diff.
 *
 * True when at least one selected field is genuinely changed in `pending`. False
 * is the flush's "skip this file" signal: every selected field already matches
 * the bytes on disk — either the file always did, or an out-of-band edit made it
 * so since review — so writing would be a no-op and the report says `skipped`.
 */
export function selectionChangesFile(
  pending: PendingWrite,
  selected: ReadonlySet<WritebackField>
): boolean {
  if (selected.has('title') && pending.title.changed) return true
  if (selected.has('artist') && pending.artist.changed) return true
  if (selected.has('albumArtist') && pending.albumArtist.changed) return true
  if (selected.has('album') && pending.album.changed) return true
  if (selected.has('trackNo') && pending.trackNo.changed) return true
  if (selected.has('discNo') && pending.discNo.changed) return true
  if (selected.has('year') && pending.year.changed) return true
  if (selected.has('genres') && pending.genres.changed) return true
  if (selected.has('artwork') && pending.artwork.changed) return true
  return Object.keys(changedTagFields(pending, (key) => selected.has(key))).length > 0
}
