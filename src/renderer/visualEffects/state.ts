/**
 * Session-wide visual-effects resolution — Wave 1.
 *
 * A module singleton rather than a Pinia store: the cover bleed, the waveform
 * ribbon, the stage wash and the WebGL gate all need the same answer, and none
 * of them should wait on a store install. `useVisualEffects` in App.vue is what
 * keeps the refs honest after the GPU capability IPC returns.
 */

import { computed, shallowRef, type ComputedRef, type Ref } from 'vue'
import {
  resolveVisualEffectsMode,
  type VisualEffectsMode,
  type VisualEffectsPreference
} from '@shared/visualEffects'

/** Optimistic until main answers: assume hardware so Full does not flash Reduced. */
const hardwareAccelerated = shallowRef(true)
const prefersReducedMotion = shallowRef(false)
const preference = shallowRef<VisualEffectsPreference>('auto')

const mode: ComputedRef<VisualEffectsMode> = computed(() =>
  resolveVisualEffectsMode({
    preference: preference.value,
    hardwareAccelerated: hardwareAccelerated.value,
    prefersReducedMotion: prefersReducedMotion.value
  })
)

export interface VisualEffectsState {
  readonly mode: ComputedRef<VisualEffectsMode>
  readonly hardwareAccelerated: Ref<boolean>
  readonly prefersReducedMotion: Ref<boolean>
  readonly preference: Ref<VisualEffectsPreference>
  setHardwareAccelerated(value: boolean): void
  setPrefersReducedMotion(value: boolean): void
  setPreference(value: VisualEffectsPreference): void
}

export const visualEffectsState: VisualEffectsState = {
  mode,
  hardwareAccelerated,
  prefersReducedMotion,
  preference,
  setHardwareAccelerated(value) {
    hardwareAccelerated.value = value
  },
  setPrefersReducedMotion(value) {
    prefersReducedMotion.value = value
  },
  setPreference(value) {
    preference.value = value
  }
}

/** Convenience for non-Vue callers (the WebGL session gate). */
export function visualEffectsMode(): VisualEffectsMode {
  return mode.value
}

export function isGpuHardwareAccelerated(): boolean {
  return hardwareAccelerated.value
}
