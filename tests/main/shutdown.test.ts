import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  runShutdownSteps,
  SHUTDOWN_STEP_LIMIT_MS,
  windowCloseAction
} from '../../src/main/shutdown'

describe('windowCloseAction', () => {
  it('turns the close button into a quit, so the page can still be asked', () => {
    expect(windowCloseAction({ phase: 'running', trayActive: false })).toBe('quit')
  })

  it('hides to the tray while the tray is up', () => {
    expect(windowCloseAction({ phase: 'running', trayActive: true })).toBe('hide')
  })

  it('holds a second press until the page has answered', () => {
    expect(windowCloseAction({ phase: 'flushing', trayActive: false })).toBe('wait')
    expect(windowCloseAction({ phase: 'flushing', trayActive: true })).toBe('wait')
  })

  it('never stands in the way once the page is done', () => {
    expect(windowCloseAction({ phase: 'released', trayActive: false })).toBe('close')
    expect(windowCloseAction({ phase: 'released', trayActive: true })).toBe('close')
  })
})

describe('runShutdownSteps', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('waits for each step before starting the next', async () => {
    const order: string[] = []
    const run = runShutdownSteps([
      {
        name: 'slow write',
        run: async () => {
          await new Promise((resolve) => setTimeout(resolve, 500))
          order.push('slow write')
        }
      },
      { name: 'database', run: () => order.push('database') }
    ])
    await vi.advanceTimersByTimeAsync(499)
    expect(order).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    await run
    expect(order).toEqual(['slow write', 'database'])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('runs the rest when a step throws or rejects, and says which did', async () => {
    const warn = vi.fn()
    const closed = vi.fn()
    await runShutdownSteps(
      [
        {
          name: 'thrower',
          run: () => {
            throw new Error('thrown')
          }
        },
        { name: 'rejecter', run: () => Promise.reject(new Error('rejected')) },
        { name: 'database', run: closed }
      ],
      warn
    )
    expect(closed).toHaveBeenCalledOnce()
    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      '[quit] thrower failed:',
      '[quit] rejecter failed:'
    ])
  })

  it('gives up on a step that never ends, and only on that one', async () => {
    const warn = vi.fn()
    const closed = vi.fn()
    const never = (): Promise<void> => new Promise(() => undefined)
    const run = runShutdownSteps(
      [
        { name: 'stuck', run: never },
        { name: 'stuck for longer', run: never, limitMs: 10_000 },
        { name: 'database', run: closed }
      ],
      warn
    )
    await vi.advanceTimersByTimeAsync(SHUTDOWN_STEP_LIMIT_MS + 9_999)
    expect(closed).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await run
    expect(closed).toHaveBeenCalledOnce()
    expect(warn).toHaveBeenCalledTimes(2)
  })
})
