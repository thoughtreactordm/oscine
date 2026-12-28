import { defineStore } from 'pinia'
import { artists } from '@renderer/ipc'
import { createArtistIdentityState } from '@renderer/stores/artistIdentityState'

/** Who is playing, as an identity (**R5**), wired to IPC. See `artistIdentityState.ts`. */
export const useArtistIdentityStore = defineStore('artistIdentity', () =>
  createArtistIdentityState(artists)
)
