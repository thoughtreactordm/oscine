/**
 * A free stand-in for a live CSS blur of cover art.
 *
 * Downscale the cover to a handful of pixels and stretch it back: the browser's
 * bilinear upscale reads as a soft wash without a filter layer the GPU process
 * has to recompute every frame. Used when visual effects resolve to Reduced.
 *
 * Follows `artworkAccent.ts`'s fetch path so the canvas stays untainted on the
 * `oscine://` scheme.
 */

/** Edge length of the stand-in. Smaller is softer and cheaper. */
const SOFT_EDGE = 24

/**
 * Build a data URL of a tiny JPEG of `url`, or null when anything fails.
 *
 * Failures are undifferentiated: a missing cover, an aborted track change and a
 * decode error all mean "paint the gradient-only ambient instead".
 */
export async function softCoverDataUrl(url: string, signal?: AbortSignal): Promise<string | null> {
  try {
    const response = await fetch(url, signal ? { signal } : undefined)
    if (!response.ok) return null

    const bitmap = await createImageBitmap(await response.blob(), {
      resizeWidth: SOFT_EDGE,
      resizeHeight: SOFT_EDGE,
      resizeQuality: 'low'
    })
    try {
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const context = canvas.getContext('2d')
      if (!context) return null
      context.drawImage(bitmap, 0, 0)
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.72 })
      if (signal?.aborted) return null
      return await blobToDataUrl(blob)
    } finally {
      bitmap.close()
    }
  } catch {
    return null
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('failed to read soft cover'))
    reader.readAsDataURL(blob)
  })
}
