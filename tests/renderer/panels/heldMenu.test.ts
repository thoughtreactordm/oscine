import { reactive, ref } from 'vue'
import { describe, expect, it } from 'vitest'
import { createHeldMenu } from '../../../src/renderer/panels/heldMenu'

describe('createHeldMenu', () => {
  function harness() {
    const list = reactive({ ordering: 1, scrollKey: 'playlist:7' })
    const rows = ref(['a', 'b', 'c'])
    const selected = ref(1)
    const menu = createHeldMenu<number>(
      () => list,
      (index) => [{ label: `Remove ${rows.value[index]} (${selected.value})` }]
    )
    const label = (): string | undefined => menu.items.value[0]?.label
    return { list, rows, selected, menu, label }
  }

  it('follows the selection while the rows are the ones it was opened over', () => {
    const h = harness()
    h.menu.open(1)
    expect(h.label()).toBe('Remove b (1)')
    h.selected.value = 4
    expect(h.label()).toBe('Remove b (4)')
  })

  it('stays on the row that was clicked when the list is refreshed under it', () => {
    const h = harness()
    h.menu.open(1)
    expect(h.label()).toBe('Remove b (1)')

    h.list.ordering += 1
    h.rows.value = ['b', 'c', 'd']
    expect(h.label()).toBe('Remove b (1)')

    // Opened again, it is about what is there now.
    h.menu.open(1)
    expect(h.label()).toBe('Remove c (1)')
  })

  it('does not follow into another list', () => {
    const h = harness()
    h.menu.open(0)
    expect(h.label()).toBe('Remove a (1)')
    h.list.scrollKey = 'playlist:8'
    h.rows.value = ['x']
    expect(h.label()).toBe('Remove a (1)')
    h.menu.close()
    expect(h.menu.items.value).toEqual([])
  })
})
