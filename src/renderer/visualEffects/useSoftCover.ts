/**
 * A soft, once-per-URL stand-in for a live CSS-blurred cover.
 *
 * Shared by the transport bleed and the stage wash under Reduced visual
 * effects so both surfaces pay the downscale cost once and never run a filter.
 */

import { onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { softCoverDataUrl } from './softCoverBackdrop'

export function useSoftCover(source: Ref<string | null>): Ref<string | null> {
  const soft = ref<string | null>(null)
  let pending: AbortController | null = null

  watch(
    source,
    async (url) => {
      pending?.abort()
      pending = null
      soft.value = null
      if (!url) return

      const request = new AbortController()
      pending = request
      const dataUrl = await softCoverDataUrl(url, request.signal)
      if (request.signal.aborted) return
      soft.value = dataUrl
    },
    { immediate: true }
  )

  onBeforeUnmount(() => {
    pending?.abort()
    pending = null
  })

  return soft
}
