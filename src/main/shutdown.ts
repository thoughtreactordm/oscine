/**
 * Closing the window and quitting, as decisions rather than as wiring.
 *
 * Everything here is Electron-free, because the parts of a quit that lose data
 * are its order and its failure handling, and neither can be tested from inside
 * an event handler in `index.ts`.
 */

/** Where the app is between running and gone. */
export type QuitPhase =
  | 'running'
  /** Quitting, with work left that still needs the page in the window. */
  | 'flushing'
  /** The page has nothing left to say; the window may go. */
  | 'released'

export type WindowCloseAction = 'close' | 'hide' | 'quit' | 'wait'

/**
 * What the window's own close — the title bar's button, Alt+F4 — should do.
 *
 * Never simply "close" while the app is running. The listen in progress and the
 * place in the queue live in the page, and main can only ask for them while
 * there is a page: a window destroyed first leaves nobody to answer, so the
 * close is turned into a quit and the quit closes the window once it has them.
 */
export function windowCloseAction(state: {
  phase: QuitPhase
  trayActive: boolean
}): WindowCloseAction {
  switch (state.phase) {
    case 'released':
      return 'close'
    case 'flushing':
      // A second press while the first is being dealt with. Letting it through
      // would take the page away mid-answer; every step before the release is
      // bounded, so this cannot hold the window open.
      return 'wait'
    case 'running':
      return state.trayActive ? 'hide' : 'quit'
  }
}

export interface ShutdownStep {
  /** For the log line when it fails or runs out of time. */
  name: string
  run: () => unknown
  /** How long the quit waits for it. {@link SHUTDOWN_STEP_LIMIT_MS} when omitted. */
  limitMs?: number
}

/** Long enough to finish a write, short enough that nobody reaches for a kill. */
export const SHUTDOWN_STEP_LIMIT_MS = 3_000

/**
 * Runs every step in order, each to its end or its limit, whatever became of the
 * ones before it.
 *
 * Never rejects. A step that throws costs that step: the ones after it are other
 * people's data, and the last of them closes the database. A step that runs out
 * of time is not cancelled — nothing here could — only no longer waited for.
 */
export async function runShutdownSteps(
  steps: readonly ShutdownStep[],
  warn: (message: string, error?: unknown) => void = (message, error) =>
    error === undefined ? console.warn(message) : console.warn(message, error)
): Promise<void> {
  for (const step of steps) {
    const limitMs = step.limitMs ?? SHUTDOWN_STEP_LIMIT_MS
    let timer: NodeJS.Timeout | undefined
    const timedOut = new Promise<'timed-out'>((resolve) => {
      timer = setTimeout(() => resolve('timed-out'), limitMs)
    })
    try {
      // Through a function so a step that throws before it returns a promise is
      // caught the same way as one that rejects.
      const outcome = await Promise.race([(async () => void (await step.run()))(), timedOut])
      if (outcome === 'timed-out') {
        warn(`[quit] ${step.name} did not finish within ${limitMs} ms; carrying on.`)
      }
    } catch (error) {
      warn(`[quit] ${step.name} failed:`, error)
    } finally {
      clearTimeout(timer)
    }
  }
}
