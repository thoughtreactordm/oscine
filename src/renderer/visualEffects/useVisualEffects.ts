/**
 * Keep {@link visualEffectsState} in step with settings, the GPU capability IPC
 * and `prefers-reduced-motion`. Mounted once from `App.vue`.
 */

import { onBeforeUnmount, watch } from 'vue'
import { appInfo } from '@renderer/ipc'
import { useSettings } from '@renderer/settings'
import { VISUAL_EFFECTS_KEY, type VisualEffectsPreference } from '@shared/settings'
import { setWebGlHardwareGate } from '@renderer/visualizer/glSession'
import { visualEffectsState } from './state'

let installed = false

export function useVisualEffects(): void {
  if (installed) return
  installed = true

  const settings = useSettings()

  watch(
    () => settings.get<VisualEffectsPreference>(VISUAL_EFFECTS_KEY),
    (value) => {
      visualEffectsState.setPreference(value)
    },
    { immediate: true }
  )

  watch(
    () => visualEffectsState.hardwareAccelerated.value,
    (accelerated) => {
      setWebGlHardwareGate(accelerated)
    },
    { immediate: true }
  )

  let motionQuery: MediaQueryList | null = null
  const onMotionChange = (event: MediaQueryListEvent): void => {
    visualEffectsState.setPrefersReducedMotion(event.matches)
  }

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    visualEffectsState.setPrefersReducedMotion(motionQuery.matches)
    motionQuery.addEventListener('change', onMotionChange)
  }

  void appInfo
    .getGpuCapability()
    .then((capability) => {
      visualEffectsState.setHardwareAccelerated(capability.hardwareAccelerated)
    })
    .catch(() => {
      // A failed probe is the same shape as software: Auto must degrade, not
      // assume a GPU that could not be asked about.
      visualEffectsState.setHardwareAccelerated(false)
    })

  onBeforeUnmount(() => {
    motionQuery?.removeEventListener('change', onMotionChange)
    motionQuery = null
    installed = false
  })
}
