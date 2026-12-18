<script setup lang="ts">
import { useNoctaliaSync } from '@renderer/theme/useNoctaliaSync'
import { useReactiveAccent } from '@renderer/theme/useReactiveAccent'
import { useThemeStore } from '@renderer/stores/theme'
import { useVisualEffects } from '@renderer/visualEffects/useVisualEffects'

/*
 * Mounted here and used nowhere in the template on purpose: the store's job is
 * the standing `watchEffect` that keeps the theme layer in step with
 * `interface.theme`. It needs an owner that outlives every route, and the root
 * component is the only thing that does.
 *
 * The theme itself is already applied by this point — `installTheme()` runs
 * before `createApp` so the first paint is themed. This is what makes changing
 * the setting repaint the app without a reload.
 */
useThemeStore()

/*
 * The same argument, for the same reason: reactive colour is a standing watch on
 * what is playing, and the root is the only owner that outlives every route. It
 * is a separate call rather than part of the store because the seed it produces
 * is ephemeral — see `ThemeInputs.reactiveSeed`.
 */
useReactiveAccent()

/*
 * Once more: the desktop palette is a standing subscription to main, and it
 * stays out of the store because it is observed state, like the seed.
 */
useNoctaliaSync()

/*
 * Wave 1: resolve Auto/Full/Reduced against the GPU capability IPC and
 * prefers-reduced-motion. The cover bleed, waveform ribbon and stage wash all
 * read the same answer from `visualEffectsState`.
 */
useVisualEffects()
</script>

<template>
  <UApp>
    <RouterView />
  </UApp>
</template>
