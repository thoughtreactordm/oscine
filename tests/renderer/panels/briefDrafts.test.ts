import { describe, expect, it } from 'vitest'
import { createBriefDrafts } from '../../../src/renderer/panels/briefDrafts'

describe('createBriefDrafts', () => {
  it('keeps what was typed for the playlist it was typed for', () => {
    const drafts = createBriefDrafts()
    drafts.edit(1, 'No vocals', 'Late night')

    // The popover closes and opens again, and another playlist is looked at.
    expect(drafts.text(1, 'Late night')).toBe('No vocals')
    expect(drafts.changed(1, 'Late night')).toBe(true)
    expect(drafts.text(2, null)).toBe('')
    expect(drafts.changed(2, null)).toBe(false)
  })

  it('follows the stored brief while nothing has been typed over it', () => {
    const drafts = createBriefDrafts()
    expect(drafts.text(1, 'Late night')).toBe('Late night')
    drafts.edit(1, 'Late', 'Late night')
    drafts.edit(1, 'Late night', 'Late night')
    // Typed back, so an agent's later change shows.
    expect(drafts.text(1, 'Early morning')).toBe('Early morning')
  })

  it('shows trailing space being typed without calling it a change', () => {
    const drafts = createBriefDrafts()
    drafts.edit(1, 'Late night ', 'Late night')
    expect(drafts.text(1, 'Late night')).toBe('Late night ')
    expect(drafts.changed(1, 'Late night')).toBe(false)
  })

  it('has nothing to say about a playlist that is given a deleted one’s id', () => {
    const drafts = createBriefDrafts()
    drafts.edit(9, 'Late night', null)
    drafts.forget(9)
    expect(drafts.text(9, null)).toBe('')

    // And one that was saved can be saved again after something else put it back.
    drafts.edit(9, 'Late night', null)
    drafts.saved(9, 'Late night')
    expect(drafts.text(9, null)).toBe('')
    drafts.edit(9, 'Late night', null)
    expect(drafts.changed(9, null)).toBe(true)
  })

  it('keeps what was typed while the save was on its way', () => {
    const drafts = createBriefDrafts()
    drafts.edit(1, 'No vocals', null)
    drafts.edit(1, 'No vocals, slow', null)
    drafts.saved(1, 'No vocals')
    expect(drafts.text(1, 'No vocals')).toBe('No vocals, slow')
    expect(drafts.changed(1, 'No vocals')).toBe(true)
  })
})
