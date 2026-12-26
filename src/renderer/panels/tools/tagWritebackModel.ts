import type {
  FieldDiff,
  GenreValue,
  PendingWrite,
  WritebackOutcome,
  WritebackSelection
} from '@shared/tagWriteback'
import {
  WRITEBACK_FIELDS,
  isGroupedWritebackField,
  reviewedDiff,
  writebackFieldDiff,
  type GroupedWritebackField,
  type WritebackField
} from '@shared/tagWriteback'
import { TAG_FIELDS, type TagFieldDef, type TagFieldValue } from '@shared/tagFields'
import type { ArtworkRef } from '@shared/artwork'
import {
  REPLAYGAIN_MIXED_ALBUM_DESELECT_DB,
  type ReplayGainStageResult,
  type ReplayGainStageSkipReason
} from '@shared/library'
import { formatTagValue } from '../tagFieldForm'

/**
 * The staged review's selection model — **W16-6**, the pure half.
 *
 * Everything the review surface reasons about that is not Vue: which fields a
 * pending write changed, the default all-selected state, the batch the checkbox
 * state resolves to, and the summaries the header and per-row controls read.
 * Kept out of the store so it is testable without Pinia or a browser — the same
 * split `listViewport`'s `visibleRange` draws for the geometry.
 */

/** Per-track selection: the field keys the operator has left checked. */
export type SelectionMap = Map<number, Set<WritebackField>>

/**
 * The human name each grouped field wears in the diff table's column and cells.
 * A generic field wears its registry label instead — see {@link fieldLabel}.
 */
export const FIELD_LABELS: Record<GroupedWritebackField, string> = {
  title: 'Title',
  artist: 'Artist',
  albumArtist: 'Album artist',
  album: 'Album',
  trackNo: 'Track №',
  discNo: 'Disc №',
  year: 'Year',
  genres: 'Genres',
  artwork: 'Cover'
}

/**
 * A pending write's generic diff for one registry key. Read through a string
 * index so a registry entry a test adds (not in {@link TagFieldKey}) resolves
 * the same way a shipped one does.
 */
function genericDiff(pending: PendingWrite, key: string): FieldDiff<TagFieldValue> | undefined {
  return (pending.fields as Readonly<Record<string, FieldDiff<TagFieldValue> | undefined>>)[key]
}

/** Whether one field of a pending write differs from the file — the `changed` flag. */
export function fieldChanged(pending: PendingWrite, field: WritebackField): boolean {
  return writebackFieldDiff(pending, field)?.changed ?? false
}

/** Every writable key in canonical order: the grouped columns, then the registry's. */
function orderedFields(registry: readonly TagFieldDef[]): WritebackField[] {
  return [...WRITEBACK_FIELDS, ...registry.map((field) => field.key as WritebackField)]
}

/**
 * A pending write's changed fields, in canonical order — grouped first, then
 * generic in registry order (**W16-18**: the review selects both tiers).
 */
export function changedFields(
  pending: PendingWrite,
  registry: readonly TagFieldDef[] = TAG_FIELDS
): WritebackField[] {
  return orderedFields(registry).filter((field) => fieldChanged(pending, field))
}

/**
 * The diff grid's columns: every grouped field, as before, then only the
 * generic fields some track in the batch actually changes. The registry has
 * some thirty keys, and a column per key would bury the handful in play.
 */
export function reviewColumns(
  pendings: readonly PendingWrite[],
  registry: readonly TagFieldDef[] = TAG_FIELDS
): WritebackField[] {
  const generic = registry
    .filter((field) =>
      pendings.some((pending) => fieldChanged(pending, field.key as WritebackField))
    )
    .map((field) => field.key as WritebackField)
  return [...WRITEBACK_FIELDS, ...generic]
}

/** A column's heading: the grouped label, or the registry's for a generic key. */
export function fieldLabel(
  field: WritebackField,
  registry: readonly TagFieldDef[] = TAG_FIELDS
): string {
  if (isGroupedWritebackField(field)) return FIELD_LABELS[field]
  return registry.find((entry) => entry.key === field)?.label ?? field
}

/**
 * The default selection when a review opens: every changed field of every track.
 *
 * The strongest reading of D28's "explicit and staged" is still that the
 * operator's first act is to *deselect*, not to hunt for what to turn on — the
 * batch they reviewed is the batch they meant, minus anything they vetoed.
 */
export function initialSelection(
  pendings: readonly PendingWrite[],
  registry: readonly TagFieldDef[] = TAG_FIELDS
): SelectionMap {
  const map: SelectionMap = new Map()
  for (const pending of pendings) {
    const fields = new Set(changedFields(pending, registry))
    // Decision D: a file's own album gain that the measurement disagrees with
    // is offered, not pre-checked. The operator opts in per row.
    if (isMixedAlbumOverwrite(pending)) {
      fields.delete('replayGainAlbumGain')
      fields.delete('replayGainAlbumPeak')
    }
    map.set(pending.trackId, fields)
  }
  return map
}

/** What the operator last had a field at, and the diff they were looking at. */
interface FieldChoice {
  readonly checked: boolean
  readonly reviewed: string
}

/** Every choice the review has shown, by track and field, for the life of the store. */
export type ReviewChoices = Map<number, Map<WritebackField, FieldChoice>>

/** Writes down how each field on screen is checked, before the rows are replaced. */
export function rememberChoices(
  choices: ReviewChoices,
  pendings: readonly PendingWrite[],
  selection: SelectionMap
): void {
  for (const pending of pendings) {
    const row = choices.get(pending.trackId) ?? new Map<WritebackField, FieldChoice>()
    for (const field of changedFields(pending)) {
      row.set(field, {
        checked: selection.get(pending.trackId)?.has(field) ?? false,
        reviewed: reviewedDiff(pending, field)
      })
    }
    choices.set(pending.trackId, row)
  }
}

/**
 * The selection for freshly loaded rows: {@link initialSelection}, except where the
 * operator has already chosen.
 *
 * A field they unchecked stays unchecked, whatever its value is by now. Checking it
 * again for them would write a correction they turned down. One they checked stays
 * checked while it shows the same diff; a new diff starts from the default, which
 * is what keeps a row that is offered but not pre-checked from slipping in on an
 * older yes.
 */
export function carriedSelection(
  pendings: readonly PendingWrite[],
  choices: ReviewChoices
): SelectionMap {
  const selection = initialSelection(pendings)
  for (const pending of pendings) {
    const fields = selection.get(pending.trackId)
    for (const [field, choice] of choices.get(pending.trackId) ?? []) {
      if (!choice.checked) fields?.delete(field)
      else if (fieldChanged(pending, field) && choice.reviewed === reviewedDiff(pending, field)) {
        fields?.add(field)
      }
    }
  }
  return selection
}

/**
 * Whether a row would overwrite an album gain the file already carries with a
 * measured one that differs by more than
 * {@link REPLAYGAIN_MIXED_ALBUM_DESELECT_DB} — **W25-6**, `oscine-replaygain`
 * Decision D. Staging stores no "deselected" flag; this comparison of the
 * staged value with the file's fresh read is the whole of that state.
 */
export function isMixedAlbumOverwrite(pending: PendingWrite): boolean {
  const diff = genericDiff(pending, 'replayGainAlbumGain')
  if (diff === undefined || !diff.changed) return false
  const { current, proposed } = diff
  if (typeof current !== 'number' || typeof proposed !== 'number') return false
  return Math.abs(proposed - current) > REPLAYGAIN_MIXED_ALBUM_DESELECT_DB
}

/**
 * One album whose staged ReplayGain album gain would not land on every track
 * that needs it — **W25-6**, `oscine-replaygain` R21.
 */
export interface SplitAlbum {
  readonly albumId: number
  /** The album's title as the rows carry it, for the warning's text. */
  readonly title: string
  /** Rows in the review that change this album's gain. */
  readonly total: number
  /** Of those, the rows whose album gain lands (selected, or written). */
  readonly landing: number
}

/** The review rows that change an album gain, grouped by album. */
function albumGainGroups(pendings: readonly PendingWrite[]): Map<number, PendingWrite[]> {
  const groups = new Map<number, PendingWrite[]>()
  for (const pending of pendings) {
    const albumId = pending.replayGain?.albumId
    if (albumId === undefined) continue
    if (genericDiff(pending, 'replayGainAlbumGain')?.changed !== true) continue
    const group = groups.get(albumId)
    if (group === undefined) groups.set(albumId, [pending])
    else group.push(pending)
  }
  return groups
}

/** The albums where some, but not all, rows' album gain lands. */
function partialGroups(
  pendings: readonly PendingWrite[],
  lands: (pending: PendingWrite) => boolean
): SplitAlbum[] {
  const out: SplitAlbum[] = []
  for (const [albumId, group] of albumGainGroups(pendings)) {
    const landing = group.filter(lands).length
    if (landing === 0 || landing === group.length) continue
    const first = group[0]!
    const title = first.album.current ?? first.album.proposed ?? `Album ${albumId}`
    out.push({ albumId, title, total: group.length, landing })
  }
  return out
}

/**
 * The albums the current selection splits — **W25-6**, R21. Some rows of the
 * album have their album gain checked and some do not, so a flush would leave
 * the album with two album gains. Staging is album-whole (Decision C), so a
 * split only ever comes from the review: a deselected row, or a Decision D row
 * left unchecked while the rest of its album goes.
 *
 * Nothing selected for an album is not a split: the files keep what they have.
 */
export function splitAlbums(
  pendings: readonly PendingWrite[],
  selection: SelectionMap
): SplitAlbum[] {
  return partialGroups(
    pendings,
    (pending) => selection.get(pending.trackId)?.has('replayGainAlbumGain') ?? false
  )
}

/**
 * The albums a finished flush left partial — **W25-6**, R21's apply summary.
 * Computed against the batch as it was *sent* (the review reloads afterwards),
 * an album gain lands where it was selected and its file came back written or
 * skipped. A failure, a deselected row, or a file a cancelled flush never
 * reached all leave that track behind. Album-atomic flush is deliberately not
 * attempted: it would need multi-file rollback, which the writer does not do.
 */
export function partialAlbumsAfterApply(
  pendings: readonly PendingWrite[],
  selection: SelectionMap,
  outcomes: readonly WritebackOutcome[]
): SplitAlbum[] {
  const status = new Map(outcomes.map((outcome) => [outcome.trackId, outcome.status]))
  return partialGroups(pendings, (pending) => {
    if (!(selection.get(pending.trackId)?.has('replayGainAlbumGain') ?? false)) return false
    const outcome = status.get(pending.trackId)
    return outcome === 'written' || outcome === 'skipped'
  })
}

/** How many rows a flush refused because they were no longer what the review showed. */
export function changedSinceReview(outcomes: readonly WritebackOutcome[]): number {
  return outcomes.filter((outcome) => outcome.status === 'failed' && outcome.code === 'changed')
    .length
}

/** The hidden files that hold the originals a flush could not put back. */
export function notRestoredFiles(outcomes: readonly WritebackOutcome[]): string[] {
  return outcomes.flatMap((outcome) =>
    outcome.status === 'failed' && outcome.keptAs !== undefined ? [outcome.keptAs] : []
  )
}

/** What a skipped album's reason means, for the stage notice. */
export const STAGE_SKIP_LABELS: Record<ReplayGainStageSkipReason, string> = {
  unmeasured: 'not fully measured yet',
  failed: 'a track failed to measure',
  'missing-album-gain': 'no album gain was finished',
  'nothing-measured': 'already tagged, nothing measured',
  'not-found': 'no longer in the library'
}

/**
 * The one-line notice a "Stage measured ReplayGain" pass leaves — **W25-6**.
 * Says what was staged and why albums were skipped, grouped by reason so a
 * library of half-measured albums reads as one clause, not hundreds.
 */
export function stageNotice(result: ReplayGainStageResult): string {
  const parts: string[] = []
  if (result.stagedTracks === 0) parts.push('Nothing measured to stage')
  else {
    const tracks = `${result.stagedTracks} track${result.stagedTracks === 1 ? '' : 's'}`
    const albums =
      result.stagedAlbums > 0
        ? ` across ${result.stagedAlbums} album${result.stagedAlbums === 1 ? '' : 's'}`
        : ''
    parts.push(`Staged ${tracks}${albums}`)
  }
  const byReason = new Map<ReplayGainStageSkipReason, number>()
  for (const skip of result.skipped) byReason.set(skip.reason, (byReason.get(skip.reason) ?? 0) + 1)
  for (const [reason, count] of byReason) {
    parts.push(`${count} album${count === 1 ? '' : 's'} skipped: ${STAGE_SKIP_LABELS[reason]}`)
  }
  return parts.join(' · ')
}

/**
 * The batch to flush: every track with at least one selected field, fields in
 * canonical order.
 *
 * A track the operator deselected entirely is dropped — the wire carries only
 * the writes that were asked for, which is what {@link WritebackSelection}'s
 * contract promises main. Each field goes with a mark of the diff it was approved
 * from, so main can refuse one that has changed since.
 */
export function buildSelections(
  pendings: readonly PendingWrite[],
  selection: SelectionMap,
  registry: readonly TagFieldDef[] = TAG_FIELDS
): WritebackSelection[] {
  const order = orderedFields(registry)
  const out: WritebackSelection[] = []
  for (const pending of pendings) {
    const selected = selection.get(pending.trackId)
    if (selected === undefined || selected.size === 0) continue
    const fields = order.filter((field) => selected.has(field))
    if (fields.length === 0) continue
    const reviewed: Partial<Record<WritebackField, string>> = {}
    for (const field of fields) reviewed[field] = reviewedDiff(pending, field)
    out.push({ trackId: pending.trackId, fields, reviewed })
  }
  return out
}

/** How many tracks and fields the current selection would write. */
export interface SelectionSummary {
  readonly tracks: number
  readonly fields: number
}

export function selectionSummary(
  pendings: readonly PendingWrite[],
  selection: SelectionMap
): SelectionSummary {
  let tracks = 0
  let fields = 0
  for (const pending of pendings) {
    const size = selection.get(pending.trackId)?.size ?? 0
    if (size > 0) {
      tracks += 1
      fields += size
    }
  }
  return { tracks, fields }
}

/** A checkbox's three states — the row and header controls are tri-state. */
export type CheckState = 'all' | 'some' | 'none'

/** A row's state: `all`/`some`/`none` of its *changed* fields selected. */
export function rowState(pending: PendingWrite, selection: SelectionMap): CheckState {
  const changed = changedFields(pending)
  if (changed.length === 0) return 'none'
  const selected = selection.get(pending.trackId)
  const on = selected ? changed.filter((field) => selected.has(field)).length : 0
  if (on === 0) return 'none'
  return on === changed.length ? 'all' : 'some'
}

/** The whole batch's state, for the header's select-all control. */
export function overallState(
  pendings: readonly PendingWrite[],
  selection: SelectionMap
): CheckState {
  let anyOn = false
  let anyOff = false
  for (const pending of pendings) {
    const state = rowState(pending, selection)
    if (state === 'some') return 'some'
    if (state === 'all') anyOn = true
    else anyOff = true
    if (anyOn && anyOff) return 'some'
  }
  if (!anyOn) return 'none'
  return anyOff ? 'some' : 'all'
}

/** The label a diff row identifies its track by, derived from the diff itself. */
export interface RowLabel {
  readonly primary: string
  readonly secondary: string
}

export function rowLabel(pending: PendingWrite): RowLabel {
  const title = pending.title.current ?? pending.title.proposed
  const artist = pending.artist.current ?? pending.artist.proposed
  return { primary: title ?? `Track ${pending.trackId}`, secondary: artist ?? '' }
}

/** A scalar field's display: an em dash stands in for an absent value. */
export function formatScalar(value: string | number | null): string {
  return value === null ? '—' : String(value)
}

/** A genre frame's display: its labels, comma-joined, or an em dash when empty. */
export function formatGenres(values: readonly GenreValue[]): string {
  return values.length === 0 ? '—' : values.map((value) => value.label).join(', ')
}

/**
 * A cover reference's display when there is no thumbnail to draw.
 *
 * `—` is none (the file has no cover). `✕ remove` is a proposed clear: the
 * file has a cover and the override strips it.
 */
export function formatArtwork(
  ref: ArtworkRef,
  role: 'current' | 'proposed',
  other: ArtworkRef
): string {
  if (ref.present) return ref.mime ?? 'cover'
  if (role === 'proposed' && other.present) return '✕ remove'
  return '—'
}

/** One field's before/after as display strings, for a diff cell. */
export interface FieldText {
  readonly current: string
  readonly proposed: string
}

export function fieldText(
  pending: PendingWrite,
  field: WritebackField,
  registry: readonly TagFieldDef[] = TAG_FIELDS
): FieldText {
  if (!isGroupedWritebackField(field)) {
    const def = registry.find((entry) => entry.key === field)
    const diff = genericDiff(pending, field)
    if (def === undefined || diff === undefined) return { current: '—', proposed: '—' }
    return {
      current: formatTagValue(def, diff.current),
      proposed: formatTagValue(def, diff.proposed)
    }
  }
  switch (field) {
    case 'title':
      return {
        current: formatScalar(pending.title.current),
        proposed: formatScalar(pending.title.proposed)
      }
    case 'artist':
      return {
        current: formatScalar(pending.artist.currentFull ?? pending.artist.current),
        proposed: pending.artist.proposedNames?.join('; ') ?? formatScalar(pending.artist.proposed)
      }
    case 'albumArtist':
      return {
        current: formatScalar(pending.albumArtist.currentFull ?? pending.albumArtist.current),
        proposed:
          pending.albumArtist.proposedNames?.join('; ') ??
          formatScalar(pending.albumArtist.proposed)
      }
    case 'album':
      return {
        current: formatScalar(pending.album.current),
        proposed: formatScalar(pending.album.proposed)
      }
    case 'trackNo':
      return {
        current: formatScalar(pending.trackNo.current),
        proposed: formatScalar(pending.trackNo.proposed)
      }
    case 'discNo':
      return {
        current: formatScalar(pending.discNo.current),
        proposed: formatScalar(pending.discNo.proposed)
      }
    case 'year':
      return {
        current: formatScalar(pending.year.currentFull ?? pending.year.current),
        proposed: formatScalar(pending.year.proposed)
      }
    case 'genres':
      return {
        current: formatGenres(pending.genres.current),
        proposed: formatGenres(pending.genres.proposed)
      }
    case 'artwork':
      return {
        current: formatArtwork(pending.artwork.current, 'current', pending.artwork.proposed),
        proposed: formatArtwork(pending.artwork.proposed, 'proposed', pending.artwork.current)
      }
  }
}

/**
 * The review's provenance filter — **W24-8**, `oscine-mcp` → D36.6: every row,
 * or only the rows whose standing correction an agent changeset left.
 */
export type ProvenanceFilter = 'all' | 'agent'

/** Whether an agent made any of this row's current corrections. */
export function isAgentRow(pending: PendingWrite): boolean {
  return (pending.agent?.fields.length ?? 0) > 0
}

/** The rows the filter shows, in the review's order. */
export function filterByProvenance(
  pendings: readonly PendingWrite[],
  filter: ProvenanceFilter
): PendingWrite[] {
  return filter === 'all' ? [...pendings] : pendings.filter(isAgentRow)
}

/**
 * The agent badge's tooltip: which fields an agent staged, and from which
 * changesets — the ids Settings → Agent access lists and reverts by.
 */
export function agentBadgeTitle(pending: PendingWrite): string {
  const agent = pending.agent
  if (agent === undefined || agent.fields.length === 0) return ''
  const fields = agent.fields.map((field) => fieldLabel(field)).join(', ')
  const ids = agent.changesetIds.map((id) => `#${id}`).join(', ')
  const noun = agent.changesetIds.length === 1 ? 'changeset' : 'changesets'
  return `Staged by an agent (${noun} ${ids}): ${fields}`
}
