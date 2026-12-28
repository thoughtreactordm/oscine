import type { Migration } from '../migrate'

/**
 * Whose account a queued scrobble is for.
 *
 * The queue outlives a sign-in: signing out keeps what is waiting, and it goes
 * out when an account is connected again. Without a name on the row that is
 * whichever account comes next, and one person's listening ends up on another's
 * profile.
 *
 * `NULL` means nobody wrote it down: a row from before this column, or one
 * queued while the stored sign-in could not be read. Those belong to the first
 * account seen connected afterwards. For a row from an older version that is the
 * account it was queued for, unless that account had already been disconnected.
 */
export const scrobbleAccounts: Migration = {
  version: 35,
  name: 'scrobble-accounts',
  sql: `
ALTER TABLE scrobble_queue ADD COLUMN account TEXT;
CREATE INDEX idx_scrobble_queue_account_ready
  ON scrobble_queue(target, account, next_attempt_at);
`
}
