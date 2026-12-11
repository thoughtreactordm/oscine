/**
 * Desktop-integration keys: the system tray, launching at login, and the
 * launch-time update notice.
 *
 * The tray and login keys are durable because main is the side that acts on
 * them, before and without the renderer — the tray exists when the window is
 * hidden, and the login item is registered with the OS. All three are
 * `portable: false`: whether this machine starts Oscine at login, or keeps it
 * in its tray, describes the machine rather than the operator, and importing a
 * profile must not register a login item on a machine that never asked for one.
 *
 * `update.notifyOnLaunch` is portable: whether to be told about new releases
 * is the operator's preference wherever they run.
 */
import { booleanValue, defineSetting, type SettingDescriptor } from './kernel'

export const DESKTOP_CLOSE_TO_TRAY = 'desktop.closeToTray'
export const DESKTOP_OPEN_AT_LOGIN = 'desktop.openAtLogin'
export const DESKTOP_START_MINIMIZED = 'desktop.startMinimized'
export const UPDATE_NOTIFY_ON_LAUNCH = 'update.notifyOnLaunch'

/** The argument a login launch carries, so main can tell it from a launch by hand. */
export const LOGIN_LAUNCH_ARG = '--login-launch'

export const DESKTOP_SETTINGS: readonly SettingDescriptor[] = [
  defineSetting<boolean>({
    key: DESKTOP_CLOSE_TO_TRAY,
    scope: 'durable',
    portable: false,
    default: false,
    validate: booleanValue(),
    control: { kind: 'toggle' },
    category: 'interface',
    label: 'Close to the system tray',
    help: 'Closing the window hides Oscine to the system tray and playback keeps going. The tray menu has playback controls and shortcuts to each view; quit from the tray or with Ctrl/Cmd+Q. On Linux the desktop needs a system tray (StatusNotifierItem); launching Oscine again always brings the window back.',
    keywords: ['tray', 'system tray', 'notification area', 'close', 'minimize', 'background'],
    order: 140
  }),

  defineSetting<boolean>({
    key: DESKTOP_OPEN_AT_LOGIN,
    scope: 'durable',
    portable: false,
    default: false,
    validate: booleanValue(),
    control: { kind: 'toggle' },
    category: 'interface',
    label: 'Open Oscine when you log in',
    help: 'Start Oscine automatically when you sign in to your computer. Has no effect in a development build.',
    keywords: ['startup', 'login', 'autostart', 'boot', 'launch', 'start'],
    order: 141
  }),

  defineSetting<boolean>({
    key: DESKTOP_START_MINIMIZED,
    scope: 'durable',
    portable: false,
    default: false,
    validate: booleanValue(),
    control: { kind: 'toggle' },
    category: 'interface',
    label: 'Start minimized when opened at login',
    help: 'When Oscine opens at login, start without showing the window: hidden in the tray if Close to the system tray is on, otherwise minimized. Opening Oscine yourself always shows the window.',
    keywords: ['startup', 'login', 'minimized', 'hidden', 'tray', 'background'],
    gatedBy: { key: DESKTOP_OPEN_AT_LOGIN, note: 'Turn on “Open Oscine when you log in” first.' },
    order: 142
  }),

  defineSetting<boolean>({
    key: UPDATE_NOTIFY_ON_LAUNCH,
    scope: 'durable',
    default: false,
    validate: booleanValue(),
    control: { kind: 'toggle' },
    category: 'about',
    label: 'Tell me about new versions when Oscine opens',
    help: 'Check for a new release each time Oscine starts and show a notification if one is available. Nothing is downloaded until you choose to.',
    keywords: ['update', 'updates', 'new version', 'release', 'notify', 'check', 'startup'],
    order: 10
  })
]
