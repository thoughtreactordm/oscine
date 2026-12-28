import { computed, shallowRef, type ComputedRef } from 'vue'
import type { ContextMenuItem } from '@nuxt/ui'

/** What identifies the arrangement of rows a menu was opened over. */
export interface MenuedList {
  readonly ordering: number
  readonly scrollKey: string
}

export interface HeldMenu<T> {
  readonly items: ComputedRef<ContextMenuItem[]>
  open(target: T): void
  close(): void
}

/**
 * A menu's items, held to the rows it was opened over.
 *
 * A row menu is built from an offset, and a list can be refreshed while the menu is
 * open: a smart playlist re-reads itself, a scan lands, another surface edits the
 * playlist. The offset then names a different row, and a menu that rebuilt itself
 * from it would offer to remove, edit or queue a track the operator never clicked.
 *
 * So the items follow what they are built from — the selection a right-click has
 * just made, the playlists there are to add to — only while the rows are still the
 * ones that were clicked. After that they stay as they were. `build` does the other
 * half: whatever it hands back has to act on ids it took then, not on the offset.
 */
export function createHeldMenu<T>(
  list: () => MenuedList,
  build: (target: T) => ContextMenuItem[]
): HeldMenu<T> {
  const opened = shallowRef<{ target: T; over: string } | null>(null)
  let held: ContextMenuItem[] = []

  const arrangement = (): string => `${list().scrollKey}#${list().ordering}`

  return {
    items: computed(() => {
      if (opened.value === null) return []
      if (arrangement() === opened.value.over) held = build(opened.value.target)
      return held
    }),
    open(target) {
      held = build(target)
      opened.value = { target, over: arrangement() }
    },
    close() {
      held = []
      opened.value = null
    }
  }
}
