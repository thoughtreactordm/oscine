import { describe, expect, it } from 'vitest'
import { nextTick, ref } from 'vue'
import { createTagDraft } from '../../../src/renderer/panels/tunedeck/tagDraft'

/**
 * A half-typed tag and the transport moving under it. The label must land on what
 * was playing when typing began, or nowhere.
 */

interface Subject {
  id: number
  scope: 'track' | 'album'
}

function setup() {
  const playing = ref<Subject | null>({ id: 1, scope: 'track' })
  const applied: [number, string, string][] = []
  const gate = { open: Promise.resolve(), ok: true }
  const draft = createTagDraft<Subject>({
    subject: () => (playing.value === null ? null : { ...playing.value }),
    key: (subject) => subject.id,
    apply: async (subject, label) => {
      await gate.open
      if (gate.ok) applied.push([subject.id, subject.scope, label])
      return gate.ok
    }
  })
  return { playing, applied, gate, draft }
}

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

describe('createTagDraft', () => {
  it('lands a tag on what was playing when typing began, scope and all', async () => {
    const { playing, applied, draft } = setup()
    playing.value = { id: 1, scope: 'album' }
    draft.text.value = 'shoe'
    playing.value = { id: 2, scope: 'track' }
    expect(draft.held.value).toEqual({ id: 1, scope: 'album' })
    draft.text.value = 'shoegaze'
    // The next one may be nothing at all, or a fourth track.
    playing.value = null
    playing.value = { id: 3, scope: 'track' }

    // The input menu clears its text around the event that reports the pick.
    draft.text.value = ''
    await draft.commit('shoegaze')
    await settle()

    expect(applied).toEqual([[1, 'album', 'shoegaze']])
    expect(draft.held.value).toBeNull()
    expect(draft.target.value?.id).toBe(3)
  })

  it('follows the transport when nothing is typed, and once the text is cleared', async () => {
    const { playing, draft } = setup()
    playing.value = { id: 2, scope: 'track' }
    expect(draft.target.value?.id).toBe(2)
    draft.text.value = 'x'
    playing.value = { id: 3, scope: 'track' }
    expect(draft.target.value?.id).toBe(2)
    draft.text.value = ''
    await nextTick()
    await nextTick()
    expect(draft.target.value?.id).toBe(3)
  })

  it('writes every tag entered while an earlier one is being written', async () => {
    const { applied, gate, draft } = setup()
    let release!: () => void
    gate.open = new Promise((resolve) => (release = resolve))
    const both = [draft.commit('one'), draft.commit('two')]
    expect(draft.busy.value).toBe(true)
    release()
    await Promise.all(both)
    await settle()
    expect(applied.map(([, , label]) => label)).toEqual(['one', 'two'])
    expect(draft.busy.value).toBe(false)
  })

  it('gives a failed tag back, still about the same subject', async () => {
    const { playing, applied, gate, draft } = setup()
    gate.ok = false
    const writing = draft.commit('dub')
    playing.value = { id: 2, scope: 'track' }
    await writing
    expect(draft.failed.value).toBe('dub')
    expect(draft.text.value).toBe('dub')
    expect(draft.held.value?.id).toBe(1)

    gate.ok = true
    await draft.commit('dub')
    expect(applied).toEqual([[1, 'track', 'dub']])
    expect(draft.failed.value).toBeNull()
  })
})
