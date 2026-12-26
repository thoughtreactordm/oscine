import { shallowReactive } from 'vue'
import { briefChanged, normalizeBrief } from './smartPlaylist'

/**
 * Smart-playlist briefs that have been typed and not yet saved, by playlist.
 *
 * The brief is written in a popover, and a popover closes at a click anywhere else
 * — on the list, say, to look at what the brief is about. What was typed is kept for
 * the session, for the playlist it was typed for, until it is saved or typed back to
 * what is stored.
 */
export interface BriefDrafts {
  /** What the field shows. `stored` is the brief as the playlist list has it. */
  text(playlistId: number, stored: string | null): string
  edit(playlistId: number, text: string, stored: string | null): void
  /** Whether there is anything for Save to do. */
  changed(playlistId: number, stored: string | null): boolean
  /** `brief` was saved. */
  saved(playlistId: number, brief: string | null): void
  /** The playlist is gone. Its id may be given to the next one. */
  forget(playlistId: number): void
}

export function createBriefDrafts(): BriefDrafts {
  const drafts = shallowReactive(new Map<number, string>())

  return {
    text: (playlistId, stored) => drafts.get(playlistId) ?? stored ?? '',
    edit(playlistId, text, stored) {
      // Compared as typed. A trailing space changes nothing worth saving, and the
      // field still has to show it.
      if (text === (stored ?? '')) drafts.delete(playlistId)
      else drafts.set(playlistId, text)
    },
    changed(playlistId, stored) {
      const draft = drafts.get(playlistId)
      return draft !== undefined && briefChanged(draft, stored)
    },
    saved(playlistId, brief) {
      // More may have been typed while the save was on its way.
      const draft = drafts.get(playlistId)
      if (draft !== undefined && normalizeBrief(draft) === brief) drafts.delete(playlistId)
    },
    forget: (playlistId) => void drafts.delete(playlistId)
  }
}

/** One for the window: the header that edits a brief comes and goes with its playlist. */
export const briefDrafts = createBriefDrafts()
