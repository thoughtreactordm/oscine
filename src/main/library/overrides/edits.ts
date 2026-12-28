import { OscineError } from '@shared/errors'
import type { OverrideField, OverridePatch } from '@shared/overrides'
import {
  isEditableTagField,
  tagField,
  type TagFieldKey,
  type TagFieldPatch
} from '@shared/tagFields'
import type { LibraryChangeNotifier } from '../changes'
import type { MetadataReader, TrackTags } from '../metadata'
import type { LibraryStore } from '../store'
import type { TagOverrideStore } from './tagOverrides'

/** What a track's file holds, read for a revert to put back. */
export interface TrackFileTags {
  readonly trackId: number
  readonly file: TrackTags
}

/**
 * The correction writes, each done by the time its call returns.
 *
 * `LibraryService` is what the IPC layer calls, and it is async. The agent journal
 * needs these instead: it wraps an edit and the record of it in one transaction,
 * and there is one connection, so a transaction left open across an `await` takes
 * in whatever else is written meanwhile and rolls it back with the edit. Hence one
 * synchronous step per write, and the only slow part, reading files, apart from it.
 */
export class OverrideEdits {
  constructor(
    private readonly deps: {
      readonly store: LibraryStore
      readonly tagOverrides: TagOverrideStore
      readonly changes: LibraryChangeNotifier
      readonly readMetadata: MetadataReader
    }
  ) {}

  setOverrides(request: { trackIds: readonly number[]; patch: OverridePatch }): void {
    this.deps.store.setOverrides(request.trackIds, request.patch, Date.now())
    if (Object.keys(request.patch).length > 0) {
      this.deps.changes.notify({ overrides: request.trackIds })
    }
  }

  /**
   * The files' own tags, which is what {@link clearOverrides} puts back; the store
   * does not read files. A track whose file cannot be read is left out, so it keeps
   * its correction.
   */
  async readFiles(trackIds: readonly number[]): Promise<TrackFileTags[]> {
    const files: TrackFileTags[] = []
    for (const trackId of new Set(trackIds)) {
      const absPath = this.deps.store.resolveTrackPath(trackId)
      if (absPath === null) continue
      try {
        files.push({ trackId, file: await this.deps.readMetadata(absPath) })
      } catch {
        // Unreadable file — leave its override in place rather than guess a revert.
      }
    }
    return files
  }

  clearOverrides(request: {
    files: readonly TrackFileTags[]
    fields: readonly OverrideField[]
  }): void {
    this.deps.store.revertOverrides(request.files, request.fields, Date.now())
    if (request.fields.length > 0 && request.files.length > 0) {
      this.deps.changes.notify({ overrides: request.files.map((entry) => entry.trackId) })
    }
  }

  setTagOverrides(request: { trackIds: readonly number[]; patch: TagFieldPatch }): void {
    // The hand-edit sink `tagOverrides.set` and MCP `stage_tag_changes` share.
    // Both validate first; this is the backstop that keeps a hand-typed gain out
    // of `track_tag_overrides` whoever calls it (D37 Decision B). ReplayGain
    // staging writes through its own path, never this one.
    for (const key of Object.keys(request.patch)) {
      const field = tagField(key)
      if (field === undefined || !isEditableTagField(field)) {
        throw new OscineError('invalid-request', `${key} is not a hand-editable tag field.`)
      }
    }
    this.deps.tagOverrides.set(request.trackIds, request.patch, Date.now())
    if (Object.keys(request.patch).length > 0) {
      this.deps.changes.notify({ tagOverrides: request.trackIds })
    }
  }

  revertTagOverrides(request: {
    trackIds: readonly number[]
    fields: readonly TagFieldKey[]
  }): void {
    this.deps.tagOverrides.revert(request.trackIds, request.fields)
    if (request.fields.length > 0) this.deps.changes.notify({ tagOverrides: request.trackIds })
  }
}
