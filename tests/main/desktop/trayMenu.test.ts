import { describe, expect, it, vi } from 'vitest'
import {
  buildTrayMenu,
  nowPlayingLine,
  trayTooltip,
  type TrayMenuItem
} from '../../../src/main/desktop/trayMenu'
import { TRAY_DESTINATIONS, TRAY_IDLE } from '@shared/tray'

type Labelled = Exclude<TrayMenuItem, { type: 'separator' }>

function labelled(items: readonly TrayMenuItem[]): Labelled[] {
  return items.filter((item): item is Labelled => !('type' in item))
}

function find(items: readonly TrayMenuItem[], label: string): Labelled {
  const found = labelled(items).find((item) => item.label === label)
  if (!found) throw new Error(`no item ${label}`)
  return found
}

function actions() {
  return { toggleWindow: vi.fn(), send: vi.fn(), quit: vi.fn() }
}

const playing = { title: 'Song', artist: 'Band', playing: true }

describe('tray menu', () => {
  it('disables the transport when nothing is loaded, and has no caption', () => {
    const menu = buildTrayMenu(TRAY_IDLE, true, actions())
    expect(find(menu, 'Play').enabled).toBe(false)
    expect(find(menu, 'Next').enabled).toBe(false)
    expect(find(menu, 'Previous').enabled).toBe(false)
    expect(labelled(menu).some((item) => item.label.includes('—'))).toBe(false)
  })

  it('labels Play/Pause from the play state and sends the transport commands', () => {
    const a = actions()
    const menu = buildTrayMenu(playing, true, a)
    find(menu, 'Pause').click?.()
    find(menu, 'Next').click?.()
    find(menu, 'Previous').click?.()
    expect(a.send.mock.calls.map(([command]) => command)).toEqual([
      { kind: 'toggle' },
      { kind: 'next' },
      { kind: 'previous' }
    ])
    expect(find(buildTrayMenu({ ...playing, playing: false }, true, a), 'Play').enabled).toBe(true)
  })

  it('shows a disabled now-playing caption with ampersands escaped', () => {
    const menu = buildTrayMenu(
      { title: 'Rock & Roll', artist: 'A&B', playing: true },
      true,
      actions()
    )
    const caption = find(menu, 'Rock && Roll — A&&B')
    expect(caption.enabled).toBe(false)
  })

  it('switches Show/Hide with the window and wires Quit', () => {
    const a = actions()
    find(buildTrayMenu(TRAY_IDLE, false, a), 'Show Oscine').click?.()
    find(buildTrayMenu(TRAY_IDLE, true, a), 'Hide Oscine').click?.()
    find(buildTrayMenu(TRAY_IDLE, true, a), 'Quit Oscine').click?.()
    expect(a.toggleWindow).toHaveBeenCalledTimes(2)
    expect(a.quit).toHaveBeenCalledTimes(1)
  })

  it('offers every destination under Go to', () => {
    const a = actions()
    const submenu = find(buildTrayMenu(TRAY_IDLE, true, a), 'Go to').submenu ?? []
    expect(labelled(submenu).map((item) => item.label)).toEqual(
      TRAY_DESTINATIONS.map((destination) => destination.label)
    )
    labelled(submenu)[0]?.click?.()
    expect(a.send).toHaveBeenCalledWith({ kind: 'navigate', route: TRAY_DESTINATIONS[0].route })
  })
})

describe('tray tooltip', () => {
  it('names the app when idle and the track otherwise', () => {
    expect(trayTooltip(TRAY_IDLE)).toBe('Oscine')
    expect(trayTooltip(playing)).toBe('Oscine — Song — Band')
    expect(trayTooltip({ ...playing, playing: false })).toBe('Oscine — Paused: Song — Band')
    expect(nowPlayingLine({ title: 'Solo', artist: null, playing: true })).toBe('Solo')
  })
})
