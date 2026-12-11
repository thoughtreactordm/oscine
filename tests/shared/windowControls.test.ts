import { describe, expect, it } from 'vitest'
import { detectTilingWindowManager, windowControlsVisible } from '../../src/shared/windowControls'

describe('detectTilingWindowManager', () => {
  it('names a tiling compositor from its desktop token', () => {
    expect(detectTilingWindowManager({ XDG_CURRENT_DESKTOP: 'Hyprland' }, 'linux')).toBe('Hyprland')
    expect(detectTilingWindowManager({ XDG_CURRENT_DESKTOP: 'sway:wlroots' }, 'linux')).toBe('Sway')
    expect(detectTilingWindowManager({ XDG_SESSION_DESKTOP: 'niri' }, 'linux')).toBe('niri')
    expect(detectTilingWindowManager({ DESKTOP_SESSION: '/usr/share/xsessions/i3' }, 'linux')).toBe(
      'i3'
    )
  })

  it('trusts a compositor socket over a generic desktop name', () => {
    expect(
      detectTilingWindowManager(
        { XDG_CURRENT_DESKTOP: 'uwsm', HYPRLAND_INSTANCE_SIGNATURE: 'abc_123' },
        'linux'
      )
    ).toBe('Hyprland')
    expect(detectTilingWindowManager({ SWAYSOCK: '/run/user/1000/sway.sock' }, 'linux')).toBe(
      'Sway'
    )
  })

  it('leaves floating desktops alone', () => {
    expect(detectTilingWindowManager({ XDG_CURRENT_DESKTOP: 'GNOME' }, 'linux')).toBeNull()
    expect(detectTilingWindowManager({ XDG_CURRENT_DESKTOP: 'KDE' }, 'linux')).toBeNull()
    expect(detectTilingWindowManager({ XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' }, 'linux')).toBeNull()
    expect(detectTilingWindowManager({}, 'linux')).toBeNull()
  })

  it('never fires off Linux', () => {
    expect(detectTilingWindowManager({ XDG_CURRENT_DESKTOP: 'Hyprland' }, 'win32')).toBeNull()
  })
})

describe('windowControlsVisible', () => {
  it('hides on Auto only under a tiling compositor', () => {
    expect(windowControlsVisible('auto', 'Hyprland', 'linux')).toBe(false)
    expect(windowControlsVisible('auto', null, 'linux')).toBe(true)
  })

  it('lets the operator override either way', () => {
    expect(windowControlsVisible('show', 'Hyprland', 'linux')).toBe(true)
    expect(windowControlsVisible('hide', null, 'linux')).toBe(false)
  })

  it('always shows off Linux, where they are the only way to close the window', () => {
    expect(windowControlsVisible('hide', null, 'win32')).toBe(true)
  })
})
