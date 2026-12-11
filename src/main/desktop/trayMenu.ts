import { TRAY_DESTINATIONS, type TrayCommand, type TrayNowPlaying } from '../../shared/tray'

/**
 * The tray menu as plain data, so its shape is testable without Electron. The
 * controller hands the result to `Menu.buildFromTemplate`, which accepts this
 * subset of `MenuItemConstructorOptions` as it is.
 */
export type TrayMenuItem =
  | { readonly type: 'separator' }
  | {
      readonly label: string
      readonly enabled?: boolean
      readonly submenu?: readonly TrayMenuItem[]
      readonly click?: () => void
    }

export interface TrayMenuActions {
  /** Shows and focuses the window, or hides it when it is already in front. */
  toggleWindow(): void
  send(command: TrayCommand): void
  quit(): void
}

/** Native menus treat `&` as a mnemonic marker; a title with one must double it. */
function menuText(text: string): string {
  return text.replace(/&/g, '&&')
}

/** Longest a now-playing line may run before the menu truncates it. */
const MAX_LINE = 60

function clip(text: string): string {
  return text.length > MAX_LINE ? `${text.slice(0, MAX_LINE - 1)}…` : text
}

/** One line for the tooltip and the menu's caption: "Title — Artist", or the app name. */
export function nowPlayingLine(state: TrayNowPlaying): string | null {
  if (state.title === null) return null
  return state.artist ? `${state.title} — ${state.artist}` : state.title
}

export function trayTooltip(state: TrayNowPlaying): string {
  const line = nowPlayingLine(state)
  if (line === null) return 'Oscine'
  return `Oscine — ${state.playing ? '' : 'Paused: '}${line}`
}

export function buildTrayMenu(
  state: TrayNowPlaying,
  windowVisible: boolean,
  actions: TrayMenuActions
): TrayMenuItem[] {
  const line = nowPlayingLine(state)
  const loaded = state.title !== null
  return [
    { label: windowVisible ? 'Hide Oscine' : 'Show Oscine', click: actions.toggleWindow },
    { type: 'separator' },
    ...(line === null ? [] : [{ label: menuText(clip(line)), enabled: false }]),
    {
      label: state.playing ? 'Pause' : 'Play',
      enabled: loaded,
      click: () => actions.send({ kind: 'toggle' })
    },
    { label: 'Next', enabled: loaded, click: () => actions.send({ kind: 'next' }) },
    { label: 'Previous', enabled: loaded, click: () => actions.send({ kind: 'previous' }) },
    { type: 'separator' },
    {
      label: 'Go to',
      submenu: TRAY_DESTINATIONS.map((destination) => ({
        label: destination.label,
        click: () => actions.send({ kind: 'navigate', route: destination.route })
      }))
    },
    { type: 'separator' },
    { label: 'Quit Oscine', click: actions.quit }
  ]
}
