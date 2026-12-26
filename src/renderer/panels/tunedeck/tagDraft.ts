import { computed, nextTick, ref, shallowRef, watch, type ComputedRef, type Ref } from 'vue'

/**
 * A tag being typed, and what it is being typed about.
 *
 * The two tag panes follow the transport, so a track can change under a half-typed
 * tag. What was typed then belongs to the track, album or artist that was playing
 * when typing began: landing it on whatever plays next puts a label on tracks the
 * operator never meant, and wiping it loses the label. So the subject is held from
 * the first character until the text is used or cleared, and the pane says whose it
 * is while that is not the one playing.
 *
 * Free of `@renderer` and the DOM, so the rule can be tested in plain Node.
 */
export interface TagDraft<S> {
  /** The input's text. The pane binds it to the input menu's search term. */
  readonly text: Ref<string>
  /** What a commit would act on: the held subject, or the one playing now. */
  readonly target: ComputedRef<S | null>
  /** The subject being typed about, once it is no longer the one playing. */
  readonly held: ComputedRef<S | null>
  /** The label of a commit that did not go through, until the next one. */
  readonly failed: Ref<string | null>
  /** Writes under way, commits waiting their turn included. */
  readonly busy: ComputedRef<boolean>
  /** Applies a label to the target. The text is spent, unless the write fails. */
  commit(label: string): Promise<void>
  /** Runs another write on the same subject matter, after the ones before it. */
  run(work: () => Promise<unknown>): Promise<void>
  /** Drops the text and lets go of a held subject. */
  discard(): void
}

export interface TagDraftOptions<S> {
  /** What is playing, as this pane acts on it, or `null` for nothing. */
  readonly subject: () => S | null
  /** What makes two of them the same: facets that arrive late do not. */
  readonly key: (subject: S) => number
  /** The write. Answers false, or rejects, when it did not all go through. */
  readonly apply: (subject: S, label: string) => Promise<boolean>
}

export function createTagDraft<S extends object>(options: TagDraftOptions<S>): TagDraft<S> {
  const text = ref('')
  const failed = ref<string | null>(null)
  const pinned = shallowRef<S | null>(null)
  const live = computed(options.subject)
  const pending = ref(0)

  const samePlaying = (subject: S): boolean =>
    live.value !== null && options.key(live.value) === options.key(subject)

  const held = computed(() =>
    pinned.value !== null && !samePlaying(pinned.value) ? pinned.value : null
  )
  const target = computed(() => held.value ?? live.value)

  // `sync`, so the subject is caught as it was the moment before it moved, scope
  // and all, and not after the pane has reset itself for the next track.
  watch(
    live,
    (_now, before) => {
      if (text.value === '' || before === null || samePlaying(before)) return
      // Already held for something that played earlier: the text is still its.
      const earlier = pinned.value
      if (earlier !== null && options.key(earlier) !== options.key(before)) return
      pinned.value = before
    },
    { flush: 'sync' }
  )
  watch(
    text,
    async (value) => {
      if (value !== '') return
      // The input clears itself while it reports what was picked, in no order to
      // rely on, so the subject outlives the text by a tick.
      await nextTick()
      if (text.value !== '') return
      pinned.value = null
      failed.value = null
    },
    { flush: 'sync' }
  )

  // One write after another. A second tag entered while the first is still being
  // written used to be dropped.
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

  async function commit(label: string): Promise<void> {
    const subject = target.value
    if (subject === null) return
    text.value = ''
    failed.value = null
    await run(async () => {
      if (await options.apply(subject, label).catch(() => false)) return
      failed.value = label
      // Put it back to try again, unless something else is being typed by now.
      if (text.value !== '') return
      pinned.value = subject
      text.value = label
    })
  }

  return {
    text,
    target,
    held,
    failed,
    busy: computed(() => pending.value > 0),
    commit,
    run,
    discard() {
      text.value = ''
      failed.value = null
      pinned.value = null
    }
  }
}
