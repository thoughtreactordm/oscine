import { onMounted, onUnmounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import { tray } from '@renderer/ipc'
import { usePlaybackStore } from '@renderer/stores/playback'
import type { TrayCommand, TrayNowPlaying } from '@shared/tray'

/**
 * The renderer half of the system tray: report what is playing so the tray's
 * tooltip and Play/Pause label are right, and carry out what its menu asks.
 *
 * Mounted by the frame. Reports go out on transitions only — the watch source
 * is the title, artist and play state, not the position — and always, whether
 * or not the tray is on, so a tray switched on mid-track is right at once.
 */
export function useTrayBridge(): void {
  const playback = usePlaybackStore()
  const router = useRouter()

  watch(
    (): TrayNowPlaying => ({
      title: playback.nowPlaying?.title ?? null,
      artist: playback.nowPlaying?.artist ?? null,
      playing: playback.isPlaying
    }),
    // The getter only re-runs when one of those three changes; main drops an
    // unchanged report anyway, so a re-run that lands on equal values is free.
    (state) => tray.setNowPlaying(state),
    { immediate: true }
  )

  function run(command: TrayCommand): void {
    switch (command.kind) {
      case 'toggle':
        void playback.toggle()
        return
      case 'next':
        void playback.next()
        return
      case 'previous':
        void playback.previous()
        return
      case 'navigate':
        void router.push({ name: command.route })
        return
    }
  }

  let stop: (() => void) | null = null
  onMounted(() => {
    stop = tray.onCommand(run)
  })
  onUnmounted(() => {
    stop?.()
    stop = null
  })
}
