import { computed, ref, type Ref } from 'vue'

/**
 * Arbitrary multi-selection over any virtualized, windowed list.
 *
 * The selection is a set of row ids and never a set of rows. That is the whole
 * design: a row is a transient thing a panel borrows from main and gives back,
 * so a selection made of rows would be destroyed by the page cache doing its
 * job, and a selection made of positions would be destroyed by a re-sort. Ids
 * survive both, and they are also what M4 needs to hand a playlist.
 *
 * The cost of that choice is that a set of ids has no order and no positions.
 * Order is recovered on demand from main (`resolveSelection`), and positions are
 * only ever needed for two rows — the focus and the anchor — each of which is
 * carried as an id/index pair and re-adopted when its page happens to arrive.
 *
 * Nothing here knows what a row *is*. The song list, the artist pane and the
 * album pane are three windows over three differently-ordered id spaces, and one
 * of them behaving differently under Shift would be the kind of inconsistency a
 * user reads as a bug — so all three drive this same module rather than three
 * plausible re-implementations of it.
 *
 * Kept free of Vue components, IPC and the store so the semantics below can be
 * driven against a synthetic 100k-row source in a plain unit test.
 */

/**
 * What a click or keypress means.
 *
 * - `replace` — the plain case: this row becomes the selection and the anchor.
 * - `toggle` — Ctrl: flip this row, leave the rest of a disjoint set alone.
 * - `range` — Shift: the inclusive span from the anchor becomes the selection.
 * - `extend` — Ctrl+Shift: add that span, keeping everything already selected.
 */
export type SelectionIntent = 'replace' | 'toggle' | 'range' | 'extend'

/** Just the modifier flags, so callers can pass a real event or a literal. */
export interface SelectionModifiers {
  readonly ctrlKey?: boolean
  readonly metaKey?: boolean
  readonly shiftKey?: boolean
}

/**
 * `metaKey` counts as `ctrlKey`. Oscine targets Windows and Linux, where the
 * distinction does not arise, and accepting both costs one comparison rather
 * than a platform branch this file would otherwise have to grow later.
 */
export function selectionIntent(modifiers: SelectionModifiers): SelectionIntent {
  const toggling = modifiers.ctrlKey === true || modifiers.metaKey === true
  if (modifiers.shiftKey === true) return toggling ? 'extend' : 'range'
  return toggling ? 'toggle' : 'replace'
}

/**
 * Whether this click is the one that activates a row.
 *
 * The second of a run and no other. `detail` goes on counting, so "two or more"
 * makes a triple click activate twice, and where activating adds to a playlist or
 * the queue that is the track in there twice.
 *
 * Only a plain click: a modified double-click is a selection gesture, since
 * Ctrl+clicking the same row twice is how an overshot toggle is undone.
 */
export function clickActivates(intent: SelectionIntent, detail: number): boolean {
  return intent === 'replace' && detail === 2
}

/**
 * Where a navigation key moves the focus, or `null` when the key is not a
 * navigation key and the event should be left alone.
 *
 * Split out as a pure function because it is entirely arithmetic, and
 * arithmetic that is wrong at the ends of a 100k-row list is invisible until
 * someone presses End.
 *
 * Addresses rows by offset, not by display position, which is why the track
 * list's album headers cost it nothing: a header is not a track, so arrow keys
 * walk straight past one.
 */
export function nextFocusIndex(
  key: string,
  current: number | null,
  total: number,
  rowsPerPage: number
): number | null {
  if (total <= 0) return null

  const last = total - 1
  const clamp = (index: number): number => Math.min(last, Math.max(0, index))
  const stride = Math.max(1, rowsPerPage)

  switch (key) {
    // With nothing selected, every key lands on the first row rather than
    // guessing at an anchor the user never set.
    case 'ArrowDown':
      return current === null ? 0 : clamp(current + 1)
    case 'ArrowUp':
      return current === null ? 0 : clamp(current - 1)
    case 'PageDown':
      return current === null ? 0 : clamp(current + stride)
    case 'PageUp':
      return current === null ? 0 : clamp(current - stride)
    case 'Home':
      return 0
    case 'End':
      return last
    default:
      return null
  }
}

/** A row as this module needs to see it: an id at a position. */
interface IdentifiedRow {
  readonly id: number
}

export interface IndexedSelectionDeps {
  /** Row id at a loaded position, or `undefined` when its page is not held. */
  idAt: (index: number) => number | undefined
  /**
   * Ids for an inclusive index range under the current ordering, in list order.
   * Must not load or retain rows — that is the point of it existing.
   */
  fetchIdRange: (first: number, last: number) => Promise<number[]>
  /** Orders an arbitrary id set the way the list would. */
  orderIds: (ids: readonly number[]) => Promise<number[]>
  /** Ordering generation. A change invalidates every index in flight. */
  ordering: () => number
  /** Row count under the current ordering. */
  total: () => number
}

export function createIndexedSelection(deps: IndexedSelectionDeps) {
  /**
   * Membership, and the only authoritative part of the selection.
   *
   * A reactive `Set` rather than a replaced-on-write one so a toggle wakes the
   * rows that actually changed. Replacing it would invalidate every `has` in
   * the viewport on every Ctrl+click.
   */
  const ids = ref(new Set<number>()) as Ref<Set<number>>

  /**
   * Where the keyboard is, and where a range is measured from.
   *
   * Two pairs, not two numbers: a re-sort moves rows without telling us where
   * they went, so each is an id that survives and an index that does not.
   * `invalidateIndices` drops the indices; `adoptPage` re-adopts them.
   */
  const focusIndex = ref<number | null>(null)
  const focusId = ref<number | null>(null)
  const anchorIndex = ref<number | null>(null)
  const anchorId = ref<number | null>(null)

  /**
   * Which gestures are still wanted, and in what order they take effect.
   *
   * Two rows on different pages answer in whatever order main does, and the
   * selection is what a Delete or a drag acts on, so it has to end up as the
   * gestures were made. One that replaces the selection bumps `epoch`, and anything
   * older that is still being resolved finds it moved and does nothing. One that
   * adds to it waits its turn behind `settling`.
   */
  let epoch = 0
  let settling: Promise<unknown> | null = null

  /** Non-zero while a range is being resolved from main, for a busy affordance. */
  const resolving = ref(0)

  const count = computed(() => ids.value.size)

  function isSelected(id: number | undefined): boolean {
    return id !== undefined && ids.value.has(id)
  }

  /** Membership by position, for a rendered row whose page is loaded. */
  function isSelectedAt(index: number): boolean {
    return isSelected(deps.idAt(index))
  }

  function setFocus(index: number | null): void {
    focusIndex.value = index
    focusId.value = index === null ? null : (deps.idAt(index) ?? null)
  }

  function setAnchor(index: number | null): void {
    anchorIndex.value = index
    anchorId.value = index === null ? null : (deps.idAt(index) ?? null)
  }

  /**
   * Ids for an inclusive index range, or `null` if the ordering changed while
   * they were being fetched.
   *
   * Loaded rows answer locally, which is what keeps Shift+ArrowDown from firing
   * a query per keypress. As soon as one row in the range is missing the whole
   * range goes to main as a single id query rather than being assembled from
   * pages — fetching pages would mean retaining them, and a range selection is
   * exactly the operation that must not grow the page cache.
   */
  async function idsInRange(first: number, last: number): Promise<number[] | null> {
    if (last < first) return []

    const local: number[] = []
    for (let index = first; index <= last; index++) {
      const id = deps.idAt(index)
      if (id === undefined) break
      local.push(id)
    }
    if (local.length === last - first + 1) return local

    const generation = deps.ordering()
    resolving.value++
    try {
      const fetched = await deps.fetchIdRange(first, last)
      return generation === deps.ordering() ? fetched : null
    } finally {
      resolving.value--
    }
  }

  function inBounds(index: number): boolean {
    if (!Number.isInteger(index) || index < 0) return false
    const total = deps.total()
    return total === 0 || index < total
  }

  /**
   * Applies a selection at `index`.
   *
   * Focus and anchor move synchronously so the caret never lags the input, even
   * when the rows behind a Shift-range still have to be fetched. The set itself
   * is updated in place, and only for the ids that changed.
   */
  function apply(index: number, intent: SelectionIntent): Promise<void> {
    if (!inBounds(index)) return Promise.resolve()
    setFocus(index)

    const ranged = intent === 'range' || intent === 'extend'
    // The anchor deliberately stays put under Shift. Successive Shift+clicks all
    // measure from the same row, which is what lets an overshot range be corrected
    // without starting the selection over.
    if (!ranged || anchorIndex.value === null) setAnchor(index)
    const anchor = ranged ? (anchorIndex.value ?? index) : index

    const replacing = intent === 'replace' || intent === 'range'
    if (replacing) epoch += 1
    const before = replacing ? null : settling
    const applied = applyRange(
      idsInRange(Math.min(anchor, index), Math.max(anchor, index)),
      index,
      intent,
      epoch,
      before
    )
    const done = applied.finally(() => {
      if (settling === done) settling = null
    })
    settling = done
    return done
  }

  async function applyRange(
    resolved: Promise<number[] | null>,
    index: number,
    intent: SelectionIntent,
    wanted: number,
    before: Promise<unknown> | null
  ): Promise<void> {
    const range = await resolved
    // Whether the earlier one worked is its caller's to hear about.
    if (before) await before.catch(() => {})
    if (range === null || wanted !== epoch) return

    if (intent === 'range' || intent === 'extend') {
      if (intent === 'range') ids.value.clear()
      for (const id of range) ids.value.add(id)
      return
    }

    const id = range[0]
    if (id === undefined) return
    // A row selected before its page arrived left the anchor without an id.
    if (anchorIndex.value === index && anchorId.value === null) anchorId.value = id

    if (intent === 'toggle') {
      if (!ids.value.delete(id)) ids.value.add(id)
      return
    }
    ids.value.clear()
    ids.value.add(id)
  }

  /** Moves the keyboard focus without touching the selection or the anchor. */
  function moveFocusOnly(index: number): void {
    if (!inBounds(index)) return
    setFocus(index)
  }

  function clear(): void {
    epoch += 1
    ids.value.clear()
    setAnchor(null)
  }

  /** Forgets the keyboard's place as well, for a window pointed at another list. */
  function reset(): void {
    clear()
    setFocus(null)
  }

  /**
   * Replaces the selection with one id, chosen by identity rather than by
   * position.
   *
   * Every other way into this module starts from an index, because every other
   * way in is a click or a keypress on a row that is on screen. This one is for
   * the case where something *outside* the list names a row — the Tunedeck
   * relations pane opening an artist you own — and the caller has an id and no
   * idea where, or whether, it currently sits in the window.
   *
   * The index is therefore left unknown rather than guessed at. `focusId` is set
   * and `focusIndex` is not, which is precisely the state `adopt` is built to
   * reconcile: whichever page the row turns out to be on will claim it when it
   * lands, and the row is correctly selected in the meantime because membership
   * has never been about positions.
   */
  function selectOnly(id: number): void {
    epoch += 1
    ids.value.clear()
    ids.value.add(id)
    focusIndex.value = null
    focusId.value = id
    anchorIndex.value = null
    anchorId.value = id
  }

  /**
   * Drops every id not in `keep`, leaving the rest selected.
   *
   * For the case where the list a selection was made against narrows under it:
   * choosing a second artist removes albums that only the first one had, and the
   * albums still on screen must stay ticked. Clearing and re-selecting would be
   * simpler and would lose the user's work; `keep` comes from main, so this is
   * "the ones that survived" rather than a guess.
   *
   * Deliberately does not touch the anchor. Its id may well have been dropped,
   * but a Shift-range measured from a row that has gone still measures from the
   * right *place* — the index is what a range reads, and `adoptPage` will retire
   * the stale id the next time that page lands.
   */
  function retain(keep: Iterable<number>): void {
    const surviving = keep instanceof Set ? keep : new Set(keep)
    for (const id of ids.value) if (!surviving.has(id)) ids.value.delete(id)
  }

  /**
   * Reconciles focus and anchor against a page that just landed.
   *
   * Runs in both directions: a re-sort leaves an id without an index, and
   * keyboard navigation onto an unloaded row leaves an index without an id.
   */
  function adoptPage(rows: readonly IdentifiedRow[], page: number, pageSize: number): void {
    adopt(focusIndex, focusId, rows, page, pageSize)
    adopt(anchorIndex, anchorId, rows, page, pageSize)
  }

  function adopt(
    index: Ref<number | null>,
    id: Ref<number | null>,
    rows: readonly IdentifiedRow[],
    page: number,
    pageSize: number
  ): void {
    if (index.value === null) {
      if (id.value === null) return
      const offset = rows.findIndex((row) => row.id === id.value)
      if (offset >= 0) index.value = page * pageSize + offset
      return
    }

    const offset = index.value - page * pageSize
    if (offset >= 0 && offset < rows.length) id.value = rows[offset]?.id ?? null
  }

  /**
   * Ordering changed: every index this module holds now describes the wrong row.
   * Membership is untouched — that is the contract a re-sort must not break.
   */
  function invalidateIndices(): void {
    focusIndex.value = null
    anchorIndex.value = null
  }

  /**
   * The selection as row ids in list order.
   *
   * Resolved in main because that is the only place the list order lives: a set
   * of ids has none, and keeping a position for every selected row would mean
   * re-deriving all of them on every re-sort, which is the cost this model
   * exists to avoid. Ids no longer in the library are dropped, so a consumer
   * adding tracks to a playlist never has to check.
   */
  async function resolveSelection(): Promise<number[]> {
    if (ids.value.size === 0) return []
    return deps.orderIds([...ids.value])
  }

  return {
    ids,
    count,
    focusIndex,
    focusId,
    anchorIndex,
    anchorId,
    resolving: computed(() => resolving.value > 0),
    isSelected,
    isSelectedAt,
    apply,
    moveFocusOnly,
    clear,
    reset,
    selectOnly,
    retain,
    adoptPage,
    invalidateIndices,
    resolveSelection
  }
}

export type IndexedSelection = ReturnType<typeof createIndexedSelection>
