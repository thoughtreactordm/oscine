import { computed, ref } from 'vue'
import type { ReplayGainStageResult } from '@shared/library'
import { MAX_OVERRIDE_TRACKS } from '@shared/overrides'
import type {
  PendingWrite,
  WritebackField,
  WritebackOutcome,
  WritebackProgress,
  WritebackReport,
  WritebackSelection
} from '@shared/tagWriteback'
import {
  buildSelections,
  carriedSelection,
  changedFields,
  filterByProvenance,
  isAgentRow,
  overallState,
  partialAlbumsAfterApply,
  rememberChoices,
  selectionSummary,
  splitAlbums,
  stageNotice,
  type CheckState,
  type ProvenanceFilter,
  type ReviewChoices,
  type SelectionMap,
  type SplitAlbum
} from '../panels/tools/tagWritebackModel'

/**
 * The staged review surface's state — **W16-6**. The thin, reactive half: it
 * holds the scope, the loaded diffs, the checkbox selection and the flush's
 * progress and report, and delegates every decision worth testing to the pure
 * {@link tagWritebackModel}. Scope travels through here rather than the route
 * because a batch can be a set of thousands of ids — too large for a query param.
 *
 * Apart from the Pinia store that wires it to the real bridge, and free of the
 * `@renderer` alias, so the order things arrive in can be tested in plain Node.
 */
export type ReviewStatus = 'idle' | 'loading' | 'reviewing' | 'applying' | 'done' | 'error'

/** What the review calls. The store binds these to IPC; a test hands in fakes. */
export interface TagWritebackDeps {
  readonly bridge: {
    pending(): Promise<PendingWrite[]>
    apply(selections: readonly WritebackSelection[]): Promise<WritebackReport>
    cancelApply(): Promise<unknown>
    onApplyProgress(listener: (progress: WritebackProgress) => void): unknown
  }
  readonly discard: (trackIds: readonly number[]) => Promise<unknown>
  readonly stageComputedReplayGain: () => Promise<ReplayGainStageResult>
  /** The library's rows moved: the track lists and facets reload. */
  readonly markChanged: () => void
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function createTagWritebackState(deps: TagWritebackDeps) {
  const { bridge, markChanged } = deps
  const status = ref<ReviewStatus>('idle')
  const errorMessage = ref<string | null>(null)
  /** A step beside the review itself failed; the rows on screen still stand. */
  const notice = ref<string | null>(null)
  const pendingWrites = ref<PendingWrite[]>([])
  const selection = ref<SelectionMap>(new Map())
  const progress = ref<WritebackProgress | null>(null)
  const report = ref<WritebackReport | null>(null)
  /** Every row, or only the agent-staged ones (W24-8, D36.6). */
  const provenanceFilter = ref<ProvenanceFilter>('all')
  /** The last "Stage measured ReplayGain" pass, as one line (W25-6). */
  const stageMessage = ref<string | null>(null)
  const staging = ref(false)
  /** Albums the last flush left with mixed album gains (W25-6, R21). */
  const partialAlbums = ref<SplitAlbum[]>([])

  /**
   * What was checked and what was not, kept while the tool is closed and across
   * every reload. The rows are replaced each time, and a field the operator turned
   * down must not come back checked. Not reactive: nothing draws it.
   */
  const choices: ReviewChoices = new Map()

  /** Swaps in freshly loaded rows, with every earlier choice still standing. */
  function showRows(pendings: PendingWrite[]): void {
    pendingWrites.value = pendings
    selection.value = carriedSelection(pendings, choices)
  }

  // A review opened while an earlier one is still resolving must not have its
  // slower predecessor land on top of it — each carries its own sequence.
  let reviewSeq = 0

  const summary = computed(() => selectionSummary(pendingWrites.value, selection.value))
  const agentCount = computed(() => pendingWrites.value.filter(isAgentRow).length)
  /**
   * The rows the grid draws. With no agent rows left (a reload after Apply or
   * a revert) the filter falls back to everything rather than an empty grid.
   * The selection is the whole batch's either way: a row hidden by the filter
   * keeps its checks, and Apply writes what is checked.
   */
  const visibleWrites = computed(() =>
    filterByProvenance(pendingWrites.value, agentCount.value === 0 ? 'all' : provenanceFilter.value)
  )
  const headerState = computed<CheckState>(() => overallState(visibleWrites.value, selection.value))
  const hasChanges = computed(() => pendingWrites.value.length > 0)
  /** Albums the current selection would split (W25-6, R21). */
  const splitWarnings = computed(() => splitAlbums(pendingWrites.value, selection.value))
  const canApply = computed(
    () => status.value !== 'applying' && !discarding.value && summary.value.tracks > 0
  )
  const discarding = ref(false)
  const outcomeByTrack = computed(() => {
    const map = new Map<number, WritebackOutcome>()
    for (const outcome of report.value?.outcomes ?? []) map.set(outcome.trackId, outcome)
    return map
  })

  /** The proxied selection set for a track, created empty on first touch. */
  function selectedSet(trackId: number): Set<WritebackField> {
    if (!selection.value.has(trackId)) selection.value.set(trackId, new Set())
    // Read back through the reactive Map so mutations trigger effects.
    return selection.value.get(trackId) as Set<WritebackField>
  }

  /**
   * Loads every unwritten correction — the review's default (**W16-6**).
   *
   * No scope to assemble: the edits the operator has made accumulate in the
   * correction layer, and this is the whole of them. An empty result is "nothing
   * to write", shown as such rather than as an error.
   */
  async function reviewPending(): Promise<void> {
    if (status.value === 'applying') return
    const seq = ++reviewSeq
    status.value = 'loading'
    errorMessage.value = null
    report.value = null
    progress.value = null
    partialAlbums.value = []
    rememberChoices(choices, pendingWrites.value, selection.value)
    showRows([])
    try {
      const pendings = await bridge.pending()
      if (seq !== reviewSeq) return
      showRows(pendings)
      status.value = 'reviewing'
    } catch (error) {
      if (seq !== reviewSeq) return
      status.value = 'error'
      errorMessage.value = error instanceof Error ? error.message : 'Could not build the review.'
    }
  }

  /**
   * Stages every finished measurement into the correction layer, then reloads
   * the review — **W25-6**, `oscine-replaygain` D37. Main applies Decisions C
   * (whole albums), D (fill gaps) and E (no Opus peaks). The rows land in the
   * same review as any correction, and nothing reaches a file until Apply.
   */
  async function stageReplayGain(): Promise<void> {
    if (status.value === 'applying' || staging.value) return
    staging.value = true
    stageMessage.value = null
    try {
      stageMessage.value = stageNotice(await deps.stageComputedReplayGain())
    } catch (error) {
      stageMessage.value =
        error instanceof Error ? error.message : 'Could not stage measured ReplayGain.'
      return
    } finally {
      staging.value = false
    }
    markChanged()
    await reviewPending()
  }

  function setField(trackId: number, field: WritebackField, on: boolean): void {
    const set = selectedSet(trackId)
    if (on) set.add(field)
    else set.delete(field)
  }

  function toggleField(trackId: number, field: WritebackField): void {
    const set = selectedSet(trackId)
    if (set.has(field)) set.delete(field)
    else set.add(field)
  }

  /** Flips a whole row: select all its changed fields, or clear them. */
  function toggleRow(trackId: number): void {
    const pending = pendingWrites.value.find((p) => p.trackId === trackId)
    if (!pending) return
    const changed = changedFields(pending)
    const set = selectedSet(trackId)
    const allOn = changed.every((field) => set.has(field))
    for (const field of changed) {
      if (allOn) set.delete(field)
      else set.add(field)
    }
  }

  /** Selects or clears every changed field across the rows the filter shows. */
  function setAll(on: boolean): void {
    for (const pending of visibleWrites.value) {
      const set = selectedSet(pending.trackId)
      if (on) for (const field of changedFields(pending)) set.add(field)
      else set.clear()
    }
  }

  /** Flushes the selected batch, then holds the per-file report. */
  async function apply(): Promise<void> {
    if (!canApply.value) return
    const selections = buildSelections(pendingWrites.value, selection.value)
    if (selections.length === 0) return
    const seq = ++reviewSeq
    // R21: the partial-album summary is judged against the batch as sent, so
    // hold it before the reload below replaces the rows and the selection.
    const sentWrites = pendingWrites.value
    const sentSelection = new Map(
      [...selection.value].map(([trackId, fields]) => [trackId, new Set(fields)])
    )
    partialAlbums.value = []
    status.value = 'applying'
    notice.value = null
    report.value = null
    progress.value = { done: 0, total: selections.length, written: 0, skipped: 0, failed: 0 }
    let outcomes: readonly WritebackOutcome[]
    try {
      report.value = await bridge.apply(selections)
      outcomes = report.value.outcomes
    } catch (error) {
      if (seq !== reviewSeq) return
      // It may have stopped part way, so say so over the rows as they are now.
      notice.value = `The write-back stopped: ${reason(error)}`
      status.value = 'reviewing'
      await reviewPending()
      return
    }
    if (seq !== reviewSeq) return
    partialAlbums.value = partialAlbumsAfterApply(sentWrites, sentSelection, outcomes)
    status.value = 'done'
    // Written and skipped tracks have had their overrides retired in main, so
    // they leave the pending list; failures keep theirs. Refetch to drop them
    // while keeping the report banner, and bump the library so the track lists
    // clear the "modified" marks this flush resolved.
    markChanged()
    rememberChoices(choices, pendingWrites.value, selection.value)
    try {
      const next = await bridge.pending()
      if (seq !== reviewSeq) return
      showRows(next)
    } catch (error) {
      if (seq !== reviewSeq) return
      // The write is done, so this must not read as if it had failed. The
      // rows that landed are taken off by hand; the rest are as they were.
      const landed = new Set(
        outcomes.filter((outcome) => outcome.status !== 'failed').map((outcome) => outcome.trackId)
      )
      showRows(pendingWrites.value.filter((pending) => !landed.has(pending.trackId)))
      notice.value = `The write finished, but the list could not be refreshed: ${reason(error)}`
    }
  }

  /**
   * Discards the edits of every row loaded, which is what the confirmation
   * counted — reverts them to the files. The escape hatch when the accumulated set
   * is not what was wanted.
   */
  async function discardAll(): Promise<void> {
    if (status.value === 'applying' || discarding.value) return
    discarding.value = true
    notice.value = null
    try {
      const trackIds = pendingWrites.value.map((pending) => pending.trackId)
      for (let from = 0; from < trackIds.length; from += MAX_OVERRIDE_TRACKS) {
        await deps.discard(trackIds.slice(from, from + MAX_OVERRIDE_TRACKS))
      }
    } catch (error) {
      // Part of it may have gone through, so the rows are read again either way.
      notice.value = `Your edits could not all be discarded: ${reason(error)}`
    } finally {
      discarding.value = false
    }
    markChanged()
    await reviewPending()
  }

  /** Asks main to stop the running flush; the awaited apply resolves cancelled. */
  function cancel(): void {
    if (status.value === 'applying') void bridge.cancelApply()
  }

  function reset(): void {
    reviewSeq += 1
    status.value = 'idle'
    errorMessage.value = null
    notice.value = null
    choices.clear()
    showRows([])
    progress.value = null
    report.value = null
    provenanceFilter.value = 'all'
    stageMessage.value = null
    partialAlbums.value = []
    reviewSeq += 1
  }

  // Live progress for the running flush — subscribed for the store's lifetime,
  // writing only `progress`, and only while a flush is in flight.
  bridge.onApplyProgress((next) => {
    progress.value = next
  })

  return {
    status,
    errorMessage,
    notice,
    pendingWrites,
    visibleWrites,
    agentCount,
    provenanceFilter,
    selection,
    progress,
    report,
    summary,
    headerState,
    hasChanges,
    canApply,
    outcomeByTrack,
    splitWarnings,
    partialAlbums,
    stageMessage,
    staging,
    stageReplayGain,
    reviewPending,
    setField,
    toggleField,
    toggleRow,
    setAll,
    apply,
    cancel,
    discardAll,
    reset
  }
}
