import { join } from 'node:path'
import { LOGIN_LAUNCH_ARG } from '../../shared/settings/desktop'

/**
 * Registering Oscine to open at login, per platform.
 *
 * Windows has an Electron API for it (`app.setLoginItemSettings`, the Run key).
 * Linux does not — that API is a no-op there — so this writes the XDG autostart
 * entry every desktop honours: `$XDG_CONFIG_HOME/autostart/oscine.desktop`.
 *
 * Applied on every launch, not just when the setting changes, so the entry
 * follows the executable: an AppImage the operator moved, or an install that
 * changed path, is re-pointed the next time Oscine opens. A development build
 * never registers anything — the binary it would register is Electron itself.
 */
export interface LoginItemHost {
  readonly platform: NodeJS.Platform
  readonly isPackaged: boolean
  readonly execPath: string
  /** `process.env.APPIMAGE`: the AppImage's own path, which `execPath` is not. */
  readonly appImage: string | undefined
  /** `$XDG_CONFIG_HOME`, falling back to `~/.config`. */
  readonly configHome: string
  setLoginItemSettings(settings: { openAtLogin: boolean; args: string[] }): void
  mkdir(path: string): Promise<void>
  writeFile(path: string, contents: string): Promise<void>
  /** Removes the file; a missing one is not an error. */
  removeFile(path: string): Promise<void>
}

export const AUTOSTART_FILE_NAME = 'oscine.desktop'

/**
 * Quotes one Exec argument per the Desktop Entry spec: wrapped in double
 * quotes when it holds a reserved character, with `"`, `` ` ``, `$` and `\`
 * backslash-escaped inside the quotes.
 */
export function quoteExecArg(arg: string): string {
  if (!/[\s"'\\`$<>~|&;*?#()]/.test(arg)) return arg
  // Not a path separator: the Desktop Entry spec's escape character for Exec.
  // eslint-disable-next-line oscine/no-windows-path-literals
  return `"${arg.replace(/["`$\\]/g, (ch) => `\\${ch}`)}"`
}

export function autostartEntry(executable: string): string {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Oscine',
    'Comment=Format-first local music player',
    `Exec=${quoteExecArg(executable)} ${LOGIN_LAUNCH_ARG}`,
    'Icon=oscine',
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    ''
  ].join('\n')
}

export async function applyOpenAtLogin(enabled: boolean, host: LoginItemHost): Promise<void> {
  if (!host.isPackaged) return

  if (host.platform === 'win32') {
    host.setLoginItemSettings({ openAtLogin: enabled, args: [LOGIN_LAUNCH_ARG] })
    return
  }

  if (host.platform !== 'linux') return
  const dir = join(host.configHome, 'autostart')
  const file = join(dir, AUTOSTART_FILE_NAME)
  if (!enabled) {
    await host.removeFile(file)
    return
  }
  await host.mkdir(dir)
  await host.writeFile(file, autostartEntry(host.appImage ?? host.execPath))
}

/** True when this process was started by the login item rather than by hand. */
export function isLoginLaunch(argv: readonly string[]): boolean {
  return argv.includes(LOGIN_LAUNCH_ARG)
}
