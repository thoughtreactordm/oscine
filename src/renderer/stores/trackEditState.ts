import { computed, reactive, ref } from 'vue'
import {
  OVERRIDE_FIELDS,
  type OverrideEditState,
  type OverrideField,
  type OverrideFieldState,
  type OverridePatch
} from '@shared/overrides'
import type { ArtworkRef, CoverArtCandidate } from '@shared/artwork'
import {
  MAX_TAG_FIELD_PREFILL_TRACKS,
  type TagFieldEditState,
  type TagFieldKey,
  type TagFieldPatch,
  type TagFieldValue
} from '@shared/tagFields'
import {
  buildTagFieldSave,
  formValues,
  tagFieldSections,
  tagFormDirty,
  type TagFormValue,
  type TagFormValues
} from '../panels/tagFieldForm'

/**
 * The metadata editor's state — **W16 (editor)**.
 *
 * Opens over a track or a batch, prefills from `overrides.getEditState`, and on
 * save turns the changed fields into an `overrides.set` (and any reverted fields
 * into an `overrides.clear`). The edit lands in `track_overrides` and is
 * materialised into the live rows; this store then bumps the same "library
 * changed" signal a scan does, so the track list and facets reload and the
 * correction shows at once. Scope travels through here, not the route.
 *
 * Apart from the Pinia store that wires it to the real bridge, and free of the
 * `@renderer` alias, so the order things arrive in can be tested in plain Node.
 */

function absentCover(): ArtworkRef {
  return { present: false, hash: null, mime: null }
}

type Fields = Record<OverrideField, string>

function emptyFields(): Fields {
  return {
    title: '',
    artist: '',
    albumArtist: '',
    album: '',
    trackNo: '',
    discNo: '',
    year: '',
    genre: ''
  }
}

/**
 * The "All fields" prefill's lifecycle (W16-18). `idle` until the area first
 * opens, because the prefill opens every file in the batch; `tooMany` is a
 * batch past {@link MAX_TAG_FIELD_PREFILL_TRACKS}.
 */
export type TagFieldsStatus = 'idle' | 'loading' | 'ready' | 'error' | 'tooMany'

function clearKeys(record: Record<string, unknown>): void {
  for (const key of Object.keys(record)) delete record[key]
}

function emptyFlags(): Record<OverrideField, boolean> {
  return {
    title: false,
    artist: false,
    albumArtist: false,
    album: false,
    trackNo: false,
    discNo: false,
    year: false,
    genre: false
  }
}

/** What the editor calls. The store binds these to IPC; a test hands in fakes. */
export interface TrackEditDeps {
  readonly overrides: {
    getEditState(trackIds: readonly number[]): Promise<OverrideEditState>
    set(trackIds: readonly number[], patch: OverridePatch): Promise<unknown>
    clear(trackIds: readonly number[], fields: readonly OverrideField[]): Promise<unknown>
  }
  readonly tagOverrides: {
    getEditState(trackIds: readonly number[]): Promise<TagFieldEditState>
    set(trackIds: readonly number[], patch: TagFieldPatch): Promise<unknown>
    revert(trackIds: readonly number[], fields: readonly TagFieldKey[]): Promise<unknown>
  }
  readonly artwork: {
    setFromDialog(trackIds: readonly number[]): Promise<ArtworkRef | null>
    clear(trackIds: readonly number[]): Promise<unknown>
    revert(trackIds: readonly number[]): Promise<unknown>
    searchCovers(artist: string, album: string): Promise<CoverArtCandidate[]>
    applyRemoteCover(trackIds: readonly number[], url: string): Promise<ArtworkRef>
  }
  /** The library's rows moved: the track lists and facets reload. */
  readonly markChanged: () => void
}

/** The grouped numbers, by the names the editor gives them and the bounds main has. */
const NUMBER_FIELDS = {
  trackNo: { label: 'Track number', max: 9999 },
  discNo: { label: 'Disc number', max: 999 },
  year: { label: 'Year', max: 9999 }
} as const

export function createTrackEditState(deps: TrackEditDeps) {
  const { overrides, tagOverrides, artwork, markChanged } = deps
  const open = ref(false)
  const label = ref('')
  const trackIds = ref<readonly number[]>([])
  const loading = ref(false)
  const saving = ref(false)
  /** The editor was asked to close over unsaved edits, and is asking back. */
  const confirmingDiscard = ref(false)
  const errorMessage = ref<string | null>(null)
  const editState = ref<OverrideEditState | null>(null)

  /**
   * A step that failed after its editor had closed or moved on to other tracks.
   * {@link errorMessage} belongs to the editor on screen, so these are shown apart.
   */
  const lateFailure = ref<string | null>(null)

  /**
   * One per opening of the editor. Everything here waits on main, and main may
   * answer after the editor has closed or opened on other tracks. A reply is let
   * into the form only while the opening that asked for it is still on screen.
   */
  let session = 0

  interface Opening {
    readonly current: () => boolean
    readonly fail: (error: unknown, fallback: string) => void
  }
  function opening(): Opening {
    const mine = session
    const about = label.value
    const current = (): boolean => mine === session
    return {
      current,
      fail(error, fallback) {
        const message = error instanceof Error ? error.message : fallback
        if (current()) errorMessage.value = message
        else lateFailure.value = about === '' ? message : `${about}: ${message}`
      }
    }
  }

  // The editable form: the current value, the value it loaded with, and whether
  // the operator has asked to revert the field to what the file holds.
  const values = reactive<Fields>(emptyFields())
  const initial = reactive<Fields>(emptyFields())
  const reverting = reactive<Record<OverrideField, boolean>>(emptyFlags())

  // Cover is its own correction layer (W16-9/10): actions apply immediately
  // through the ingest IPC, not on Save, so the library shows the new cover
  // before any flush. Mixed is a compilation whose tracks disagree.
  const artworkRef = ref<ArtworkRef>(absentCover())
  const artworkMixed = ref(false)
  const artworkOverridden = ref(false)
  const artworkBusy = ref(false)
  // Cover actions write the override immediately (Decision A), but Save is
  // still the editor's confirm — without this, a cover-only session leaves
  // the button disabled because no text field changed.
  const artworkDirty = ref(false)

  // The network cover picker (W7-17): a modal over the editor that searches
  // MusicBrainz + iTunes for a cover. Candidates are references the renderer
  // previews through the `oscine://catalog-artwork` proxy and never fetches
  // itself; only the picked one is fetched, in main, and becomes an override.
  const networkPickerOpen = ref(false)
  const coverCandidates = ref<CoverArtCandidate[]>([])
  const coverSearching = ref(false)
  // Distinguishes "not searched yet" from "searched, found nothing" so the
  // picker shows a prompt before the first search and an empty state after.
  const coverSearched = ref(false)
  const coverSearchError = ref<string | null>(null)
  let coverSearch = 0

  // The generic fields (W16-18): the registry's sections, loaded lazily when the
  // "All fields" area first opens. Keyed by registry key; a revert drops the
  // field's `track_tag_overrides` row rather than writing a value.
  const tagSections = tagFieldSections()
  const allFieldsOpen = ref(false)
  const tagFieldsStatus = ref<TagFieldsStatus>('idle')
  const tagEditState = ref<TagFieldEditState | null>(null)
  const tagValues = reactive<TagFormValues>({})
  const tagInitial = reactive<TagFormValues>({})
  const tagReverting = reactive<Record<string, boolean>>({})
  // A prefill still reading files when the editor closes or reopens must not
  // land on the next session's form.
  let tagSeq = 0

  function resetTagFields(): void {
    tagSeq += 1
    allFieldsOpen.value = false
    tagFieldsStatus.value = 'idle'
    tagEditState.value = null
    clearKeys(tagValues)
    clearKeys(tagInitial)
    clearKeys(tagReverting)
  }

  function resetForm(): void {
    resetTagFields()
    Object.assign(values, emptyFields())
    Object.assign(initial, emptyFields())
    Object.assign(reverting, emptyFlags())
    artworkRef.value = absentCover()
    artworkMixed.value = false
    artworkOverridden.value = false
    artworkDirty.value = false
  }

  function applyArtworkState(state: OverrideEditState): void {
    artworkMixed.value = state.artwork.mixed
    artworkOverridden.value = state.artwork.overridden
    artworkRef.value = state.artwork.value ?? absentCover()
  }

  function fieldString(state: OverrideEditState, field: OverrideField): string {
    const cell = state[field]
    if (cell.mixed || cell.value === null) return ''
    return String(cell.value)
  }

  function fillForm(state: OverrideEditState): void {
    editState.value = state
    applyArtworkState(state)
    for (const field of OVERRIDE_FIELDS) {
      const text = fieldString(state, field)
      values[field] = text
      initial[field] = text
      reverting[field] = false
    }
  }

  /** Opens the editor over a scope, resolving its ids lazily like the menus do. */
  async function edit(
    nextLabel: string,
    resolveIds: () => Promise<readonly number[]>
  ): Promise<void> {
    close()
    open.value = true
    label.value = nextLabel
    loading.value = true
    const mine = opening()
    try {
      const ids = await resolveIds()
      if (!mine.current()) return
      trackIds.value = ids
      if (ids.length === 0) {
        loading.value = false
        return
      }
      const state = await overrides.getEditState(ids)
      if (!mine.current()) return
      fillForm(state)
    } catch (error) {
      // Nothing was lost by a failed open that is no longer on screen.
      if (mine.current()) mine.fail(error, 'Could not open the editor.')
    } finally {
      if (mine.current()) loading.value = false
    }
  }

  /**
   * Opens or closes the "All fields" area. The first open reads the batch's
   * files for the generic prefill; a plain title edit never pays for it.
   */
  function toggleAllFields(): void {
    allFieldsOpen.value = !allFieldsOpen.value
    if (allFieldsOpen.value && tagFieldsStatus.value === 'idle') void loadTagFields()
  }

  async function loadTagFields(): Promise<void> {
    const ids = [...trackIds.value]
    if (ids.length === 0) return
    if (ids.length > MAX_TAG_FIELD_PREFILL_TRACKS) {
      tagFieldsStatus.value = 'tooMany'
      return
    }
    const seq = ++tagSeq
    tagFieldsStatus.value = 'loading'
    try {
      const state = await tagOverrides.getEditState(ids)
      if (seq !== tagSeq) return
      tagEditState.value = state
      const values = formValues(tagSections, state)
      Object.assign(tagValues, values)
      // The initial side is a copy, so editing a list in place cannot move it.
      for (const [key, value] of Object.entries(values)) {
        tagInitial[key] = Array.isArray(value) ? [...(value as readonly string[])] : value
      }
      tagFieldsStatus.value = 'ready'
    } catch (error) {
      if (seq !== tagSeq) return
      tagFieldsStatus.value = 'error'
      errorMessage.value =
        error instanceof Error ? error.message : 'Could not read the files’ other tags.'
    }
  }

  /** A generic field's folded cell, read by string so the form stays registry-driven. */
  function tagCell(key: string): OverrideFieldState<TagFieldValue> | undefined {
    const state = tagEditState.value as Readonly<
      Record<string, OverrideFieldState<TagFieldValue> | undefined>
    > | null
    return state?.[key]
  }
  function tagMixed(key: string): boolean {
    return tagCell(key)?.mixed ?? false
  }
  function tagOverridden(key: string): boolean {
    return tagCell(key)?.overridden ?? false
  }

  function setTagValue(key: string, value: TagFormValue): void {
    tagValues[key] = value
  }

  /** Marks a generic field to revert to the file's value; clears any typed change. */
  function toggleTagRevert(key: string): void {
    tagReverting[key] = tagReverting[key] !== true
    if (tagReverting[key]) {
      const initialValue = tagInitial[key] ?? null
      tagValues[key] = Array.isArray(initialValue)
        ? [...(initialValue as readonly string[])]
        : initialValue
    }
  }

  const tagDirty = computed(
    () =>
      tagFieldsStatus.value === 'ready' &&
      tagFormDirty(tagSections, tagValues, tagInitial, tagReverting)
  )

  /** Marks a field to revert to the file's value; clears any typed change. */
  function toggleRevert(field: OverrideField): void {
    reverting[field] = !reverting[field]
    if (reverting[field]) values[field] = initial[field]
  }

  function changed(field: OverrideField): boolean {
    if (field in NUMBER_FIELDS) return values[field].trim() !== initial[field].trim()
    return values[field] !== initial[field]
  }

  /**
   * The grouped half of a save: the patch, and what is wrong with it.
   *
   * A number the operator emptied or mistyped is an error, never left out: leaving
   * it out closed the editor as if it had been saved. Emptying one cannot mean
   * "no year", because the correction layer has no way to hold that for a number.
   */
  function buildGroupedSave(): { patch: OverridePatch; errors: string[] } {
    const patch: { -readonly [K in keyof OverridePatch]: OverridePatch[K] } = {}
    const errors: string[] = []
    for (const field of OVERRIDE_FIELDS) {
      if (reverting[field] || !changed(field)) continue
      const raw = values[field]
      if (field === 'trackNo' || field === 'discNo' || field === 'year') {
        const { label, max } = NUMBER_FIELDS[field]
        const trimmed = raw.trim()
        const parsed = /^\d+$/.test(trimmed) ? Number.parseInt(trimmed, 10) : Number.NaN
        if (trimmed === '') {
          const way = editState.value?.[field].overridden ? 'use “Revert to file”' : 'put it back'
          errors.push(`${label} cannot be left empty. Enter a number, or ${way}.`)
        } else if (!(parsed >= 1 && parsed <= max)) {
          errors.push(`${label} must be a whole number from 1 to ${max}.`)
        } else patch[field] = parsed
      } else {
        patch[field] = raw
      }
    }
    return { patch, errors }
  }

  /** Something typed or marked here that only Save keeps. A cover is already set. */
  const dirty = computed(
    () =>
      trackIds.value.length > 0 &&
      (tagDirty.value || OVERRIDE_FIELDS.some((field) => reverting[field] || changed(field)))
  )

  const canSave = computed(() => dirty.value || (trackIds.value.length > 0 && artworkDirty.value))

  /**
   * Runs one immediate cover action on the selection the editor holds. The library
   * reloads whenever it lands; the form shows it only if this is still its editor.
   */
  async function coverAction(
    fallback: string,
    run: (ids: readonly number[]) => Promise<(() => void) | null>
  ): Promise<void> {
    if (artworkBusy.value || trackIds.value.length === 0) return
    const mine = opening()
    artworkBusy.value = true
    errorMessage.value = null
    try {
      const show = await run([...trackIds.value])
      if (show === null) return
      markChanged()
      if (!mine.current()) return
      show()
      artworkDirty.value = true
    } catch (error) {
      mine.fail(error, fallback)
    } finally {
      if (mine.current()) artworkBusy.value = false
    }
  }

  function showCover(cover: ArtworkRef): void {
    artworkRef.value = cover
    artworkMixed.value = false
    artworkOverridden.value = true
  }

  /** Opens the OS image picker in main and sets the cover on the whole selection. */
  function setCover(): Promise<void> {
    return coverAction('The cover could not be set.', async (ids) => {
      const result = await artwork.setFromDialog(ids)
      return result === null ? null : () => showCover(result)
    })
  }

  /** Tri-state clear: no cover now, and the flush strips the front cover. */
  function removeCover(): Promise<void> {
    return coverAction('The cover could not be removed.', async (ids) => {
      await artwork.clear(ids)
      return () => showCover(absentCover())
    })
  }

  /** Drops the override — back to the file's own cover. */
  function revertCover(): Promise<void> {
    return coverAction('The cover could not be reverted.', async (ids) => {
      await artwork.revert(ids)
      const state = await overrides.getEditState(ids)
      return () => {
        if (editState.value) editState.value = { ...editState.value, artwork: state.artwork }
        applyArtworkState(state)
      }
    })
  }

  /** Opens the network picker and runs a first search from the current fields. */
  function openNetworkPicker(): void {
    if (trackIds.value.length === 0) return
    networkPickerOpen.value = true
    coverCandidates.value = []
    coverSearched.value = false
    coverSearchError.value = null
    // A compilation's release is credited to its album artist, not a performer.
    void searchCovers(values.albumArtist.trim() || values.artist, values.album)
  }

  /** Closes the picker and lets go of whatever search is still out. */
  function closeNetworkPicker(): void {
    networkPickerOpen.value = false
    coverSearch += 1
    coverSearching.value = false
  }

  /**
   * Searches the network for covers. An empty result is a normal answer — no
   * match, or online lookups are off — so it sets `coverSearched` rather than an
   * error; the file picker beside it never depended on the socket.
   *
   * The latest search wins. Turning a new one away while an old one ran left the
   * picker open on one album with another album's covers in it.
   */
  async function searchCovers(artist: string, album: string): Promise<void> {
    const search = ++coverSearch
    coverSearching.value = true
    coverSearchError.value = null
    coverCandidates.value = []
    let found: CoverArtCandidate[] = []
    let failure: string | null = null
    try {
      found = await artwork.searchCovers(artist, album)
    } catch (error) {
      failure = error instanceof Error ? error.message : 'The cover search failed.'
    }
    if (search !== coverSearch) return
    coverCandidates.value = found
    coverSearchError.value = failure
    coverSearched.value = true
    coverSearching.value = false
  }

  /**
   * Applies a picked candidate. Main fetches the bytes and writes the override,
   * so the local state moves exactly as it does after a file pick, and the
   * picker closes.
   */
  async function applyRemoteCover(url: string): Promise<void> {
    const picker = coverSearch
    const showing = (): boolean => networkPickerOpen.value && picker === coverSearch
    await coverAction('The cover could not be applied.', async (ids) => {
      try {
        const result = await artwork.applyRemoteCover(ids, url)
        return () => {
          showCover(result)
          if (showing()) closeNetworkPicker()
        }
      } catch (error) {
        // The picker covers the editor, so a failure has to be said in the picker.
        if (!showing()) throw error
        coverSearchError.value =
          error instanceof Error ? error.message : 'The cover could not be applied.'
        return null
      }
    })
  }

  async function save(): Promise<void> {
    if (saving.value || trackIds.value.length === 0) return
    saving.value = true
    errorMessage.value = null
    const mine = opening()
    try {
      // Plain arrays across IPC: `trackIds.value` is a reactive proxy, which
      // Electron's contextBridge cannot structured-clone ("object could not be
      // cloned"). `buildGroupedSave` already returns a plain object.
      const ids = [...trackIds.value]
      // Both halves are checked first, so a bad number saves nothing at all.
      const tagSave =
        tagFieldsStatus.value === 'ready'
          ? buildTagFieldSave(tagSections, tagValues, tagInitial, tagReverting)
          : { patch: {}, revert: [], errors: [] }
      const { patch, errors } = buildGroupedSave()
      errors.push(...tagSave.errors)
      if (errors.length > 0) {
        errorMessage.value = errors[0]!
        return
      }
      const clearFields = OVERRIDE_FIELDS.filter((field) => reverting[field])
      let mutated = false
      try {
        if (Object.keys(patch).length > 0) {
          await overrides.set(ids, patch)
          mutated = true
        }
        if (clearFields.length > 0) {
          await overrides.clear(ids, clearFields)
          mutated = true
        }
        // Registry keys by construction: the sections are the registry's own.
        if (Object.keys(tagSave.patch).length > 0) {
          await tagOverrides.set(ids, tagSave.patch as TagFieldPatch)
          mutated = true
        }
        if (tagSave.revert.length > 0) {
          await tagOverrides.revert(ids, tagSave.revert as TagFieldKey[])
          mutated = true
        }
      } finally {
        if (mutated) markChanged()
      }
      // Main reads each file to put its value back, and leaves the correction on one
      // it cannot read. Closing here would say the revert had happened.
      if (clearFields.length > 0) {
        const state = await overrides.getEditState(ids)
        if (clearFields.some((field) => state[field].overridden)) {
          if (mine.current()) {
            resetTagFields()
            fillForm(state)
            artworkDirty.value = false
          }
          const which = ids.length === 1 ? 'The file' : 'Some of the files'
          throw new Error(
            `${which} could not be read, so what you reverted there is still corrected. ` +
              'Everything else was saved.'
          )
        }
      }
      if (mine.current()) close()
    } catch (error) {
      mine.fail(error, 'The edit could not be saved.')
    } finally {
      if (mine.current()) saving.value = false
    }
  }

  /**
   * Escape, a click outside, the corner's ✕: gestures that close a dialog without
   * saying what becomes of what was typed in it. With edits standing they ask
   * first. A save in flight has the edits already and closes the editor itself.
   */
  function requestClose(hasPendingInput = false): void {
    if (saving.value) return
    if (dirty.value || hasPendingInput) confirmingDiscard.value = true
    else close()
  }

  function close(): void {
    session += 1
    confirmingDiscard.value = false
    open.value = false
    loading.value = false
    saving.value = false
    artworkBusy.value = false
    trackIds.value = []
    editState.value = null
    errorMessage.value = null
    closeNetworkPicker()
    resetForm()
  }

  return {
    open,
    label,
    trackIds,
    loading,
    saving,
    errorMessage,
    lateFailure,
    editState,
    values,
    reverting,
    artworkRef,
    artworkMixed,
    artworkOverridden,
    artworkBusy,
    networkPickerOpen,
    coverCandidates,
    coverSearching,
    coverSearched,
    coverSearchError,
    edit,
    toggleRevert,
    changed,
    canSave,
    dirty,
    confirmingDiscard,
    requestClose,
    save,
    setCover,
    removeCover,
    revertCover,
    openNetworkPicker,
    closeNetworkPicker,
    searchCovers,
    applyRemoteCover,
    close,
    tagSections,
    allFieldsOpen,
    tagFieldsStatus,
    tagValues,
    tagReverting,
    toggleAllFields,
    tagMixed,
    tagOverridden,
    setTagValue,
    toggleTagRevert
  }
}
