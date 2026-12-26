<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { DropdownMenuItem } from '@nuxt/ui'
import { normalizeLabel } from '@shared/genre'
import { MAX_TRACK_ID_PAGE } from '@shared/library'
import type { TrackFacets } from '@shared/library'
import type { TagSuggestion, TrackTagAssignment } from '@shared/tags'
import { collectPagedIds } from '@renderer/panels/pagedIds'
import { libraryTrackId } from '@renderer/panels/tunedeck/libraryTrack'
import { createTagDraft } from '@renderer/panels/tunedeck/tagDraft'
import { library } from '@renderer/ipc'
import { useArtistIdentityStore } from '@renderer/stores/artistIdentity'
import { useBrowseStore } from '@renderer/stores/browse'
import { usePlaybackStore } from '@renderer/stores/playback'
import { useTagsStore } from '@renderer/stores/tags'
import { useTunedeckStore } from '@renderer/stores/tunedeck'

/**
 * The operator's own record of a track — **W15-3**.
 *
 * Two vocabularies kept apart, the same way the store keeps them. The file's
 * genres are shown for reference and are read-only: nothing here touches the file
 * (**D7**). The one way a tag reaches it is the tag write-back (**D28**), which
 * unions the user tags onto the genre of a file the operator reviewed and
 * approved. The user tags are the editable half — the reason this pane exists — and everything in it works
 * with the network unplugged, because a label the operator typed is not a claim
 * about the world that a lookup could settle.
 *
 * ## Add is scoped, remove is not
 *
 * `Add to` names one of three sets — this track, its album, everyone by its
 * artist — because a tag worth applying is often worth applying to more than the
 * one track that happens to be playing (**this is why `tags.add` takes an id
 * batch**). The sets are resolved from `library.listTrackIds`, paged to the end
 * with `collectPagedIds`: a batch that silently stopped at one page would be the
 * quiet-wrong-selection this whole id layer is written to avoid. Removing a chip
 * only ever touches this track. A remove that reached across an album would be a
 * destructive gesture wearing an ✕ meant for one row, and the chip the operator
 * clicked is this track's.
 *
 * ## Why the ids come from a facet lookup
 *
 * The album and artist sets need the numeric facet ids, and the playing `Track`
 * carries neither — only the strings. `library.trackFacets` resolves both in the
 * browse dimension's own space, so `listTrackIds({ artistIds })` picks exactly
 * the set the Artist facet would, the playing track included. It is one indexed
 * local probe, fetched on the same `showing`-gated trigger the deck loads
 * everything else on; a machine with the cable pulled still gets its answer.
 */

const playback = usePlaybackStore()
const tags = useTagsStore()
const tunedeck = useTunedeckStore()
const identity = useArtistIdentityStore()
const browse = useBrowseStore()
const router = useRouter()

/**
 * Opens the library filtered to one genre or tag — the "make the deck chips
 * browse" half of W15-5.
 *
 * The key is the shared casefold, so a file genre and a user tag that spell to
 * the same thing open the same slice. `revealTag` clears the sidebar's other
 * narrowing for the reason it documents; here we then route to the library so
 * the filtered song list is what the operator is looking at, exactly as the
 * relations pane routes after `revealArtist`.
 */
function browseKey(key: string): void {
  browse.revealTag(key)
  void router.push({ name: 'collections' })
}

function browseGenre(genre: string): void {
  const norm = normalizeLabel(genre)
  if (norm) browseKey(norm.key)
}

function browseTag(tag: TrackTagAssignment): void {
  const norm = normalizeLabel(tag.label)
  if (norm) browseKey(norm.key)
}

type Scope = 'track' | 'album' | 'artist'

const scope = ref<Scope>('track')
const facets = ref<TrackFacets | null>(null)

/**
 * The D14 suggestions for the current subject — **W15-4**.
 *
 * Pane-owned and transient: fetched when the subject changes, and reset first so
 * a slow lookup can never paint the last track's genres over this one's. Empty is
 * the ordinary state — consent off, an unresolved artist, an offline machine —
 * and reads as no "Suggested" section at all rather than an error.
 */
const suggestions = ref<TagSuggestion[]>([])

/** Loaded once, lazily, the first time the deck shows this — the vocabulary is library-wide. */
let vocabularyRequested = false

/** What is playing, where it is a track the library can answer for. */
const playingId = computed(() => libraryTrackId(playback.nowPlaying))

const view = computed(() => (playingId.value === null ? undefined : tags.forTrack(playingId.value)))

const state = computed<'standby' | 'episode' | 'loading' | 'ready'>(() => {
  if (!playback.nowPlaying) return 'standby'
  if (playingId.value === null) return 'episode'
  return view.value === undefined ? 'loading' : 'ready'
})

const fileGenres = computed<readonly string[]>(() => view.value?.file ?? [])
const userTags = computed<readonly TrackTagAssignment[]>(() => view.value?.user ?? [])

/**
 * The casefold keys the track already carries, from either vocabulary.
 *
 * The same fold main deduped against (`normalizeLabel`), recomputed here so that
 * accepting a suggestion collapses its chip the instant the store's optimistic
 * add lands — no second lookup, and no chip offering a tag the operator just
 * adopted. Removing a user tag that matched a suggestion re-surfaces it the same
 * way.
 */
const existingKeys = computed(() => {
  const keys = new Set<string>()
  for (const genre of fileGenres.value) {
    const norm = normalizeLabel(genre)
    if (norm) keys.add(norm.key)
  }
  for (const tag of userTags.value) {
    const norm = normalizeLabel(tag.label)
    if (norm) keys.add(norm.key)
  }
  return keys
})

/** Suggestions minus anything the track now carries — weight order kept from main. */
const suggestedTags = computed(() =>
  suggestions.value.filter((tag) => !existingKeys.value.has(normalizeLabel(tag.label)?.key ?? ''))
)

/** The vocabulary as the input's suggestion list — labels only. */
const vocabularyItems = computed(() => tags.vocabulary.map((tag) => tag.label))

const artistName = computed(() => {
  const track = playback.nowPlaying
  return track ? (track.albumArtist ?? track.artist) : null
})

/** How the active `Add to` set reads, so the suggestion chips can name their real reach. */
const scopeNoun = computed(() => {
  if (scope.value === 'album') return 'this album'
  if (scope.value === 'artist') {
    return artistName.value ? `everything by ${artistName.value}` : 'everything by this artist'
  }
  return 'this track'
})

/** What an add acts on: a track, and how far around it the label reaches. */
interface TagSubject {
  readonly trackId: number
  readonly title: string
  readonly artistName: string | null
  readonly scope: Scope
  readonly facets: TrackFacets | null
}

const subject = computed<TagSubject | null>(() => {
  const track = playback.nowPlaying
  if (!track || playingId.value === null) return null
  return {
    trackId: playingId.value,
    title: track.title,
    artistName: artistName.value,
    scope: scope.value,
    facets: facets.value
  }
})

const draft = createTagDraft<TagSubject>({
  subject: () => subject.value,
  key: (about) => about.trackId,
  apply: applyLabel
})
const { text: draftText, held, failed, busy } = draft

/** The write that did not go through, other than an add typed into the input. */
const problem = ref<string | null>(null)

/** Whose tag is being typed, once that is no longer the track playing. */
const heldNoun = computed(() => {
  const about = held.value
  if (!about) return null
  if (about.scope === 'album') return `the album of “${about.title}”`
  if (about.scope === 'artist') return `everything by ${about.artistName ?? 'that artist'}`
  return `“${about.title}”`
})

const scopeItems = computed(() => [
  { label: 'This track', value: 'track' as const },
  {
    label: 'This album',
    value: 'album' as const,
    disabled: facets.value?.albumId == null
  },
  {
    label: artistName.value ? `Everything by ${artistName.value}` : 'Everything by this artist',
    value: 'artist' as const,
    disabled: facets.value?.artistId == null
  }
])

watch(
  [() => tunedeck.showing, playingId],
  ([showing, trackId], [, before]) => {
    // A new subject starts on its own track, never on the last one's album — a
    // stale `Add to` is the one way this pane could tag a set nobody chose. The
    // deck closing is not a new subject, and a tag half typed keeps its scope.
    if (trackId !== before) {
      scope.value = 'track'
      facets.value = null
      problem.value = null
    }
    if (!showing || trackId === null) return
    // Defensive: `useDeckData` ensures this for the badge, but the pane must draw
    // even if it did not. Idempotent in the store.
    void tags.ensureTrack(trackId)
    if (!vocabularyRequested) {
      vocabularyRequested = true
      void tags.loadVocabulary()
    }
    void loadFacets(trackId)
  },
  { immediate: true }
)

/**
 * Suggestions follow the resolved *artist*, not the raw track — the second
 * watcher `useDeckData` runs, and for its reason. The deck resolves the identity
 * asynchronously (`identity.load`), so at the instant the track changes there is
 * no MBID on the `artists` row yet; loading on the track trigger would race the
 * resolution and read an empty answer that nothing re-asks. Watching the store's
 * resolved MBID instead means the "Suggested" section fills when the identity
 * arrives, refreshes when the operator corrects it in the picker, and clears for
 * an artist resolved to "none of these" rather than stranding the last one's.
 *
 * The MBID here is only the readiness signal; `loadSuggestions` passes the
 * current track id, and main reads that track's own artist row — so a suggestion
 * is always the playing track's artist's, whatever the store happens to show for
 * a frame across a skip.
 */
watch(
  [() => tunedeck.showing, playingId, () => identity.resolution?.mbid ?? null],
  ([showing, trackId, mbid]) => {
    suggestions.value = []
    if (!showing || trackId === null || mbid === null) return
    void loadSuggestions(trackId)
  },
  { immediate: true }
)

async function loadSuggestions(trackId: number): Promise<void> {
  const resolved = await tags.suggest(trackId)
  // The subject can change across the await; only the current track's
  // suggestions belong on screen.
  if (playingId.value === trackId) suggestions.value = resolved
}

async function loadFacets(trackId: number): Promise<void> {
  const resolved = await library.trackFacets(trackId)
  // The track can change across the await; only the current subject's facets
  // belong on screen.
  if (playingId.value === trackId) facets.value = resolved
}

async function resolveScopeTrackIds(about: TagSubject): Promise<number[]> {
  const albumId = about.facets?.albumId
  if (about.scope === 'album' && albumId != null) {
    return collectPagedIds(MAX_TRACK_ID_PAGE, (offset, limit) =>
      library.listTrackIds({
        albumIds: [albumId],
        sort: 'trackNo',
        direction: 'asc',
        offset,
        limit
      })
    )
  }
  const artistId = about.facets?.artistId
  if (about.scope === 'artist' && artistId != null) {
    return collectPagedIds(MAX_TRACK_ID_PAGE, (offset, limit) =>
      library.listTrackIds({
        artistIds: [artistId],
        sort: 'artist',
        direction: 'asc',
        offset,
        limit
      })
    )
  }
  return [about.trackId]
}

/** Applies one label to a subject's set. False when it did not all go through. */
async function applyLabel(about: TagSubject, label: string): Promise<boolean> {
  const ids = await resolveScopeTrackIds(about)
  return ids.length === 0 || (await tags.add(ids, label)) !== null
}

/**
 * A commit can arrive twice from one gesture — `UInputMenu` fires `create` and
 * then selects the new value, which fires `update:modelValue` too. The set
 * absorbs the pair within the tick and clears on the next, so one keystroke is
 * one add whichever events the component chose to send.
 */
const committing = new Set<string>()

function commit(raw: string): void {
  const label = raw.trim()
  const key = label.toLowerCase()
  if (key === '' || committing.has(key)) return
  committing.add(key)
  void nextTick(() => committing.delete(key))
  void draft.commit(label)
}

/**
 * Applies one label to a named set around the current track — a suggestion chip's
 * gesture at `scope.value`, and a chip's elevate menu at an explicit `album`/
 * `artist`. Elevating is an ordinary add: the tag is already the operator's, so
 * lifting it to the album or artist just widens the set it sits on, and a track
 * that already carries it is a harmless re-cover (`tags.add` upserts).
 */
async function applyLabelToScope(label: string, target: Scope): Promise<void> {
  const about = subject.value
  if (!about) return
  problem.value = null
  await draft.run(async () => {
    const applied = await applyLabel({ ...about, scope: target }, label).catch(() => false)
    if (!applied) problem.value = `Couldn’t add “${label}”. Try again.`
  })
}

/**
 * A chip's elevate menu — raise this one tag from the track it sits on to the
 * album or the whole artist. Remove stays the ✕'s job and stays track-only: a
 * remove that reached an album would be a destructive gesture on a one-row
 * control, so only the widening lives here.
 */
function elevateItems(tag: TrackTagAssignment): DropdownMenuItem[][] {
  return [
    [
      {
        label: 'Browse this tag',
        icon: 'i-tabler-list-search',
        onSelect: () => browseTag(tag)
      }
    ],
    [
      {
        label: 'Apply to this album',
        icon: 'i-tabler-disc',
        disabled: busy.value || facets.value?.albumId == null,
        onSelect: () => void applyLabelToScope(tag.label, 'album')
      },
      {
        label: artistName.value
          ? `Apply to everything by ${artistName.value}`
          : 'Apply to everything by this artist',
        icon: 'i-tabler-microphone-2',
        disabled: busy.value || facets.value?.artistId == null,
        onSelect: () => void applyLabelToScope(tag.label, 'artist')
      }
    ]
  ]
}

function onSelectExisting(value: string | undefined): void {
  if (value != null) commit(value)
}

async function removeTag(tag: TrackTagAssignment): Promise<void> {
  const about = subject.value
  if (!about) return
  problem.value = null
  await draft.run(async () => {
    if ((await tags.remove([about.trackId], tag.id)) === null) {
      problem.value = `Couldn’t remove “${tag.label}”. Try again.`
    }
  })
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain">
    <template v-if="state === 'ready'">
      <!--
        The file's own genres, and it says so. Muted, no ✕: they stay read-only
        because nothing here writes to the file (D7), and a chip that looked
        removable would be promising an edit this pane does not make.
        They are, however, a button now: clicking one browses the library by that
        genre (W15-5), which reads it without writing it.
      -->
      <section v-if="fileGenres.length > 0" class="flex flex-col gap-1.5">
        <h3 class="text-xs font-medium text-muted">From the file</h3>
        <ul class="m-0 flex list-none flex-wrap gap-1.5 p-0">
          <li v-for="genre in fileGenres" :key="genre">
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-full bg-elevated/50 px-2 py-0.5 text-xs text-muted outline-none transition-colors hover:bg-elevated hover:text-default focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/70"
              :aria-label="`Browse the library by ${genre}`"
              :title="`“${genre}” — from the file’s tag, read-only. Browse the library by it.`"
              @click="browseGenre(genre)"
            >
              <UIcon
                name="i-tabler-file-music"
                class="size-3 shrink-0 text-dimmed"
                aria-hidden="true"
              />
              {{ genre }}
            </button>
          </li>
        </ul>
      </section>

      <!-- The editable half: the operator's own labels on this track. -->
      <section class="flex flex-col gap-1.5">
        <h3 class="text-xs font-medium text-muted">Your tags</h3>
        <ul v-if="userTags.length > 0" class="m-0 flex list-none flex-wrap gap-1.5 p-0">
          <li
            v-for="tag in userTags"
            :key="tag.id"
            class="group inline-flex items-center gap-0.5 rounded-full bg-primary/10 py-0.5 pr-1 pl-2 text-xs text-default"
          >
            <span class="mr-0.5">{{ tag.label }}</span>
            <UDropdownMenu :items="elevateItems(tag)" :content="{ align: 'end', sideOffset: 4 }">
              <button
                type="button"
                class="flex size-4 items-center justify-center rounded-full text-dimmed outline-none transition-colors hover:bg-primary/20 hover:text-default focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/70 disabled:opacity-50"
                :disabled="busy"
                :aria-label="`Apply ${tag.label} to this album or artist`"
                :title="`Apply “${tag.label}” to this album or artist`"
              >
                <UIcon name="i-tabler-chevron-down" class="size-3" aria-hidden="true" />
              </button>
            </UDropdownMenu>
            <button
              type="button"
              class="flex size-4 items-center justify-center rounded-full text-dimmed outline-none transition-colors hover:bg-primary/20 hover:text-default focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/70 disabled:opacity-50"
              :disabled="busy"
              :aria-label="`Remove ${tag.label} from this track`"
              :title="`Remove “${tag.label}” from this track`"
              @click="removeTag(tag)"
            >
              <UIcon name="i-tabler-x" class="size-3" aria-hidden="true" />
            </button>
          </li>
        </ul>
        <p v-else class="text-xs text-muted">No tags of your own on this track yet.</p>
      </section>

      <!--
        Suggested — W15-4. Genres and tags MusicBrainz records for this track's
        artist, vote-ordered and already deduped against both vocabularies above.
        Nothing auto-applies: each chip is a button, and tapping it is an ordinary
        add through the `Add to` scope below, so acceptance makes the claim the
        operator's own record (R5) at whatever reach they chose. A dashed outline
        and a + say "not yours yet"; the moment one is adopted it collapses out.
      -->
      <section v-if="suggestedTags.length > 0" class="flex flex-col gap-1.5">
        <h3 class="text-xs font-medium text-muted">Suggested</h3>
        <ul class="m-0 flex list-none flex-wrap gap-1.5 p-0">
          <li v-for="tag in suggestedTags" :key="tag.label">
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-full border border-dashed border-primary/40 py-0.5 pr-2 pl-1.5 text-xs text-muted outline-none transition-colors hover:border-primary/60 hover:bg-primary/10 hover:text-default focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/70 disabled:opacity-50"
              :disabled="busy"
              :aria-label="`Add ${tag.label} to ${scopeNoun}`"
              :title="`Suggested by MusicBrainz (${tag.count} votes). Adds to ${scopeNoun}.`"
              @click="applyLabelToScope(tag.label, scope)"
            >
              <UIcon name="i-tabler-plus" class="size-3 shrink-0 text-dimmed" aria-hidden="true" />
              {{ tag.label }}
            </button>
          </li>
        </ul>
      </section>
    </template>

    <p v-else-if="state === 'standby'" class="px-1 py-4 text-center text-xs text-muted">
      Nothing playing. This follows the current track.
    </p>

    <p v-else-if="state === 'episode'" class="px-1 py-4 text-center text-xs text-muted">
      Podcast episodes are not part of the library, so they have no tags.
    </p>

    <p v-else class="px-1 py-4 text-center text-xs text-dimmed">Looking…</p>

    <!--
      Add is the one action with a reach. `Add to` names the set; removing a
      chip above never touches anything but this track, which is why the scope
      sits with the add and not over the whole pane.

      Outside the block above because it outlives it: a tag half typed when the
      track changes stays, still about the track it was started on, and says so.
      Hidden rather than unmounted, because the input wipes its text on mounting.
    -->
    <div v-show="state === 'ready' || draftText !== ''" class="mt-auto flex flex-col gap-1 pt-1">
      <p v-if="problem" role="alert" class="text-xs text-error">{{ problem }}</p>
      <p v-if="failed !== null" role="alert" class="text-xs text-error">
        Couldn’t add “{{ failed }}”. Try again.
      </p>
      <p v-if="heldNoun" class="flex items-center gap-1 text-xs text-muted" aria-live="polite">
        <span class="min-w-0 truncate">For {{ heldNoun }}</span>
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-tabler-x"
          class="size-4 shrink-0 justify-center p-0"
          aria-label="Discard this tag"
          title="Discard this tag"
          @click="draft.discard()"
        />
      </p>
      <div class="flex items-center gap-1.5">
        <USelect
          v-if="!held"
          :model-value="scope"
          value-key="value"
          :items="scopeItems"
          size="xs"
          class="shrink-0"
          aria-label="Add to"
          @update:model-value="scope = $event"
        />
        <UInputMenu
          v-model:search-term="draftText"
          :model-value="undefined"
          :items="vocabularyItems"
          :create-item="true"
          :reset-search-term-on-blur="false"
          size="xs"
          icon="i-tabler-tag"
          placeholder="Add a tag…"
          class="min-w-0 flex-1"
          aria-label="Add a tag"
          @update:model-value="onSelectExisting"
          @create="commit"
        />
      </div>
    </div>
  </div>
</template>
