/**
 * Whether Oscine draws its own minimize / maximize / close buttons.
 *
 * The window is frameless (`frame: false`), so on Windows and on a floating
 * Linux desktop (GNOME, KDE, Xfce, Cinnamon…) those three buttons are the only
 * way to manage it with the mouse. On a tiling compositor or window manager —
 * Hyprland, Sway, i3, niri and friends — windows are never minimized or
 * maximized and are closed by a keybinding; nothing else on that desktop has
 * the buttons, and ours are dead weight that reads as foreign.
 *
 * Detection is from the session environment main inherits, which is the only
 * signal that exists without asking each compositor over its own IPC. It is a
 * heuristic, so the operator always has the last word through
 * `interface.windowControls` (Auto / Show / Hide).
 */

export type WindowControlsMode = 'auto' | 'show' | 'hide'

/**
 * Tiling compositors and window managers that draw no window buttons of their
 * own, by the lower-cased token they put in `XDG_CURRENT_DESKTOP` /
 * `XDG_SESSION_DESKTOP` / `DESKTOP_SESSION`.
 */
const TILING_DESKTOPS: ReadonlyMap<string, string> = new Map([
  ['hyprland', 'Hyprland'],
  ['sway', 'Sway'],
  ['swayfx', 'SwayFX'],
  ['i3', 'i3'],
  ['niri', 'niri'],
  ['river', 'river'],
  ['bspwm', 'bspwm'],
  ['dwm', 'dwm'],
  ['dwl', 'dwl'],
  ['awesome', 'awesome'],
  ['qtile', 'Qtile'],
  ['xmonad', 'xmonad'],
  ['herbstluftwm', 'herbstluftwm'],
  ['leftwm', 'LeftWM'],
  ['spectrwm', 'spectrwm']
])

/**
 * Sockets these compositors export to every client. More reliable than the
 * desktop name when a session is launched by hand or through a wrapper (uwsm,
 * a display manager entry) that sets the name to something generic.
 */
const TILING_SOCKETS: readonly (readonly [string, string])[] = [
  ['HYPRLAND_INSTANCE_SIGNATURE', 'Hyprland'],
  ['SWAYSOCK', 'Sway'],
  ['I3SOCK', 'i3'],
  ['NIRI_SOCKET', 'niri']
]

/**
 * The tiling compositor this session runs under, by display name, or `null`
 * for a floating desktop, an unknown one, or any platform but Linux.
 */
export function detectTilingWindowManager(
  env: Readonly<Record<string, string | undefined>>,
  platform: string
): string | null {
  if (platform !== 'linux') return null

  for (const [variable, name] of TILING_SOCKETS) {
    if (env[variable]) return name
  }

  for (const variable of ['XDG_CURRENT_DESKTOP', 'XDG_SESSION_DESKTOP', 'DESKTOP_SESSION']) {
    const raw = env[variable]
    if (!raw) continue
    // `XDG_CURRENT_DESKTOP` is a colon list (`sway:wlroots`), and a session
    // file path can stand in for the name (`/usr/share/xsessions/i3`).
    for (const token of raw.toLowerCase().split(/[:;]/)) {
      const name = TILING_DESKTOPS.get(token.trim().split('/').pop() ?? '')
      if (name) return name
    }
  }
  return null
}

/**
 * Whether the title bar draws the three buttons. Off Linux they always show:
 * the setting is a Linux row, and a frameless Windows window without them
 * could not be closed with the mouse at all. A `null` platform is the unit
 * tests, read as Linux so the modes are exercised.
 */
export function windowControlsVisible(
  mode: WindowControlsMode,
  tilingWindowManager: string | null,
  platform: string | null
): boolean {
  if (platform !== null && platform !== 'linux') return true
  if (mode === 'show') return true
  if (mode === 'hide') return false
  return tilingWindowManager === null
}
