/**
 * The system tray's contract with the renderer.
 *
 * The tray belongs to main, but playback and routing live in the renderer, so
 * the tray menu says what it wants (`TrayCommand`, main→renderer) and the
 * renderer says what is playing (`TrayNowPlaying`, renderer→main) for the
 * tooltip and the Play/Pause label. Neither side reaches into the other.
 */

/** The views the tray menu can jump to — route names from `shell/routes.ts`. */
export const TRAY_DESTINATIONS = [
  { route: 'collections', label: 'Collections' },
  { route: 'curate', label: 'Curate' },
  { route: 'now-playing', label: 'Now Playing' },
  { route: 'podcasts', label: 'Podcasts' },
  { route: 'tools', label: 'Tools' },
  { route: 'settings', label: 'Settings' }
] as const

export type TrayDestination = (typeof TRAY_DESTINATIONS)[number]['route']

export type TrayCommand =
  | { readonly kind: 'toggle' }
  | { readonly kind: 'next' }
  | { readonly kind: 'previous' }
  | { readonly kind: 'navigate'; readonly route: TrayDestination }

export interface TrayNowPlaying {
  /** `null` when nothing is loaded. */
  readonly title: string | null
  readonly artist: string | null
  readonly playing: boolean
}

export const TRAY_IDLE: TrayNowPlaying = { title: null, artist: null, playing: false }
