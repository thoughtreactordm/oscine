import type { Migration } from '../migrate'

/**
 * Settings that belong to a deleted playlist, album or artist go with it.
 *
 * `settings.scope_id` names a row in one of five tables, depending on
 * `scope_kind`, so it cannot be a foreign key and nothing removed these rows.
 * They did not stay harmless: SQLite hands the highest id out again once its row
 * is gone, so the next playlist made after deleting the newest one quietly took
 * over its equalizer preset and crossfade.
 *
 * Triggers rather than a delete beside each `DELETE FROM playlists`, because the
 * rows are also removed by cascades and by sweeps, and a trigger sees all three.
 *
 * `rip_sessions.root_id` is loose on purpose — the log outlives the folder — and
 * has the same trap: an interrupted rip into a removed folder would resume into
 * whichever folder was added next. It is marked as failed, which is what
 * resuming it would have answered.
 *
 * The purge first is for what has already been left behind. A row whose id has
 * been handed out again cannot be told from one the operator set, and stays.
 */
export const entitySettingsCleanup: Migration = {
  version: 33,
  name: 'entity-settings-cleanup',
  sql: `
DELETE FROM settings
WHERE (scope_kind = 'track'    AND scope_id NOT IN (SELECT id FROM tracks))
   OR (scope_kind = 'album'    AND scope_id NOT IN (SELECT id FROM albums))
   OR (scope_kind = 'artist'   AND scope_id NOT IN (SELECT id FROM artists))
   OR (scope_kind = 'playlist' AND scope_id NOT IN (SELECT id FROM playlists))
   OR (scope_kind = 'podcast'  AND scope_id NOT IN (SELECT id FROM podcasts));

CREATE TRIGGER tracks_settings_ad AFTER DELETE ON tracks BEGIN
  DELETE FROM settings WHERE scope_kind = 'track' AND scope_id = OLD.id;
END;

CREATE TRIGGER albums_settings_ad AFTER DELETE ON albums BEGIN
  DELETE FROM settings WHERE scope_kind = 'album' AND scope_id = OLD.id;
END;

CREATE TRIGGER artists_settings_ad AFTER DELETE ON artists BEGIN
  DELETE FROM settings WHERE scope_kind = 'artist' AND scope_id = OLD.id;
END;

CREATE TRIGGER playlists_settings_ad AFTER DELETE ON playlists BEGIN
  DELETE FROM settings WHERE scope_kind = 'playlist' AND scope_id = OLD.id;
END;

CREATE TRIGGER podcasts_settings_ad AFTER DELETE ON podcasts BEGIN
  DELETE FROM settings WHERE scope_kind = 'podcast' AND scope_id = OLD.id;
END;

UPDATE rip_sessions SET state = 'failed'
WHERE state = 'running' AND root_id NOT IN (SELECT id FROM roots);

CREATE TRIGGER roots_rip_sessions_ad AFTER DELETE ON roots BEGIN
  UPDATE rip_sessions SET state = 'failed' WHERE root_id = OLD.id AND state = 'running';
END;
`
}
