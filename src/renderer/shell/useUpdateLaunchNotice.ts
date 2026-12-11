import { onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { appInfo, update } from '@renderer/ipc'
import { useSettings } from '@renderer/settings'
import { settingsRouteFor } from '@renderer/shell/routes'
import { UPDATE_NOTIFY_ON_LAUNCH } from '@shared/settings'
import { launchUpdateNotice, type UpdateStatus } from '@shared/update'

/**
 * How long after the window opens to check. Long enough that the request does
 * not compete with the library's first queries, short enough that the toast
 * still reads as "at launch".
 */
const CHECK_DELAY_MS = 5_000

/**
 * `update.notifyOnLaunch`: once per launch, check for a release and, if there
 * is one, say so in a toast. Opt-in, and silent on every other outcome — an
 * up-to-date install, a development build, or a failed check is not news the
 * operator asked for at startup. Nothing downloads from here; the action goes
 * to the updater in Settings → About (or the releases page, for a Linux
 * package, which cannot update in-app).
 *
 * Mounted by the frame, which mounts once per window.
 */
export function useUpdateLaunchNotice(): void {
  const toast = useToast()
  const router = useRouter()
  const settings = useSettings()
  let timer: ReturnType<typeof setTimeout> | null = null
  let disposed = false

  async function checkOnce(): Promise<void> {
    if (settings.get<boolean>(UPDATE_NOTIFY_ON_LAUNCH) !== true) return
    let status: UpdateStatus
    try {
      status = await update.check()
    } catch {
      return
    }
    const notice = launchUpdateNotice(status)
    if (!notice) return
    toast.add({
      title: `Oscine ${notice.version} is available`,
      description:
        notice.kind === 'in-app'
          ? `You have ${status.currentVersion}. Download and install it from Settings → About.`
          : `You have ${status.currentVersion}. Linux packages update from the releases page.`,
      icon: 'i-tabler-download',
      color: 'neutral',
      duration: 15_000,
      actions: [
        notice.kind === 'in-app'
          ? {
              label: 'View update',
              icon: 'i-tabler-arrow-right',
              color: 'primary',
              variant: 'subtle',
              onClick: () => void router.push(settingsRouteFor(UPDATE_NOTIFY_ON_LAUNCH))
            }
          : {
              label: 'Open releases page',
              icon: 'i-tabler-external-link',
              color: 'primary',
              variant: 'subtle',
              onClick: () => void appInfo.openExternal(status.releasesUrl)
            }
      ]
    })
  }

  onMounted(() => {
    // After hydration: until the durable half lands the key reads its default,
    // which is off, and the check would never run for an operator who opted in.
    void settings.ready.then(() => {
      if (disposed) return
      timer = setTimeout(() => {
        timer = null
        void checkOnce()
      }, CHECK_DELAY_MS)
    })
  })

  onUnmounted(() => {
    disposed = true
    if (timer !== null) clearTimeout(timer)
    timer = null
  })
}
