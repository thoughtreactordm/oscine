import { onUnmounted } from 'vue'
import { useSettings } from '@renderer/settings'

/**
 * Says so when a setting could not be saved or reset.
 *
 * The surface has already gone back to the last stored value by then, which on its
 * own reads as the control not having registered the change — and where the value
 * was a list of saved equalizer presets, as the new one having vanished. One toast
 * per setting: a slider that is refused is refused on every step of the drag.
 *
 * Mounted by the frame, which mounts once per window.
 */
export function useRefusedSettingNotice(): void {
  const toast = useToast()
  const off = useSettings().onRefused(({ action, descriptors, reason }) => {
    const [first] = descriptors
    if (!first) return
    const what = descriptors.length === 1 ? `“${first.label}”` : 'those settings'
    toast.add({
      id: `setting-refused:${first.key}`,
      title: `Could not ${action} ${what}`,
      description: `The last saved value is still in effect. ${reason}`,
      icon: 'i-tabler-alert-triangle',
      color: 'error'
    })
  })
  onUnmounted(off)
}
