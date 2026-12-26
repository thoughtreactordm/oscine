import { defineStore } from 'pinia'
import { library, overrides, tagWriteback } from '@renderer/ipc'
import { useLibraryRootsStore } from '@renderer/stores/libraryRoots'
import { createTagWritebackState } from '@renderer/stores/tagWritebackState'

/** The staged review's state (**W16-6**), wired to IPC. See `tagWritebackState.ts`. */
export const useTagWritebackStore = defineStore('tagWriteback', () => {
  const libraryRoots = useLibraryRootsStore()
  return createTagWritebackState({
    bridge: tagWriteback,
    discard: (trackIds) => overrides.discard(trackIds),
    stageComputedReplayGain: () => library.stageComputedReplayGain(),
    markChanged: () => libraryRoots.markChanged()
  })
})
