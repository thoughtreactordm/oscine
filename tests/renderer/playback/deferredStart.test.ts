import { describe, expect, it } from 'vitest'
import { createDeferredStarts } from '../../../src/renderer/playback/deferredStart'

describe('createDeferredStarts', () => {
  it('may start when nothing else was asked for during the wait', () => {
    const begin = createDeferredStarts(() => 3)
    expect(begin()()).toBe(true)
  })

  it('may not start over something the listener started meanwhile', () => {
    let starts = 0
    const mayStart = createDeferredStarts(() => starts)()
    starts++
    expect(mayStart()).toBe(false)
  })

  it('gives way to a later deferred play, even when that one is still waiting', () => {
    const begin = createDeferredStarts(() => 0)
    const first = begin()
    const second = begin()
    expect(first()).toBe(false)
    expect(second()).toBe(true)
  })
})
