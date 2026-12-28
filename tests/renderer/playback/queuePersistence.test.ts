import { nextTick, ref } from 'vue'
import { describe, expect, it } from 'vitest'
import { createQueuePersistence } from '../../../src/renderer/playback/queuePersistence'
import {
  createViewSettings,
  memoryViewStorage,
  VIEW_STORAGE_PREFIX
} from '../../../src/renderer/settings/viewStore'
import {
  EMPTY_QUEUE_SESSION,
  QUEUE_SESSION_KEY,
  RESTORE_QUEUE_KEY,
  type QueueSession
} from '../../../src/shared/settings'

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

const SAVED: QueueSession = {
  intent: { kind: 'playlist', playlistId: 7 },
  baseIndex: 2,
  trackId: 42,
  elapsedMs: 90_000
}

/** The real view store with its real debounce, over a transport driven by hand. */
function harness(saved: QueueSession | null = null) {
  const key = VIEW_STORAGE_PREFIX + QUEUE_SESSION_KEY
  const storage = memoryViewStorage(
    saved ? { [key]: JSON.stringify({ value: saved, version: 1 }) } : {}
  )
  const view = createViewSettings({ storage })
  view.set(RESTORE_QUEUE_KEY, true)
  const nowPlaying = ref<{ id: number } | null>(null)
  const orderIndex = ref<number | null>(null)
  const shuffleEnabled = ref(false)
  const currentTime = ref(0)
  const isPlaying = ref(false)
  /** Stands for the lookup a shuffled position waits on. */
  const gates: Promise<void>[] = []

  const persistence = createQueuePersistence({
    controller: {
      nowPlaying,
      orderIndex,
      shuffleEnabled,
      currentTime,
      isPlaying,
      snapshotSession: async () => {
        const track = nowPlaying.value
        const snapshot: QueueSession = track
          ? {
              intent: { kind: 'favorites' },
              baseIndex: orderIndex.value ?? 0,
              trackId: track.id,
              elapsedMs: currentTime.value * 1000
            }
          : { ...EMPTY_QUEUE_SESSION }
        await gates.shift()
        return snapshot
      }
    },
    settings: { get: view.get, set: view.set, flush: async () => view.flush() }
  })
  return {
    persistence,
    view,
    nowPlaying,
    orderIndex,
    currentTime,
    isPlaying,
    gates,
    inMemory: () => view.get<QueueSession>(QUEUE_SESSION_KEY),
    onDisk: (): QueueSession | null => {
      const raw = storage.read(key)
      return raw === null ? null : (JSON.parse(raw) as { value: QueueSession }).value
    }
  }
}

describe('createQueuePersistence', () => {
  it('has the exact position in storage by the time a flush resolves', async () => {
    const h = harness()
    h.nowPlaying.value = { id: 3 }
    h.isPlaying.value = true
    h.currentTime.value = 47.5

    await h.persistence.flush()

    expect(h.onDisk()).toMatchObject({ trackId: 3, elapsedMs: 47_500 })
  })

  it('saves the position as the track plays, and exactly when it is paused', async () => {
    const h = harness()
    h.nowPlaying.value = { id: 3 }
    h.isPlaying.value = true
    await settle()
    expect(h.inMemory().elapsedMs).toBe(0)

    h.currentTime.value = 4
    await settle()
    expect(h.inMemory().elapsedMs).toBe(0)

    h.currentTime.value = 11
    await settle()
    expect(h.inMemory().elapsedMs).toBe(11_000)

    h.currentTime.value = 14
    h.isPlaying.value = false
    await settle()
    expect(h.inMemory().elapsedMs).toBe(14_000)
  })

  it('leaves the saved queue alone while nothing has been loaded', async () => {
    // Closed while the restore was still fetching, or after it failed.
    const h = harness(SAVED)
    await h.persistence.flush()
    expect(h.onDisk()).toEqual(SAVED)
  })

  it('saves the empty session once a queue has been stopped', async () => {
    const h = harness(SAVED)
    h.nowPlaying.value = { id: 42 }
    await settle()
    h.nowPlaying.value = null
    await h.persistence.flush()
    expect(h.onDisk()).toEqual(EMPTY_QUEUE_SESSION)
  })

  it('does not let a slow earlier snapshot replace a later one', async () => {
    const h = harness()
    let release: () => void = () => {}
    h.gates.push(new Promise<void>((resolve) => (release = resolve)))
    h.nowPlaying.value = { id: 3 }
    await nextTick()
    h.nowPlaying.value = { id: 4 }
    await settle()
    release()
    await h.persistence.flush()
    expect(h.onDisk()?.trackId).toBe(4)
  })

  it('records nothing while the gate is shut, and clears what was there', async () => {
    const h = harness(SAVED)
    h.nowPlaying.value = { id: 3 }
    h.view.set(RESTORE_QUEUE_KEY, false)
    await settle()
    await h.persistence.flush()
    expect(h.inMemory()).toEqual(EMPTY_QUEUE_SESSION)
  })
})
