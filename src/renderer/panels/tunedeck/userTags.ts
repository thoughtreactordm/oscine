import { computed, ref, type ComputedRef } from 'vue'
import type { TagCoverage, TrackTagView } from '@shared/tags'

/**
 * What the Tags group's shut header says — **W15-3**.
 *
 * A module beside `favoriteSongs.ts` and for its reason: the branch is the part
 * worth a test, and a `.vue` file cannot be imported under a Vitest with no Vue
 * plugin. The pane is the editing; this is the one decision its badge renders.
 */

/**
 * The badge on the shut group: how many tags of the operator's own sit on the
 * playing track, or `null` for none.
 *
 * User tags only. The file's genres are the file's record and not the operator's,
 * and a shut group whose whole question is "what have I said about this" must not
 * answer it with what someone else's tagger wrote — a track carrying three ID3
 * genres and no user tag has nothing of the operator's in here, and the badge
 * says so by not appearing. `null` rather than `'0'`, exactly as every other deck
 * badge returns it: the number exists to answer "is it worth opening", and a bare
 * heading answers that in the negative at least as well as a zero does.
 */
export function countUserTags(view: TrackTagView | undefined): string | null {
  if (!view) return null
  const total = view.user.length
  return total === 0 ? null : String(total)
}

/**
 * The question the artist's Tags pane asks before it takes a tag off a whole
 * catalogue. The count is the point: a tag on three hundred tracks may have been
 * put there one track at a time, and nothing brings it back.
 */
export function removalPrompt(
  tag: TagCoverage,
  artistName: string | null
): { title: string; message: string } {
  const tracks = tag.carried === 1 ? '1 track' : `${tag.carried.toLocaleString()} tracks`
  return {
    title: `Remove “${tag.label}”?`,
    message: `This takes the tag off ${tracks} by ${artistName ?? 'this artist'}. It can’t be undone.`
  }
}

/**
 * Serialises tag writes so a second gesture while one is in flight queues behind
 * it instead of being dropped or racing.
 */
export function createTagWriteQueue(): {
  readonly busy: ComputedRef<boolean>
  run(work: () => Promise<unknown>): Promise<void>
} {
  const pending = ref(0)
  let queue: Promise<unknown> = Promise.resolve()

  function run(work: () => Promise<unknown>): Promise<void> {
    pending.value += 1
    const done = queue.then(work).then(
      () => {},
      () => {}
    )
    queue = done.then(() => {
      pending.value -= 1
    })
    return done
  }

  return {
    busy: computed(() => pending.value > 0),
    run
  }
}
