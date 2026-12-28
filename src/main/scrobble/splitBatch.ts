/**
 * Finding the listen a service refuses, when it refuses the batch it was in.
 *
 * Both services answer an unparseable listen by refusing the whole request and
 * not saying which one it was. The rest of the batch was sendable, up to a
 * thousand listens of it, so the batch is halved and sent again until the
 * refusal is about one listen alone. That one is rejected; the others go
 * through on the way.
 */

import { netFailed, netOk, type NetFailure, type NetResult } from '@shared/net'
import type { ScrobbleSubmission, ScrobbleSubmissionResult } from '@shared/scrobble'

export type BatchReply =
  | { readonly ok: true; readonly results: readonly ScrobbleSubmissionResult[] }
  | {
      readonly ok: false
      readonly failure: NetFailure
      /** The service would not read the request, so its contents are at fault. */
      readonly unreadable: boolean
    }

/**
 * How many listens may be refused on their own before anything is accepted.
 *
 * Every queued listen has an artist, a title and a time, so a run of refusals
 * with nothing getting through says that the service is refusing us and not
 * them. Then the call fails, nothing is deleted, and the batch waits.
 */
export const MAX_REFUSALS_BEFORE_ACCEPT = 10

/** Minimum all-refused batch size treated as a systemic refusal rather than bad tracks. */
const MIN_ALL_REFUSED_BREAKER = 3

const PARTIAL_FAILURE = Symbol('scrobble.partialFailure')

type PartialResultArray = ScrobbleSubmissionResult[] & {
  [PARTIAL_FAILURE]?: NetFailure
}

/** Reads a mid-bisection failure attached by {@link submitSplitting}, if any. */
export function readPartialFailure(
  results: readonly ScrobbleSubmissionResult[]
): NetFailure | null {
  return (results as PartialResultArray)[PARTIAL_FAILURE] ?? null
}

export async function submitSplitting(
  batch: readonly ScrobbleSubmission[],
  send: (part: readonly ScrobbleSubmission[]) => Promise<BatchReply>
): Promise<NetResult<ScrobbleSubmissionResult[]>> {
  const results: ScrobbleSubmissionResult[] = []
  const refused: ScrobbleSubmissionResult[] = []
  let lastRefusal: NetFailure | null = null

  /** Sends one part, and returns the failure that ended the call, if one did. */
  async function sendPart(part: readonly ScrobbleSubmission[]): Promise<NetFailure | null> {
    const reply = await send(part)
    if (reply.ok) {
      results.push(...reply.results)
      return null
    }
    if (!reply.unreadable) return reply.failure
    if (part.length === 1) {
      lastRefusal = reply.failure
      refused.push({ id: part[0]!.id, accepted: false, reason: reply.failure.message })
      const nothingGotThrough = results.length === 0 && refused.length >= MAX_REFUSALS_BEFORE_ACCEPT
      return nothingGotThrough ? reply.failure : null
    }
    const middle = part.length >> 1
    return (await sendPart(part.slice(0, middle))) ?? (await sendPart(part.slice(middle)))
  }

  const failure = await sendPart(batch)
  if (results.length === 0 && failure !== null) return netFailed(failure)
  // For smaller batches (3–9 items), if every single listen was refused with
  // zero accepted, treat it as a systemic service refusal rather than deleting
  // the whole batch.
  if (
    results.length === 0 &&
    refused.length === batch.length &&
    batch.length >= MIN_ALL_REFUSED_BREAKER &&
    lastRefusal !== null
  ) {
    return netFailed(lastRefusal)
  }
  // A failure partway leaves some rows unanswered. Return the already-accepted
  // rows so they are deleted (never double-scrobbled) and attach the failure so
  // the drain worker applies the real failure kind to the remaining rows instead
  // of marking them malformed.
  const combined: PartialResultArray = [...results, ...refused]
  if (failure !== null) {
    Object.defineProperty(combined, PARTIAL_FAILURE, { value: failure, enumerable: false })
  }
  return netOk(combined)
}
