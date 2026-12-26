<script setup lang="ts">
import { computed } from 'vue'
import type { ContextMenuItem } from '@nuxt/ui'
import ColumnChooser from '@renderer/panels/ColumnChooser.vue'
import FocusedBackdrop from '@renderer/panels/FocusedBackdrop.vue'
import FocusedHeader from '@renderer/panels/FocusedHeader.vue'
import GroupChooser from '@renderer/panels/GroupChooser.vue'
import TrackList from '@renderer/panels/TrackList.vue'
import { beginRowDrag, endRowDrag, lazily } from '@renderer/panels/trackDrag'
import { trackMenuItems } from '@renderer/panels/trackMenu'
import { allSongsPlayParams } from '@renderer/panels/discoverShelves'
import { editMetadataMenuItem } from '@renderer/panels/metadataMenu'
import { useMeasureReplayGainMenu } from '@renderer/panels/replayGainMenu'
import { useTrackActions } from '@renderer/panels/useTrackActions'
import { useTrackActivation } from '@renderer/panels/useTrackActivation'
import type {
  TrackListDrag,
  TrackListGroupMenu,
  TrackListMenu
} from '@renderer/panels/trackListSource'
import {
  queueCommandLabel,
  queueIds,
  queueRows,
  type QueueTarget
} from '@renderer/playback/queueCommands'
import { useAddToPlaylistStore } from '@renderer/stores/addToPlaylist'
import { usePlaybackStore } from '@renderer/stores/playback'
import { useQueueCommandsStore } from '@renderer/stores/queueCommands'
import { useTrackColumnsStore } from '@renderer/stores/columns'
import { useFocusedHeaderStore } from '@renderer/stores/focusedHeader'
import { useTrackListStore } from '@renderer/stores/trackList'
import type { Track } from '@shared/library'

/**
 * The library tab's body: the song list and the chrome that describes it.
 *
 * The predicate it renders is written to the track list store by `Sources`,
 * which the frame mounts as this tab's sidebar. The two are siblings under a
 * routed layout now rather than parent and child, so the store carries what the
 * `filters-change` emit used to.
 *
 * When the predicate names one genre, one artist or one album, the compact
 * "Songs" bar becomes a focused header — identity, a handful of facts, and for
 * artists and albums the same set-back picture the Tunedeck stands on. The
 * section's `isolate` is what lets that backdrop paint above the panel and
 * below the chrome without the list opting in.
 */
const trackList = useTrackListStore()
const columns = useTrackColumnsStore()
const playback = usePlaybackStore()
const queue = useQueueCommandsStore()
const addToPlaylist = useAddToPlaylistStore()
const trackActions = useTrackActions()
const focus = useFocusedHeaderStore()
const measureReplayGainItem = useMeasureReplayGainMenu()

/**
 * The ordering, shown only when its column is not.
 *
 * A hidden sort column still orders the list, and with no header to carry the
 * arrow the state would otherwise be invisible — the user would see a list
 * sorted by something with no way to tell what. The chooser is where it is
 * changed; this is where it is read.
 */
const hiddenSort = computed(() =>
  columns.isVisible(trackList.sort) ? null : columns.specOf(trackList.sort)
)

function playTrack(track: Track, index: number): void {
  void playback.playFromList({
    sort: trackList.sort,
    direction: trackList.direction,
    filters: trackList.filters,
    index,
    track
  })
}

/**
 * What a double-click does here, which `interface.trackActivation` decides.
 *
 * The row menu's own Play still calls `playTrack` directly — the setting is
 * about the gesture with no name on it, not about a verb the operator picked.
 */
const activation = useTrackActivation(playTrack)

/**
 * The rows a gesture is about: the selection when the row is in it, that row
 * alone when it is not.
 *
 * `resolveSelection` is the only honest way to read a selection as an ordered
 * list — it goes through main, so it is right after a re-sort and does not
 * depend on which rows happen to be mounted. That is also why it is a promise
 * and why `dragstart` cannot wait for it; see `trackDrag.ts`.
 */
function trackIdsFor(index: number): () => Promise<readonly number[]> {
  if (trackList.isSelectedAt(index)) return lazily(() => trackList.resolveSelection())
  const track = trackList.rowAt(index)
  return () => Promise.resolve(track ? [track.id] : [])
}

function rowCount(index: number): number {
  return trackList.isSelectedAt(index) ? Math.max(1, trackList.selectionCount) : 1
}

/**
 * The library is a drag *source* and never a target — dropping tracks onto the
 * library would have to mean copying files, which v1 does not do (D7's
 * neighbour: nothing here writes to disk).
 */
const drag: TrackListDrag = {
  enabled: true,
  indicatorAt: () => null,
  start(index) {
    beginRowDrag({
      count: rowCount(index),
      playlistId: null,
      trackIds: trackIdsFor(index),
      // Library rows are not playlist entries, so there is nothing to reorder.
      entryIds: null
    })
    return true
  },
  over: () => false,
  drop: () => {},
  end: endRowDrag
}

/**
 * The row menu.
 *
 * A single loaded row gets the shared single-track set (**G8**) — Play, the two
 * queue verbs, add to playlist, view artist/album, track info — so this menu, the
 * playlist pane's, a Curate card's and Now Playing's cannot drift; see
 * `trackMenu`. A multi-select keeps the count-aware verbs and drops the
 * single-track ones, which have nothing to say for a heterogeneous selection:
 * "view artist" of four thousand rows is not a verb.
 *
 * Both queue verbs come from `queueCommands`, wording included, so W7-2's deck
 * pane inherits them rather than restating them. The playlist half is the same
 * import the sidebar's facet menus use, which carries "New playlist…" here
 * without this view knowing there is a modal.
 *
 * A single loaded row is handed over as a *row*, a multi-select as ids. The
 * queue holds display snapshots, and the list resolves a selection through main
 * precisely so it never has to keep the rows for one.
 */
const menu: TrackListMenu = (index): ContextMenuItem[] => {
  const count = rowCount(index)
  const track = count === 1 ? trackList.rowAt(index) : undefined
  // W25-7: a forced re-measure of the row or the selection. Tracks stay tracks —
  // only an album menu expands to the whole album.
  const trackIds = trackIdsFor(index)
  const target = targetFor(index)
  const measure = measureReplayGainItem(async () => ({ trackIds: await trackIds() }))
  if (track) {
    const items = trackMenuItems({
      play: () => playTrack(track, index),
      playNext: () => void target().then(queue.playNext),
      addToQueue: () => void target().then(queue.addToQueue),
      // No suggested name: one song title would be an odd name for a playlist.
      addToPlaylist: addToPlaylist.menuItem({ count, trackIds }),
      viewArtist: trackActions.viewArtist(trackActions.artistOf(track)),
      viewAlbum: trackActions.viewAlbum(track.album),
      trackInfo: trackActions.showInfo(track),
      editMetadata: trackActions.editTrack(track)
    })
    return [...items, measure]
  }
  return [
    {
      label: queueCommandLabel('playNext', count),
      icon: 'i-tabler-corner-right-down',
      onSelect: () => void target().then(queue.playNext)
    },
    {
      label: queueCommandLabel('addToQueue', count),
      icon: 'i-tabler-list-numbers',
      onSelect: () => void target().then(queue.addToQueue)
    },
    { type: 'separator' },
    // No suggested name: a track selection has nothing to call itself, and the
    // one row case would suggest a song title for a playlist.
    addToPlaylist.menuItem({ count, trackIds }),
    { type: 'separator' },
    editMetadataMenuItem(trackActions.editTracks(count, trackIds)),
    measure
  ]
}

/**
 * The album-header menu: the same three verbs, aimed at a whole run.
 *
 * The run's rows are a contiguous span of the list as it is currently filtered
 * and sorted, so they resolve through `idsInRange` rather than by re-querying
 * the album — which would quietly ignore the browse predicate and hand over
 * tracks the operator cannot see. It also means the untagged run works, and it
 * has no album id to query by at all.
 *
 * Nothing here touches the selection. The album under the pointer is what the
 * verb is about, whatever is ticked elsewhere.
 */
const groupMenu: TrackListGroupMenu = (run): ContextMenuItem[] => {
  const count = run.group.trackCount
  const trackIds = lazily(() => trackList.idsInRange(run.firstOffset, run.firstOffset + count - 1))
  // Now, while the run's offsets still describe the rows on screen. A failure is
  // the verb's to report, if one is chosen.
  void trackIds().catch(() => {})
  const album = run.group.title ?? 'Unknown album'
  const albumId = run.group.albumId
  return [
    {
      label: queueCommandLabel('playNext', count),
      icon: 'i-tabler-corner-right-down',
      onSelect: () => void trackIds().then((ids) => queue.playNext(queueIds(ids)))
    },
    {
      label: queueCommandLabel('addToQueue', count),
      icon: 'i-tabler-list-numbers',
      onSelect: () => void trackIds().then((ids) => queue.addToQueue(queueIds(ids)))
    },
    { type: 'separator' },
    addToPlaylist.menuItem({ count, trackIds, suggestedName: album }),
    { type: 'separator' },
    editMetadataMenuItem(trackActions.editTracks(count, trackIds, album)),
    // W25-7: by album id, so main measures the whole album rather than the run
    // the browse predicate left visible. The untagged run has no album to name.
    ...(albumId === null ? [] : [measureReplayGainItem(async () => ({ albumIds: [albumId] }))])
  ]
}

/**
 * What a queue verb is aimed at, resolved the same way the drag resolves.
 *
 * Ids rather than the `Set` behind the selection, because a set has no order
 * and the visible one is the whole point — `resolveSelection` is where that
 * order lives, which is why this is a promise. The offset is read here and now, and
 * only the ids are resolved later.
 */
function targetFor(index: number): () => Promise<QueueTarget> {
  if (trackList.isSelectedAt(index)) {
    return async () => queueIds(await trackList.resolveSelection())
  }
  const track = trackList.rowAt(index)
  return () => Promise.resolve(queueRows(track ? [track] : []))
}
</script>

<template>
  <section
    class="relative isolate flex h-full min-h-0 min-w-0 flex-col overflow-hidden"
    aria-label="Songs"
  >
    <FocusedBackdrop />

    <div
      class="flex shrink-0 gap-2"
      :class="
        focus.kind
          ? 'items-start bg-transparent px-3 pb-4 pt-5'
          : 'h-9 items-center border-b border-default bg-elevated/40 px-2'
      "
    >
      <FocusedHeader v-if="focus.kind" />
      <template v-else>
        <UIcon name="i-tabler-playlist" class="size-4 text-primary" />
        <h2 class="font-semibold text-highlighted">Songs</h2>
        <UTooltip text="Shuffle all songs">
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-tabler-dice-5"
            aria-label="Shuffle all songs"
            @click="playback.shuffleFromList(allSongsPlayParams())"
          />
        </UTooltip>
      </template>

      <!--
        One cluster, one midline. The focused bar is `items-start` so this sits
        with the title rather than in the middle of the tags, and the inner
        `items-center` is what keeps the count and both choosers on the same
        line — they are different heights (text vs. two buttons that were not
        even the same size) and per-item `mt-*` was pretending they were not.
      -->
      <div class="ml-auto flex shrink-0 items-center gap-2" :class="{ 'h-8': focus.kind }">
        <UBadge
          v-if="hiddenSort"
          color="neutral"
          variant="subtle"
          size="sm"
          :icon="trackList.direction === 'asc' ? 'i-tabler-chevron-up' : 'i-tabler-chevron-down'"
        >
          {{ hiddenSort.title ?? hiddenSort.label }}
        </UBadge>

        <span
          v-if="trackList.selectionCount > 0"
          class="text-xs tabular-nums text-primary"
          aria-live="polite"
        >
          {{ trackList.selectionCount.toLocaleString() }}
          selected
        </span>
        <span class="text-xs tabular-nums text-muted">
          {{ trackList.total.toLocaleString() }}
        </span>

        <GroupChooser
          size="sm"
          :groupable="trackList.sort === 'album'"
          hint="Albums are grouped when the list is sorted by Album, which selecting an artist does. Sorted by another column, the albums interleave and there are no runs to head."
        />
        <ColumnChooser />
      </div>
    </div>
    <div class="min-h-0 flex-1">
      <TrackList
        :source="trackList"
        :drag="drag"
        :menu="menu"
        :group-menu="groupMenu"
        @activate="activation.activate"
      />
    </div>
  </section>
</template>
