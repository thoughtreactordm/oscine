/**
 * A play that has to wait for something first, such as a podcast episode that
 * is not on disk yet.
 *
 * The wait can last minutes, and the listener does not sit still for it. Taking
 * the transport over at the end is right only if this is still the last thing
 * they asked to hear: nothing else has been started, and no later deferred play
 * is waiting to do the same. Tracks following one another do not count, nor
 * does stopping, since neither is a request for something else.
 */
export function createDeferredStarts(startCount: () => number): () => () => boolean {
  let latest = 0
  /** Call when the wait begins; the result says whether it may still start. */
  return () => {
    const mine = ++latest
    const startsBefore = startCount()
    return () => mine === latest && startCount() === startsBefore
  }
}
