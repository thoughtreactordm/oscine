/**
 * The volume control's two fine-grained inputs, pure so they are tested without
 * a mounted slider: a wheel that nudges by one point, and a typed entry.
 *
 * Volume is a 0–1 position in the store and a 0–100 integer to the operator, so
 * both work in whole points and hand back a position on the 0.01 grid the
 * slider already steps on.
 */

/** One wheel notch's worth of movement, in pixels. */
export const WHEEL_NOTCH_PX = 50

export interface WheelStep {
  /** The new volume position, or `null` when the movement has not yet added up to a step. */
  readonly volume: number | null
  /** Movement carried into the next event (trackpads report a notch in slivers). */
  readonly carry: number
}

/**
 * One point per wheel notch, up to raise the volume.
 *
 * A mouse wheel reports a whole notch per event (±100–120 px in Chromium), which
 * is one step however large. A trackpad reports a gesture as a stream of small
 * deltas, so those accumulate until a notch's worth has gone by — otherwise a
 * light two-finger swipe would sweep the volume across its whole range.
 * `deltaMode` lines/pages are always a whole notch.
 */
export function wheelVolumeStep(
  volume: number,
  event: { readonly deltaY: number; readonly deltaX: number; readonly deltaMode: number },
  carry: number
): WheelStep {
  // A horizontal wheel or a shift-scroll still means "a bit more / less".
  const delta = event.deltaY !== 0 ? event.deltaY : event.deltaX
  if (delta === 0) return { volume: null, carry }

  let direction: number
  let nextCarry = 0
  if (event.deltaMode !== 0 || Math.abs(delta) >= WHEEL_NOTCH_PX) {
    direction = Math.sign(delta)
  } else {
    // Reversing mid-gesture should not have to unwind what built up the other way.
    const total = Math.sign(carry) === Math.sign(delta) ? carry + delta : delta
    if (Math.abs(total) < WHEEL_NOTCH_PX) return { volume: null, carry: total }
    direction = Math.sign(total)
    nextCarry = total - direction * WHEEL_NOTCH_PX
  }

  // Wheel down (positive delta) lowers the volume.
  const points = clampPoints(toPoints(volume) - direction)
  return { volume: points / 100, carry: nextCarry }
}

/**
 * A typed volume as a position, or `null` when the text is not a number.
 * Out-of-range values clamp rather than refuse: "150" means "as loud as it goes".
 */
export function parseVolumeEntry(text: string): number | null {
  const trimmed = text.trim()
  if (trimmed === '') return null
  const value = Number(trimmed)
  if (!Number.isFinite(value)) return null
  return clampPoints(Math.round(value)) / 100
}

/** The 0–100 readout for a position. */
export function toPoints(volume: number): number {
  return Math.round(volume * 100)
}

function clampPoints(points: number): number {
  return Math.min(100, Math.max(0, points))
}
