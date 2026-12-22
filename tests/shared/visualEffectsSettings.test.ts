import { describe, expect, it } from 'vitest'
import {
  getSetting,
  resolveSettings,
  settingsInCategory,
  VISUAL_EFFECTS_KEY
} from '@shared/settings'

/**
 * Wave 1: the visual-effects preference is a durable, machine-local Now Playing
 * select. Auto is the default so a software-rendered install degrades without
 * the operator hunting for a toggle.
 */
describe('interface.visualEffects', () => {
  it('registers as a durable, non-portable Now Playing select defaulting to Auto', () => {
    const descriptor = getSetting(VISUAL_EFFECTS_KEY)
    expect(descriptor).not.toBeNull()
    expect(descriptor?.scope).toBe('durable')
    expect(descriptor?.portable).toBe(false)
    expect(descriptor?.category).toBe('nowPlaying')
    expect(descriptor?.default).toBe('auto')
    expect(descriptor?.control?.kind).toBe('select')
    expect(settingsInCategory('nowPlaying')[0]?.key).toBe(VISUAL_EFFECTS_KEY)
  })

  it('accepts the three modes and rejects anything else', () => {
    const validate = getSetting(VISUAL_EFFECTS_KEY)!.validate
    for (const value of ['auto', 'full', 'reduced']) {
      expect(validate(value)).toEqual({ ok: true, value })
    }
    expect(validate('medium').ok).toBe(false)
    expect(validate(true).ok).toBe(false)
  })

  it('resolves a missing row to Auto and a bad stored value back to Auto', () => {
    expect(resolveSettings({}).values[VISUAL_EFFECTS_KEY]).toBe('auto')
    const bad = resolveSettings({ [VISUAL_EFFECTS_KEY]: { value: 'ultra', version: 1 } })
    expect(bad.values[VISUAL_EFFECTS_KEY]).toBe('auto')
  })
})
