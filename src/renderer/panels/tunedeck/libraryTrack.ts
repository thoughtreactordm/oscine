/**
 * The playing track's id where the library knows it, or `null`.
 *
 * A podcast episode plays under a negative id and has no row in the library, so the
 * queries behind the deck refuse it. A pane that asked anyway waited for an answer
 * that never came. FormatPane and Track Info draw the same line.
 */
export function libraryTrackId(playing: { readonly id: number } | null | undefined): number | null {
  return playing && playing.id > 0 ? playing.id : null
}
