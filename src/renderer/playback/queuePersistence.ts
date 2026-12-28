import { watch, type Ref } from 'vue'
import {
  EMPTY_QUEUE_SESSION,
  QUEUE_SESSION_KEY,
  RESTORE_QUEUE_KEY,
  type QueueSession
} from '@shared/settings'
import type { SettingsReader } from '../settings/reader'

/**
 * How far the audible track moves between saves of its position, in seconds.
 *
 * The quit flush saves the exact position, so this only bounds what a crash or a
 * killed process costs. Each save rewrites one local entry that can carry a few
 * thousand facet ids, which is nothing every ten seconds and would be waste on
 * every `timeupdate`.
 */
export const QUEUE_POSITION_SAVE_SEC = 10

export interface QueuePersistenceDeps {
  controller: {
    readonly nowPlaying: Readonly<Ref<unknown>>
    readonly orderIndex: Readonly<Ref<number | null>>
    readonly shuffleEnabled: Readonly<Ref<boolean>>
    readonly currentTime: Readonly<Ref<number>>
    readonly isPlaying: Readonly<Ref<boolean>>
    snapshotSession(): Promise<QueueSession>
  }
  settings: Pick<SettingsReader, 'get'> & {
    set<T>(key: string, value: T): unknown
    flush(): Promise<void>
  }
}

export interface QueuePersistence {
  /** Saves the queue as it stands and resolves once it is in storage. */
  flush(): Promise<void>
}

/**
 * Keeps `view.queueSession` in step with the transport, gated by
 * `view.restoreQueue` (G2, W14-6).
 *
 * The gate is on the *write* as well as the read — unlike tab-restore, which
 * always records. A queue snapshot names the tracks the operator was playing,
 * and keeping that while they have opted out is the wrong default; see
 * `restoredQueueSession`.
 *
 * Apart from the store for the reason the controller is: what is saved, and when,
 * is worth testing without an engine or IPC.
 */
export function createQueuePersistence(deps: QueuePersistenceDeps): QueuePersistence {
  const { controller, settings } = deps

  /**
   * Whether this run has had a queue at all.
   *
   * An idle transport saves the empty session, which is what stops a
   * quit-while-stopped from resurrecting a queue. But a transport is also idle
   * while last session's queue is still being fetched, and stays idle if that
   * fails, and neither of those is the operator having stopped anything.
   */
  let loaded = false
  let latest = 0

  /** Answers false where a newer save overtook this one, and so has its place. */
  async function persist(): Promise<boolean> {
    if (!settings.get<boolean>(RESTORE_QUEUE_KEY)) return true
    if (controller.nowPlaying.value !== null) loaded = true
    if (!loaded) return true

    const request = ++latest
    const snapshot = await controller.snapshotSession()
    // A shuffled snapshot waits on a lookup, so an older one can finish last.
    if (request !== latest) return false
    settings.set<QueueSession>(QUEUE_SESSION_KEY, snapshot)
    return true
  }

  // The queue's identity — a new track, a move through the order, a shuffle that
  // re-pins it — and then the position within the track, in steps, and exactly
  // when it is paused.
  watch(
    [
      () => controller.nowPlaying.value,
      () => controller.orderIndex.value,
      () => controller.shuffleEnabled.value,
      () => Math.floor(controller.currentTime.value / QUEUE_POSITION_SAVE_SEC),
      () => controller.isPlaying.value
    ],
    () => void persist()
  )

  // Turning the gate off clears the stored queue immediately rather than leaving
  // last session's tracks on disk; turning it on captures the current one so it
  // is there to restore even if nothing changes before the next quit.
  watch(
    () => settings.get<boolean>(RESTORE_QUEUE_KEY),
    (on) => {
      if (on) return void persist()
      latest += 1
      settings.set<QueueSession>(QUEUE_SESSION_KEY, { ...EMPTY_QUEUE_SESSION })
    }
  )

  return {
    async flush() {
      while (!(await persist()));
      // The setting is written through a debounce that a quit does not wait for.
      await settings.flush()
    }
  }
}
