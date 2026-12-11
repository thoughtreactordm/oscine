import { Menu, Tray, nativeImage, type MenuItemConstructorOptions } from 'electron'
import { TRAY_IDLE, type TrayCommand, type TrayNowPlaying } from '../../shared/tray'
import { buildTrayMenu, trayTooltip } from './trayMenu'

export interface TrayControllerDeps {
  iconPath: string
  isWindowVisible(): boolean
  showWindow(): void
  hideWindow(): void
  send(command: TrayCommand): void
  quit(): void
}

export interface TrayController {
  /** Creates or removes the tray icon to match `desktop.closeToTray`. */
  setEnabled(enabled: boolean): void
  /** True while an icon is up, which is when closing the window hides it instead. */
  readonly active: boolean
  setNowPlaying(state: TrayNowPlaying): void
  /** Re-renders the Show/Hide label after the window appears or disappears. */
  refresh(): void
  destroy(): void
}

/**
 * The system tray — present only while `desktop.closeToTray` is on.
 *
 * The menu is rebuilt and re-set on every change rather than mutated in place:
 * on Linux the StatusNotifierItem backend only republishes a menu it is handed
 * again, so editing a live item's label is silently ignored there.
 */
export function createTrayController(deps: TrayControllerDeps): TrayController {
  let tray: Tray | null = null
  let nowPlaying: TrayNowPlaying = TRAY_IDLE

  const toggleWindow = (): void => {
    if (deps.isWindowVisible()) deps.hideWindow()
    else deps.showWindow()
  }

  function render(): void {
    if (!tray) return
    tray.setToolTip(trayTooltip(nowPlaying))
    const template = buildTrayMenu(nowPlaying, deps.isWindowVisible(), {
      toggleWindow,
      send: deps.send,
      quit: deps.quit
    })
    tray.setContextMenu(Menu.buildFromTemplate(template as MenuItemConstructorOptions[]))
  }

  return {
    setEnabled(enabled) {
      if (enabled && !tray) {
        tray = new Tray(nativeImage.createFromPath(deps.iconPath))
        // A left click on the icon shows the window on Windows and on the Linux
        // trays that report activation; the rest open the menu, which has Show.
        tray.on('click', () => deps.showWindow())
        render()
      } else if (!enabled && tray) {
        tray.destroy()
        tray = null
      }
    },
    get active() {
      return tray !== null
    },
    setNowPlaying(state) {
      const same =
        state.title === nowPlaying.title &&
        state.artist === nowPlaying.artist &&
        state.playing === nowPlaying.playing
      nowPlaying = state
      if (!same) render()
    },
    refresh: render,
    destroy() {
      tray?.destroy()
      tray = null
    }
  }
}
