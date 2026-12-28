import type { Migration } from '../migrate'

/**
 * The agent's album and artist views, without the rows that hold no music.
 *
 * An `albums` or `artists` row can outlast its last track: a correction leaves
 * the old name's row behind, and one that carries a star, an identity or an
 * equalizer preset is kept when its folder is removed. Everything the operator
 * sees reads through `tracks` and never shows such a row. These two views read
 * the tables directly, so an agent was told about artists that are not there,
 * and `album_count` counted albums nobody could open.
 *
 * Otherwise as `029-mcp-views` made them, columns and their order included.
 */
export const mcpViewsLiveRows: Migration = {
  version: 34,
  name: 'mcp-views-live-rows',
  sql: `
DROP VIEW mcp_albums;
CREATE VIEW mcp_albums AS
SELECT
  al.id                AS id,
  al.title             AS title,
  al.album_artist_id   AS album_artist_id,
  aa.name              AS album_artist,
  al.year              AS year,
  (al.artwork_hash IS NOT NULL) AS has_artwork,
  (SELECT COUNT(*) FROM tracks x WHERE x.album_id = al.id) AS track_count,
  (SELECT COALESCE(SUM(x.duration_ms), 0) FROM tracks x WHERE x.album_id = al.id) AS duration_ms
FROM albums al
LEFT JOIN artists aa ON aa.id = al.album_artist_id
WHERE EXISTS (SELECT 1 FROM tracks x WHERE x.album_id = al.id);

DROP VIEW mcp_artists;
CREATE VIEW mcp_artists AS
SELECT
  a.id                 AS id,
  a.name               AS name,
  a.sort_name          AS sort_name,
  a.mbid               AS mbid,
  (SELECT COUNT(*) FROM tracks x WHERE x.artist_id = a.id) AS track_count,
  (SELECT COUNT(*) FROM albums x WHERE x.album_artist_id = a.id
     AND EXISTS (SELECT 1 FROM tracks y WHERE y.album_id = x.id)) AS album_count
FROM artists a
WHERE EXISTS (SELECT 1 FROM tracks x WHERE x.artist_id = a.id)
   OR EXISTS (SELECT 1 FROM albums x JOIN tracks y ON y.album_id = x.id
              WHERE x.album_artist_id = a.id);
`
}
