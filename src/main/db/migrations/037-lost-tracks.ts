import type { Migration } from '../migrate'

/**
 * What the operator had attached to a track whose file is gone.
 *
 * Deleting a `tracks` row cascades to everything that hangs off it: its
 * favorite, its places in playlists, its plays, corrections, tags and chosen
 * cover. A file missing from where it was is weak evidence that all of that is
 * unwanted. It may have been renamed, or moved to another folder, or be on a
 * drive the scan could not tell was away. So the scan sets it aside here before
 * it deletes the row, and hands it to the file again when that turns up. See
 * `src/main/library/lostTracks.ts`, which owns both directions.
 *
 * The columns are what a file is recognised by. `data` is the rest, as JSON,
 * since nothing queries into it. `image_hash` stands apart because the sweep of
 * chosen covers has to see it: those bytes may exist nowhere else.
 *
 * Only a track that had something to lose gets a row. Removing the library
 * folder removes them, being the explicit way to forget.
 */
export const lostTracks: Migration = {
  version: 37,
  name: 'lost-tracks',
  sql: `
CREATE TABLE lost_tracks (
  id          INTEGER PRIMARY KEY,
  root_id     INTEGER NOT NULL REFERENCES roots(id) ON DELETE CASCADE,
  rel_path    TEXT    NOT NULL,
  size        INTEGER NOT NULL,
  mtime       INTEGER NOT NULL,
  duration_ms INTEGER,
  codec       TEXT,
  sample_rate INTEGER,
  channels    INTEGER,
  track_no    INTEGER,
  title       TEXT,
  title_key   TEXT,                      -- casefolded, NFC
  name_key    TEXT    NOT NULL,          -- the file name, likewise
  image_hash  TEXT,
  lost_at     INTEGER NOT NULL,          -- UTC ms
  data        TEXT    NOT NULL           -- JSON, LostTrackData
);

CREATE INDEX idx_lost_tracks_path ON lost_tracks(root_id, rel_path);
CREATE INDEX idx_lost_tracks_bytes ON lost_tracks(size, mtime);
CREATE INDEX idx_lost_tracks_title ON lost_tracks(duration_ms, title_key);
CREATE INDEX idx_lost_tracks_name ON lost_tracks(duration_ms, name_key);
`
}
