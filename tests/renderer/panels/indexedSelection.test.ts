import { describe, expect, it } from 'vitest'
import {
  clickActivates,
  createIndexedSelection
} from '../../../src/renderer/panels/indexedSelection'

/**
 * Gestures that overlap, over a list whose far rows have to be asked for.
 *
 * Row `n` has id `n + 1`. The first `loaded` rows answer at once and the rest only
 * when the test releases the request, which is how a click overtakes a range.
 */
function harness(loaded = 100) {
  const requests: (() => void)[] = []
  let ordering = 0
  const selection = createIndexedSelection({
    idAt: (index) => (index < loaded ? index + 1 : undefined),
    fetchIdRange: (first, last) =>
      new Promise((resolve) => {
        const ids = Array.from({ length: last - first + 1 }, (_, i) => first + i + 1)
        requests.push(() => resolve(ids))
      }),
    orderIds: async (ids) => [...ids].sort((a, b) => a - b),
    ordering: () => ordering,
    total: () => 10_000
  })
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
  return {
    selection,
    selected: () => [...selection.ids.value].sort((a, b) => a - b),
    reorder: () => (ordering += 1),
    async release(index: number): Promise<void> {
      requests[index]?.()
      await settle()
    },
    settle
  }
}

describe('clickActivates', () => {
  it('activates once in a run of clicks, however long it is', () => {
    expect([1, 2, 3, 4].map((detail) => clickActivates('replace', detail))).toEqual([
      false,
      true,
      false,
      false
    ])
    expect(clickActivates('toggle', 2)).toBe(false)
  })
})

describe('createIndexedSelection under overlapping gestures', () => {
  it('lets a click made while a range is resolving have the last word', async () => {
    const h = harness()
    await h.selection.apply(0, 'replace')
    void h.selection.apply(500, 'range')
    await h.selection.apply(3, 'replace')
    expect(h.selected()).toEqual([4])

    await h.release(0)
    expect(h.selected()).toEqual([4])
  })

  it('keeps the later of two ranges whichever is answered last', async () => {
    const h = harness()
    await h.selection.apply(0, 'replace')
    void h.selection.apply(500, 'range')
    void h.selection.apply(200, 'range')
    await h.release(1)
    await h.release(0)
    expect(h.selected()).toHaveLength(201)
  })

  it('adds a Ctrl+click to the range it was made after', async () => {
    const h = harness()
    await h.selection.apply(0, 'replace')
    void h.selection.apply(500, 'range')
    void h.selection.apply(700, 'toggle')
    await h.release(1)
    await h.release(0)
    expect(h.selected()).toHaveLength(502)
    expect(h.selected().at(-1)).toBe(701)
  })

  it('keeps both of two Ctrl+clicks answered out of order', async () => {
    const h = harness()
    void h.selection.apply(500, 'toggle')
    void h.selection.apply(700, 'toggle')
    await h.release(1)
    await h.release(0)
    expect(h.selected()).toEqual([501, 701])
    expect(h.selection.anchorId.value).toBe(701)
  })

  it('does not fill a selection cleared while a range was resolving', async () => {
    const h = harness()
    await h.selection.apply(0, 'replace')
    void h.selection.apply(500, 'range')
    h.selection.clear()
    await h.release(0)
    expect(h.selected()).toEqual([])
  })

  it('carries on after a gesture whose rows could not be read', async () => {
    const h = harness()
    void h.selection.apply(500, 'toggle')
    h.reorder()
    void h.selection.apply(3, 'toggle')
    await h.release(0)
    expect(h.selected()).toEqual([4])
  })
})
