import { defineStore } from 'pinia'
import { artwork, overrides, tagOverrides } from '@renderer/ipc'
import { useLibraryRootsStore } from '@renderer/stores/libraryRoots'
import { createTrackEditState } from '@renderer/stores/trackEditState'

/** The metadata editor's state (**W16**), wired to IPC. See `trackEditState.ts`. */
export const useTrackEditStore = defineStore('trackEdit', () => {
  const libraryRoots = useLibraryRootsStore()
  return createTrackEditState({
    overrides,
    tagOverrides,
    artwork,
    markChanged: () => libraryRoots.markChanged()
  })
})
