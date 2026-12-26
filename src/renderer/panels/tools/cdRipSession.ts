import type { ArtworkRef } from '@shared/artwork'
import { computed, ref } from 'vue'
import { OscineError } from '@shared/errors'
import {
  audioTocEntries,
  computeDiscId,
  trackDurationSec,
  type CdDriveInfo,
  type CdToc,
  type DiscLookupResult,
  type DiscMetadataProposal,
  type RipCollision,
  type RipDestinationResult,
  type RipProgress,
  type RipReport,
  type RipRequest,
  type RipResumeOffer,
  type RipResumeRequest
} from '@shared/cdrip'
import {
  applyProposal,
  canOfferResume,
  canRip,
  destinationReason,
  discDetection,
  discSummary,
  includeState,
  needsReleasePick,
  pathPreview,
  resumeOfferText,
  unmatchedNote,
  POLL_MS,
  type RipDraftTrack
} from './cdRipModel'

/**
 * The Tools pane's session — **W18-7**. Poll lifecycle, lookup, destination
 * validation and the rip itself. Injectable so tests drive a mocked IPC
 * surface and fake timers without Pinia.
 */

export type RipPaneStatus = 'idle' | 'ripping' | 'done'

export interface CdRipBridge {
  listDrives(): Promise<CdDriveInfo[]>
  readToc(driveId: string): Promise<CdToc>
  lookup(driveId: string): Promise<DiscLookupResult>
  validateDestination(absDir: string): Promise<RipDestinationResult>
  pickArtwork(): Promise<ArtworkRef | null>
  proposeArtwork(releaseMbid: string | null): Promise<ArtworkRef | null>
  pickDestination(): Promise<string | null>
  start(request: RipRequest): Promise<RipReport>
  cancel(): Promise<void | null>
  unfinishedSession(): Promise<RipResumeOffer | null>
  resume(request: RipResumeRequest): Promise<RipReport>
  dismissSession(sessionId: number): Promise<void | null>
  onProgress(listener: (progress: RipProgress) => void): () => void
}

export interface CdRipSettings {
  getDestination(): string
  setDestination(path: string): void
  getTemplate(): string
  setTemplate(template: string): void
  getVerify(): boolean
  lookupsAllowed(): boolean
}

export interface CdRipSessionDeps {
  cdrip: CdRipBridge
  cancelLookups: () => void
  settings: CdRipSettings
  rootPaths: () => readonly { id: number; path: string }[]
  markLibraryChanged: () => void
  interval?: {
    set: (handler: () => void, ms: number) => ReturnType<typeof setInterval>
    clear: (id: ReturnType<typeof setInterval>) => void
  }
}

type TypedFields = Map<string, string | number>

export function createCdRipSession(deps: CdRipSessionDeps) {
  // Browser timers require the global receiver, not the clock adapter object.
  const clock = deps.interval ?? {
    set: (handler: () => void, ms: number) => globalThis.setInterval(handler, ms),
    clear: (id: ReturnType<typeof setInterval>) => globalThis.clearInterval(id)
  }

  const drives = ref<CdDriveInfo[]>([])
  const driveId = ref<string | null>(null)
  const toc = ref<CdToc | null>(null)
  const noDisc = ref(false)
  const notice = ref<string | null>(null)

  const discId = ref<string | null>(null)
  const candidates = ref<DiscMetadataProposal[]>([])
  const selectedCandidate = ref<number | null>(null)
  const pickerSettled = ref(false)
  const lookingUp = ref(false)

  const artwork = ref<ArtworkRef | null>(null)
  const pickingArtwork = ref(false)
  const proposingArtwork = ref(false)
  const artworkError = ref('')
  let artworkSeq = 0
  /** The cover in the slot is the operator's own, not a release's proposal. */
  let artworkPicked = false

  const album = ref('')
  const albumArtist = ref('')
  const year = ref<number | null>(null)
  const tracks = ref<RipDraftTrack[]>([])

  /**
   * What the operator typed, by disc and field. A lookup finishes whenever it
   * finishes, a release can be confirmed after typing has begun, and a drive
   * can lose its disc for one poll, so typed values are kept apart from the
   * draft and win over anything that would fill it. Clearing a field gives it up
   * for filling again.
   */
  const typedByDisc = new Map<string, TypedFields>()

  const destination = ref(deps.settings.getDestination())
  const template = ref(deps.settings.getTemplate())
  const destResult = ref<RipDestinationResult | null>(null)
  const collision = ref<RipCollision>('suffix')
  const releaseMbid = ref<string | null>(null)

  const status = ref<RipPaneStatus>('idle')
  const progress = ref<RipProgress | null>(null)
  const report = ref<RipReport | null>(null)
  const resumeOffer = ref<RipResumeOffer | null>(null)

  let pollId: ReturnType<typeof setInterval> | null = null
  let pollInFlight = false
  let lookupSeq = 0
  /** The disc in the drive has not had its lookup answered. */
  let lookupOwed = false
  let destSeq = 0
  let started = false

  const detection = computed(() =>
    discDetection({ drives: drives.value, toc: toc.value, noDisc: noDisc.value })
  )
  const summary = computed(() => (toc.value ? discSummary(toc.value) : null))
  const canResume = computed(() =>
    canOfferResume({
      offer: resumeOffer.value,
      discId: discId.value,
      ripping: status.value === 'ripping'
    })
  )
  const resumeText = computed(() =>
    resumeOffer.value === null ? '' : resumeOfferText(resumeOffer.value)
  )
  const showPicker = computed(
    () =>
      needsReleasePick(candidates.value) &&
      !pickerSettled.value &&
      status.value !== 'ripping' &&
      !canResume.value
  )
  const quietLine = computed(() =>
    unmatchedNote({
      lookupsAllowed: deps.settings.lookupsAllowed(),
      candidates: candidates.value,
      pickerSettled: pickerSettled.value
    })
  )
  const preview = computed(() =>
    pathPreview({
      template: template.value,
      album: album.value,
      albumArtist: albumArtist.value,
      year: year.value,
      tracks: tracks.value
    })
  )
  const destReason = computed(() => destinationReason(destination.value, destResult.value))
  const includedCount = computed(() => tracks.value.filter((track) => track.included).length)
  const headerState = computed(() => includeState(tracks.value.length, includedCount.value))
  const destinationOk = computed(() => destResult.value?.ok === true)
  const ripping = computed(() => status.value === 'ripping')
  const ripEnabled = computed(() =>
    canRip({
      detection: detection.value,
      ripping: ripping.value || pickingArtwork.value || proposingArtwork.value,
      included: includedCount.value,
      destinationOk: destinationOk.value
    })
  )

  async function pickArtwork(): Promise<void> {
    if (ripping.value || pickingArtwork.value || proposingArtwork.value) return
    const seq = ++artworkSeq
    pickingArtwork.value = true
    artworkError.value = ''
    try {
      const picked = await deps.cdrip.pickArtwork()
      if (seq === artworkSeq && !ripping.value && picked) {
        artwork.value = picked
        artworkPicked = true
      }
    } catch (error) {
      if (seq === artworkSeq)
        artworkError.value =
          error instanceof Error ? error.message : 'That image could not be read.'
    } finally {
      pickingArtwork.value = false
    }
  }

  /**
   * Prime the draft slot with the matched release's front cover — **W7-16**. A
   * proposal, not an application: it fills an empty slot the operator can then
   * replace or clear. A cover they have already picked is not up for
   * replacement, so nothing is fetched. Best-effort, so a failed or empty fetch leaves the slot as
   * it was and never surfaces an error the operator must act on — the file
   * picker stays the way in.
   *
   * Serialised against `pickArtwork` by `proposingArtwork` so the single main-
   * process slot cannot end up holding a superseded cover: while a network fetch
   * is in flight the file picker and Rip are held, and a disc change abandons the
   * result through `artworkSeq`.
   */
  async function proposeArtwork(releaseMbid: string | null): Promise<void> {
    if (releaseMbid === null || artworkPicked || !deps.settings.lookupsAllowed()) return
    if (ripping.value || pickingArtwork.value || proposingArtwork.value) return
    const seq = ++artworkSeq
    proposingArtwork.value = true
    try {
      const proposed = await deps.cdrip.proposeArtwork(releaseMbid)
      if (seq !== artworkSeq) return
      if (!ripping.value && proposed) artwork.value = proposed
    } catch {
      // An auto-fetch that fails is a non-event: no proposed cover, no error.
    } finally {
      if (seq === artworkSeq) proposingArtwork.value = false
    }
  }

  function removeArtwork(): void {
    if (ripping.value || pickingArtwork.value || proposingArtwork.value) return
    artwork.value = null
    artworkPicked = false
    artworkError.value = ''
  }

  function resetDraft(): void {
    artworkSeq++
    artwork.value = null
    artworkPicked = false
    // A disc change abandons an in-flight auto-fetch: the bumped seq drops its
    // result, and the flag is cleared here so the pane is never stuck loading.
    proposingArtwork.value = false
    artworkError.value = ''
    // Completed outcomes belong to the previous disc, just like its metadata.
    if (status.value !== 'ripping') dismissReport()
    album.value = ''
    albumArtist.value = ''
    year.value = null
    releaseMbid.value = null
    tracks.value = []
    candidates.value = []
    selectedCandidate.value = null
    pickerSettled.value = false
    lookingUp.value = false
  }

  function clearDisc(): void {
    driveId.value = null
    toc.value = null
    noDisc.value = false
    discId.value = null
    notice.value = null
    resetDraft()
  }

  function seedTracks(next: CdToc): void {
    tracks.value = audioTocEntries(next).map((entry) => ({
      number: entry.number,
      title: '',
      artist: '',
      included: true
    }))
  }

  function noteTyped(field: string, value: string | number | null): void {
    const id = discId.value
    if (id === null) return
    const typed = typedByDisc.get(id) ?? new Map<string, string | number>()
    typedByDisc.set(id, typed)
    if (value === null || value === '') typed.delete(field)
    else typed.set(field, value)
  }

  /** Puts the operator's own values back over whatever has just been filled in. */
  function restoreTyped(): void {
    const typed = discId.value === null ? undefined : typedByDisc.get(discId.value)
    if (!typed) return
    const text = (field: string, filled: string): string => String(typed.get(field) ?? filled)
    album.value = text('album', album.value)
    albumArtist.value = text('albumArtist', albumArtist.value)
    if (typed.has('year')) year.value = Number(typed.get('year'))
    tracks.value = tracks.value.map((track) => ({
      ...track,
      title: text(`title:${track.number}`, track.title),
      artist: text(`artist:${track.number}`, track.artist)
    }))
  }

  function applyCandidate(proposal: DiscMetadataProposal): void {
    album.value = proposal.album
    albumArtist.value = proposal.albumArtist
    year.value = proposal.year
    releaseMbid.value = proposal.releaseMbid ?? null
    tracks.value = applyProposal(tracks.value, proposal)
    restoreTyped()
  }

  async function lookupDisc(id: string): Promise<void> {
    const seq = ++lookupSeq
    lookingUp.value = true
    try {
      const result = await deps.cdrip.lookup(id)
      if (seq !== lookupSeq) return
      lookupOwed = false
      candidates.value = result.candidates
      if (needsReleasePick(result.candidates)) {
        selectedCandidate.value = null
        pickerSettled.value = false
        return
      }
      pickerSettled.value = true
      const fallback = result.candidates[0]
      if (fallback) {
        applyCandidate(fallback)
        void proposeArtwork(releaseMbid.value)
      }
    } catch (error) {
      if (seq !== lookupSeq) return
      lookupOwed = false
      notice.value = error instanceof Error ? error.message : 'The disc lookup failed.'
      pickerSettled.value = true
    } finally {
      if (seq === lookupSeq) lookingUp.value = false
    }
  }

  function acceptDisc(id: string, next: CdToc): void {
    const previousDrive = driveId.value
    driveId.value = id
    toc.value = next
    noDisc.value = false
    notice.value = null
    if (audioTocEntries(next).length === 0) {
      discId.value = null
      resetDraft()
      return
    }
    const nextId = computeDiscId(next)
    if (discId.value === nextId && previousDrive === id) {
      // Leaving the pane cancels the lookup, and coming back finds the same disc.
      if (lookupOwed && !lookingUp.value && status.value !== 'ripping') void lookupDisc(id)
      return
    }
    discId.value = nextId
    resetDraft()
    seedTracks(next)
    restoreTyped()
    lookupOwed = true
    if (status.value !== 'ripping') void lookupDisc(id)
  }

  function tocFailed(error: unknown): void {
    if (error instanceof OscineError && error.code === 'not-found') {
      noDisc.value = true
      toc.value = null
      discId.value = null
      resetDraft()
      notice.value = null
      return
    }
    // A busy drive during a running rip is expected; keep the last TOC.
    if (status.value === 'ripping') return
    if (error instanceof OscineError && error.code === 'conflict' && toc.value !== null) return
    notice.value = error instanceof Error ? error.message : 'The disc could not be read.'
  }

  async function pollOnce(): Promise<void> {
    if (pollInFlight || status.value === 'ripping') return
    pollInFlight = true
    try {
      const listed = await deps.cdrip.listDrives()
      drives.value = listed
      if (listed.length === 0) {
        clearDisc()
        return
      }
      const keep =
        driveId.value !== null && listed.some((drive) => drive.id === driveId.value)
          ? driveId.value
          : listed[0]!.id
      try {
        acceptDisc(keep, await deps.cdrip.readToc(keep))
      } catch (error) {
        tocFailed(error)
      }
    } catch (error) {
      notice.value = error instanceof Error ? error.message : 'The drive list could not be read.'
    } finally {
      pollInFlight = false
    }
  }

  function startPolling(): void {
    if (started) return
    started = true
    destination.value = deps.settings.getDestination()
    template.value = deps.settings.getTemplate()
    if (destination.value.trim() === '') {
      const first = deps.rootPaths()[0]
      if (first) {
        destination.value = first.path
        deps.settings.setDestination(first.path)
      }
    }
    void validateDestination()
    void pollOnce()
    void refreshResumeOffer()
    pollId = clock.set(() => {
      void pollOnce()
    }, POLL_MS)
  }

  function stopPolling(): void {
    started = false
    if (pollId !== null) {
      clock.clear(pollId)
      pollId = null
    }
    lookupSeq += 1
    lookingUp.value = false
    deps.cancelLookups()
  }

  async function refresh(): Promise<void> {
    await pollOnce()
  }

  async function validateDestination(): Promise<void> {
    const absDir = destination.value.trim()
    if (absDir === '') {
      destResult.value = { ok: false, reason: 'outside-roots' }
      return
    }
    const seq = ++destSeq
    try {
      const result = await deps.cdrip.validateDestination(absDir)
      if (seq !== destSeq) return
      destResult.value = result
    } catch {
      if (seq !== destSeq) return
      destResult.value = { ok: false, reason: 'not-writable' }
    }
  }

  async function pickDestination(): Promise<void> {
    const picked = await deps.cdrip.pickDestination()
    if (picked === null) return
    destination.value = picked
    deps.settings.setDestination(picked)
    await validateDestination()
  }

  function setTemplate(next: string): void {
    template.value = next
    deps.settings.setTemplate(next)
  }

  function setDestinationPath(next: string): void {
    destination.value = next
    deps.settings.setDestination(next)
    void validateDestination()
  }

  function setCollision(next: RipCollision): void {
    collision.value = next
  }

  function setAlbum(next: string): void {
    noteTyped('album', next)
    album.value = next
  }

  function setAlbumArtist(next: string): void {
    noteTyped('albumArtist', next)
    albumArtist.value = next
  }

  function setYear(next: number | null): void {
    noteTyped('year', next)
    year.value = next
  }

  function setTrackTitle(number: number, title: string): void {
    noteTyped(`title:${number}`, title)
    const row = tracks.value.find((track) => track.number === number)
    if (row) row.title = title
  }

  function setTrackArtist(number: number, artist: string): void {
    noteTyped(`artist:${number}`, artist)
    const row = tracks.value.find((track) => track.number === number)
    if (row) row.artist = artist
  }

  function toggleIncluded(number: number): void {
    const row = tracks.value.find((track) => track.number === number)
    if (row) row.included = !row.included
  }

  function setAllIncluded(on: boolean): void {
    for (const track of tracks.value) track.included = on
  }

  function selectCandidate(index: number): void {
    if (index < 0 || index >= candidates.value.length) return
    selectedCandidate.value = index
  }

  function confirmCandidate(): void {
    const index = selectedCandidate.value
    if (index === null) return
    const proposal = candidates.value[index]
    if (!proposal) return
    applyCandidate(proposal)
    pickerSettled.value = true
    void proposeArtwork(releaseMbid.value)
  }

  function skipPicker(): void {
    releaseMbid.value = null
    pickerSettled.value = true
  }

  function buildRequest(): RipRequest | null {
    const id = driveId.value
    const dest = destResult.value
    if (id === null || dest === null || !dest.ok) return null
    const selected = tracks.value.filter((track) => track.included)
    if (selected.length === 0) return null
    return {
      driveId: id,
      rootId: dest.rootId,
      relDir: dest.relDir,
      template: template.value,
      tracks: selected.map((track) => ({
        number: track.number,
        title: track.title,
        artist: track.artist
      })),
      album: album.value,
      albumArtist: albumArtist.value,
      year: year.value,
      verify: deps.settings.getVerify(),
      onCollision: collision.value,
      artworkHash: artwork.value?.hash ?? null,
      releaseMbid: releaseMbid.value
    }
  }

  async function startRip(): Promise<void> {
    if (!ripEnabled.value) return
    const request = buildRequest()
    if (request === null) return
    status.value = 'ripping'
    report.value = null
    progress.value = null
    notice.value = null
    try {
      report.value = await deps.cdrip.start(request)
      status.value = 'done'
      deps.markLibraryChanged()
      await refreshResumeOffer()
    } catch (error) {
      status.value = 'idle'
      notice.value = error instanceof Error ? error.message : 'The rip could not start.'
      await refreshResumeOffer()
    }
  }

  async function resumeRip(): Promise<void> {
    const offer = resumeOffer.value
    const id = driveId.value
    if (offer === null || id === null || !canResume.value) return
    status.value = 'ripping'
    report.value = null
    progress.value = null
    notice.value = null
    try {
      report.value = await deps.cdrip.resume({
        sessionId: offer.sessionId,
        driveId: id,
        onCollision: collision.value
      })
      status.value = 'done'
      deps.markLibraryChanged()
    } catch (error) {
      status.value = 'idle'
      notice.value = error instanceof Error ? error.message : 'The rip could not resume.'
    } finally {
      await refreshResumeOffer()
    }
  }

  async function dismissResume(): Promise<void> {
    const offer = resumeOffer.value
    if (offer === null) return
    try {
      await deps.cdrip.dismissSession(offer.sessionId)
    } catch (error) {
      notice.value = error instanceof Error ? error.message : 'The session could not be dismissed.'
    } finally {
      await refreshResumeOffer()
    }
  }

  async function refreshResumeOffer(): Promise<void> {
    try {
      resumeOffer.value = await deps.cdrip.unfinishedSession()
    } catch {
      resumeOffer.value = null
    }
  }

  function cancelRip(): void {
    if (status.value === 'ripping') void deps.cdrip.cancel()
  }

  function dismissReport(): void {
    report.value = null
    progress.value = null
    if (status.value === 'done') status.value = 'idle'
  }

  deps.cdrip.onProgress((next) => {
    if (status.value === 'ripping') progress.value = next
  })

  return {
    drives,
    driveId,
    toc,
    notice,
    discId,
    candidates,
    selectedCandidate,
    pickerSettled,
    lookingUp,
    artwork,
    pickingArtwork,
    proposingArtwork,
    artworkError,
    pickArtwork,
    proposeArtwork,
    removeArtwork,
    album,
    albumArtist,
    year,
    tracks,
    destination,
    template,
    destResult,
    collision,
    status,
    progress,
    report,
    detection,
    summary,
    showPicker,
    quietLine,
    preview,
    destReason,
    includedCount,
    headerState,
    destinationOk,
    ripping,
    canResume,
    resumeOffer,
    resumeText,
    ripEnabled,
    startPolling,
    stopPolling,
    refresh,
    pickDestination,
    validateDestination,
    setDestinationPath,
    setTemplate,
    setCollision,
    setAlbum,
    setAlbumArtist,
    setYear,
    setTrackTitle,
    setTrackArtist,
    toggleIncluded,
    setAllIncluded,
    selectCandidate,
    confirmCandidate,
    skipPicker,
    startRip,
    resumeRip,
    dismissResume,
    cancelRip,
    dismissReport,
    trackDurationSec: (number: number) => (toc.value ? trackDurationSec(toc.value, number) : 0)
  }
}

export type CdRipSession = ReturnType<typeof createCdRipSession>
