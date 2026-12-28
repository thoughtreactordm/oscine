/**
 * Last.fm as a `ScrobbleTarget`: the desktop auth flow, and the credential's
 * whole life — **D19**, W11-3.
 *
 * ## The flow, and the one thing it is not
 *
 * 1. `auth.getToken` returns a request token that identifies nobody.
 * 2. Oscine opens the **system browser** at `last.fm/api/auth/`.
 * 3. The operator signs in and grants access, in their browser, to Last.fm.
 * 4. `auth.getSession` exchanges the now-authorized token for a session key
 *    bound to that account, which never expires.
 *
 * Step 2 is a `shell.openExternal`, never a `BrowserWindow`, and that is a
 * security property rather than a convenience. An in-app window rendering
 * somebody's login form is structurally indistinguishable from a phishing page:
 * the operator is typing the password to an account Oscine does not own, and
 * they are entitled to their own URL bar, their own padlock, their own password
 * manager and their own saved session. A window Oscine controls offers none of
 * those and could, in principle, read the form. The fact that this one does not
 * is exactly the assurance the operator has no way to check — so the flow does
 * not ask them to take it on trust.
 *
 * ## Why it polls
 *
 * There is no callback. Last.fm's desktop flow ends in the browser, with a page
 * that says "you may now close this window"; nothing tells the app. The
 * alternatives are a local HTTP listener with a redirect URI — which means
 * opening a port on the operator's machine for a service that does not require
 * one — or asking the operator to come back and press a second button, which is
 * a worse version of waiting. So `auth.getSession` is called on a timer until it
 * stops answering "nobody has approved this yet" (error 14), and error 14 is the
 * whole reason `acceptStatuses` exists in the net client.
 *
 * The wait is bounded. A token Last.fm never sees approved is not an error
 * condition — it is somebody who closed the tab — so it ends quietly after a few
 * minutes rather than polling until the token expires an hour later.
 *
 * ## The credential
 *
 * The session key goes straight from `auth.getSession` into `safeStorage` and is
 * read back only by this file, only to sign a call. It is not in the settings
 * table, not in D11's bundle, and there is no code path from it to IPC: the
 * renderer's entire view of it is `ScrobbleConnection`, a username and a
 * boolean. `disconnect()` deletes it, which is the whole of signing out — the
 * key is not revoked at Last.fm, because Oscine cannot revoke it and the
 * operator can, from their account's applications page.
 */

import { netFailed, netOk, type NetResult } from '@shared/net'
import type {
  LovePayload,
  NowPlayingPayload,
  ScrobbleConnection,
  ScrobbleOwner,
  ScrobbleSubmission,
  ScrobbleSubmissionResult,
  ScrobbleTarget,
  ScrobbleTargetCapabilities
} from '@shared/scrobble'
import {
  CredentialSealingUnavailableError,
  type ScrobbleCredential,
  type ScrobbleCredentialStore
} from '../credentials'
import { submitSplitting } from '../splitBatch'
import { missingAppKeyMessage, resolveLastfmAppKey, type AppKeySettingsSource } from './appKey'
import {
  loveParams,
  nowPlayingParams,
  readScrobbleResponse,
  scrobbleBatchParams,
  type ScrobbleResponseBody
} from './scrobbles'
import { LASTFM_ERROR, type LastfmCallResult, type LastfmTransport } from './transport'

/** Where the operator is sent to approve the token. */
export const LASTFM_AUTH_PAGE = 'https://www.last.fm/api/auth/'

/**
 * Last.fm's published ceiling, and the reason `capabilities.batchLimit` exists.
 *
 * Declared on the target rather than known by the drain worker — the number is a
 * fact about this service, and W11-8's is different.
 */
export const LASTFM_BATCH_LIMIT = 50

/**
 * How often to ask whether the operator has approved the token.
 *
 * Three seconds is under the threshold at which a person who has just clicked
 * "Yes, allow access" notices that nothing happened, and it is far enough above
 * the per-host limiter's 1.1s that polling never becomes the thing being waited
 * on.
 */
export const LASTFM_AUTH_POLL_INTERVAL_MS = 3_000

/**
 * How long to keep asking. Five minutes is a generous sign-in — finding a
 * password, a second factor, a browser that had to be opened first — and short
 * of the point where a forgotten tab has an app quietly polling all afternoon.
 */
export const LASTFM_AUTH_TIMEOUT_MS = 5 * 60_000

const CAPABILITIES: ScrobbleTargetCapabilities = {
  batchLimit: LASTFM_BATCH_LIMIT,
  supportsLove: true,
  // Last.fm accepts a scrobble with no duration; it simply cannot apply its own
  // half-way rule to one. Oscine has already applied its own by the time a row
  // is enqueued, so a missing duration is a slightly poorer scrobble rather than
  // an unsendable one.
  requiresDuration: false
}

/**
 * The concrete target, with the one method the contract has no room for.
 *
 * `ScrobbleTarget.authorize()` takes no cancellation, because a general
 * "abandon this" belongs to the net scope and every other call is short. A
 * browser round trip is the exception: it is minutes long by design, and the
 * operator who abandons it needs a way to say so that does not also cancel a
 * drain in flight. `StubScrobbleTarget` widens the interface for its own reason;
 * this is the same move.
 */
export interface LastfmScrobbleTarget extends ScrobbleTarget {
  readonly id: 'lastfm'
  /** Abandon a sign-in in progress. Idempotent, and a no-op when none is. */
  cancelAuthorize(): void
}

export interface LastfmTargetOptions {
  transport: LastfmTransport
  credentials: ScrobbleCredentialStore
  settings: AppKeySettingsSource
  /** `shell.openExternal`, injected so a test never launches a browser. */
  openExternal: (url: string) => Promise<void>
  /** Injected so tests do not wait in real time. */
  sleep?: (ms: number) => Promise<void>
  /** Injected so tests can drive the deadline. */
  now?: () => number
  pollIntervalMs?: number
  timeoutMs?: number
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    ;(timer as { unref?: () => void }).unref?.()
  })

/** The refusals that are about the song that was sent, not about who sent it. */
const SONG_REFUSED: ReadonlySet<number | null> = new Set([
  LASTFM_ERROR.invalidParameters,
  LASTFM_ERROR.invalidResource
])

/**
 * A love's outcome in the contract's terms, where `rejected` deletes the row.
 *
 * Last.fm refuses a call for a bad API key, a wrong shared secret or a suspended
 * application just as flatly as for a song it does not know, and a proxy that
 * wants a password answers 407 before Last.fm is reached at all. None of those
 * is the love's fault and all of them can be put right, so unless the refusal is
 * about the song it is reported as passing and the row waits.
 */
function loveOutcome(result: LastfmCallResult<unknown>): NetResult<void> {
  if (result.ok) return netOk(undefined)
  const { failure } = result
  if (failure.kind !== 'rejected' || SONG_REFUSED.has(result.code)) return netFailed(failure)
  return netFailed({ ...failure, kind: 'unavailable' })
}

/** `auth.getToken`'s answer. */
interface TokenBody {
  token?: unknown
}

/** `auth.getSession`'s answer: a session object, not a bare key. */
interface SessionBody {
  session?: { name?: unknown; key?: unknown }
}

const NOT_CONNECTED: ScrobbleConnection = { target: 'lastfm', connected: false, username: null }

export function createLastfmTarget({
  transport,
  credentials,
  settings,
  openExternal,
  sleep = defaultSleep,
  now = Date.now,
  pollIntervalMs = LASTFM_AUTH_POLL_INTERVAL_MS,
  timeoutMs = LASTFM_AUTH_TIMEOUT_MS
}: LastfmTargetOptions): LastfmScrobbleTarget {
  /**
   * The credential, cached after the first read.
   *
   * `connection()` is called in the drain worker's per-batch guard, and the read
   * behind it decrypts a file. `undefined` means "not looked at yet";
   * `null` means "looked, and there is none that works". Both `authorize` and `disconnect`
   * write through, so the cache cannot outlive the truth.
   */
  let cached: ScrobbleCredential | null | undefined

  const current = (): ScrobbleCredential | null => {
    if (cached === undefined) {
      const credential = credentials.read('lastfm')
      // Not remembered while the keyring itself is locked (`username === null`),
      // because unlocking it later makes the stored sign-in readable again. A
      // refused credential has a known username and is safe to cache as null.
      if (credential === null && credentials.owner('lastfm')?.username === null) return null
      cached = credential
    }
    return cached
  }

  const owner = (): ScrobbleOwner | null => {
    const credential = current()
    return credential === null ? credentials.owner('lastfm') : { username: credential.username }
  }

  const connection = (): ScrobbleConnection => {
    const credential = current()
    return credential === null
      ? NOT_CONNECTED
      : { target: 'lastfm', connected: true, username: credential.username }
  }

  /**
   * Set when a sign-in is in progress, so a second Connect click joins the
   * flow rather than starting a competing one — two tokens in two browser tabs
   * is a way to make the first one look broken.
   */
  let pending: { cancelled: boolean } | null = null

  /**
   * A signed write on the operator's behalf, or the reason there was none.
   *
   * Two things happen here that no caller should have to remember.
   *
   * **The credential is read per call and never held.** `sk` goes from
   * `safeStorage` into one request and out of scope; there is no field on this
   * closure holding a session key between calls (D19). `current()` caches the
   * *decrypted read*, which is a different thing from a caller keeping a copy.
   *
   * **Error 9 disconnects the account before returning.** `ScrobbleTarget`
   * makes this the target's job precisely so the drain worker needs no
   * knowledge of Last.fm's numbers: it re-reads `connection()`, finds it false,
   * and halts without burning an attempt on every queued row. Getting this the
   * other way round — returning the failure and disconnecting afterwards, or
   * leaving it to the caller — is what turns one dead session into fifty
   * incremented `attempts` and a queue backing off for an hour over something
   * no amount of waiting will fix.
   */
  async function write<T>(
    method: string,
    params: Record<string, string | undefined>
  ): Promise<LastfmCallResult<T>> {
    const credential = current()
    if (credential === null) {
      return {
        ok: false,
        failure: { kind: 'rejected', message: 'No Last.fm account is connected.' },
        code: null
      }
    }

    const appKey = resolveLastfmAppKey(settings)
    if (appKey === null) {
      return {
        ok: false,
        failure: { kind: 'declined', message: missingAppKeyMessage(settings) },
        code: null
      }
    }

    const result = await transport.post<T>({
      ...params,
      method,
      api_key: appKey.apiKey,
      sk: credential.secret
    })

    // Only the credential that was sent. The operator may have signed out or in
    // as somebody else while the request was away.
    if (!result.ok && result.code === LASTFM_ERROR.invalidSessionKey && current() === credential) {
      credentials.refuse('lastfm')
      cached = null
    }
    return result
  }

  return {
    id: 'lastfm',
    capabilities: CAPABILITIES,
    connection,
    owner,

    cancelAuthorize: (): void => {
      if (pending !== null) pending.cancelled = true
    },

    async authorize(): Promise<NetResult<ScrobbleConnection>> {
      if (pending !== null) {
        return netFailed({
          kind: 'rejected',
          message: 'A Last.fm sign-in is already waiting in your browser.'
        })
      }

      const appKey = resolveLastfmAppKey(settings)
      if (appKey === null) {
        return netFailed({ kind: 'declined', message: missingAppKeyMessage(settings) })
      }

      // Checked before the browser opens, not after the operator has signed in.
      // Discovering that the credential cannot be stored *after* someone has
      // typed their password is the same amount of broken delivered as rudely as
      // possible.
      if (!credentials.available()) {
        return netFailed({
          kind: 'declined',
          message: new CredentialSealingUnavailableError().message
        })
      }

      const flow = { cancelled: false }
      pending = flow
      try {
        const token = await transport.call<TokenBody>({
          method: 'auth.getToken',
          api_key: appKey.apiKey
        })
        if (!token.ok) return netFailed(token.failure)
        if (typeof token.value.token !== 'string' || token.value.token === '') {
          return netFailed({ kind: 'malformed', message: 'Last.fm sent an unreadable token.' })
        }
        const requestToken = token.value.token

        const page = new URL(LASTFM_AUTH_PAGE)
        page.searchParams.set('api_key', appKey.apiKey)
        page.searchParams.set('token', requestToken)
        try {
          await openExternal(page.toString())
        } catch {
          return netFailed({
            kind: 'rejected',
            message: 'Oscine could not open your browser to sign in to Last.fm.'
          })
        }

        const deadline = now() + timeoutMs
        for (;;) {
          await sleep(pollIntervalMs)
          if (flow.cancelled) {
            return netFailed({ kind: 'cancelled', message: 'The Last.fm sign-in was canceled.' })
          }

          const session = await transport.call<SessionBody>({
            method: 'auth.getSession',
            api_key: appKey.apiKey,
            token: requestToken
          })

          if (session.ok) {
            const name = session.value.session?.name
            const key = session.value.session?.key
            if (
              typeof name !== 'string' ||
              name.trim() === '' ||
              typeof key !== 'string' ||
              key === ''
            ) {
              return netFailed({
                kind: 'malformed',
                message: 'Last.fm sent an unreadable sign-in reply.'
              })
            }
            const credential: ScrobbleCredential = { username: name, secret: key }
            try {
              credentials.write('lastfm', credential)
            } catch (err) {
              // The keyring was available at the top of this function and is not
              // now — rare, but the alternative to handling it is holding a
              // session key in memory that vanishes at quit while the pane says
              // "connected".
              return netFailed({
                kind: 'declined',
                message:
                  err instanceof CredentialSealingUnavailableError
                    ? err.message
                    : 'Oscine could not save the Last.fm sign-in.'
              })
            }
            cached = credential
            return netOk(connection())
          }

          // The only answer that means "keep waiting". Every other failure is
          // either terminal or worth surfacing now rather than in five minutes.
          if (session.code !== LASTFM_ERROR.unauthorizedToken) return netFailed(session.failure)

          if (now() >= deadline) {
            return netFailed({
              kind: 'timeout',
              message:
                'Last.fm did not report a completed sign-in. If you approved it in your ' +
                'browser, try connecting again.'
            })
          }
        }
      } finally {
        pending = null
      }
    },

    async disconnect(): Promise<void> {
      if (pending !== null) pending.cancelled = true
      credentials.clear('lastfm')
      cached = null
    },

    /**
     * Announce the track. Everything that can go wrong is dropped on the floor,
     * and that is the contract rather than laziness.
     *
     * There is no caller who could act on the outcome: the notification is about
     * a moment that has passed by the time a retry would land, it is never
     * queued, and Last.fm expires it on its own within a few minutes. So the
     * failure has no reader, and a method that returned one would invite a
     * caller to invent a use for it — a retry, a banner, a queue row — every one
     * of which is worse than silence.
     *
     * The one thing it must not do is throw, since it is called from the
     * transport-commit path (W11-5) where nothing is prepared to catch. A dead
     * session still disconnects the account on the way past, because `write`
     * does that for every call and a now-playing is as good a place as any to
     * discover it.
     */
    async nowPlaying(payload: NowPlayingPayload): Promise<void> {
      try {
        await write('track.updateNowPlaying', nowPlayingParams(payload))
      } catch {
        // `write` returns failures rather than throwing, so reaching here means
        // a bug below this line — which is still not a reason to take down the
        // player's transport.
      }
    },

    async submit(
      batch: readonly ScrobbleSubmission[]
    ): Promise<NetResult<ScrobbleSubmissionResult[]>> {
      // A batch of nothing is a caller bug, not a request. Sending it would ask
      // Last.fm to parse an empty `track.scrobble` and get error 6 back.
      if (batch.length === 0) return netOk([])

      const credential = current()
      return submitSplitting(batch, async (part) => {
        // Signing out or switching accounts between two halves ends the call,
        // or the second half would go to the new account.
        if (current() !== credential) {
          return {
            ok: false,
            failure: { kind: 'cancelled', message: 'The Last.fm account was disconnected.' },
            unreadable: false
          }
        }

        const result = await write<ScrobbleResponseBody>(
          'track.scrobble',
          scrobbleBatchParams(part)
        )
        // Error 6 says Last.fm will not parse this request, and says it about the
        // whole call with no detail of which listen it means. Retrying the same
        // batch cannot work and dropping it would take up to forty-nine good
        // listens along, so it is split until one is refused alone.
        if (!result.ok) {
          return {
            ok: false,
            failure: result.failure,
            unreadable: result.code === LASTFM_ERROR.invalidParameters
          }
        }
        const reading = readScrobbleResponse(result.value, part)
        return reading.ok
          ? { ok: true, results: reading.results }
          : { ok: false, failure: reading.failure, unreadable: false }
      })
    },

    /**
     * Push a heart — **W11-6**, and one signed write with no reply to read.
     *
     * `track.love` answers `{ status: 'ok' }` and nothing else; there is no
     * per-item verdict to correlate the way `submit` has, which is why the
     * contract gives loves a `NetResult<void>` and why they drain one at a time
     * rather than in a batch.
     *
     * A failure comes back rather than being swallowed, unlike `nowPlaying`,
     * because a love *is* queued and there is a reader for the outcome: the
     * drain worker backs the row off and tries again. The one case that must not
     * be retried — a song Last.fm will keep refusing — arrives as `rejected`, and
     * dropping that row is the drain worker's job because the rule is the same
     * for every target (see `drainLoves`).
     */
    async love(payload: LovePayload): Promise<NetResult<void>> {
      return loveOutcome(await write<unknown>('track.love', loveParams(payload)))
    },

    /**
     * Withdraw one. The same two parameters and the same handling — see `love`.
     *
     * Never collapsed into a no-op for a track Oscine does not believe is loved
     * there. Oscine does not know what is loved there: D18 makes
     * `track_favorites` authoritative *locally* and reads nothing back, so the
     * only honest thing to do with an un-heart is to send it. `track.unlove` for
     * a track that was never loved is a successful no-op at Last.fm's end, which
     * is exactly the right cost for not keeping a shadow copy of somebody else's
     * state.
     */
    async unlove(payload: LovePayload): Promise<NetResult<void>> {
      return loveOutcome(await write<unknown>('track.unlove', loveParams(payload)))
    }
  }
}
