import type { Migration } from '../migrate'

/**
 * Where other drives are mounted inside a library folder.
 *
 * An unmounted drive leaves an ordinary empty folder, or none at all, and by
 * then nothing on disk says a drive was ever there. So the scan writes it down
 * while the drive is mounted, and a later scan can tell its tracks being away
 * from their being deleted. `rel_path` is POSIX and relative to the root, like
 * `tracks.rel_path`.
 *
 * `mounts_known` is 0 until a scan has found every place the root's tracks live.
 * A library that predates this table has nothing written down, and its drive may
 * be away the first time it is opened, so until then the scan does not take an
 * empty folder as proof that its tracks were deleted.
 */
export const rootMounts: Migration = {
  version: 33,
  name: 'root-mounts',
  sql: `
CREATE TABLE root_mounts (
  root_id  INTEGER NOT NULL REFERENCES roots(id) ON DELETE CASCADE,
  rel_path TEXT    NOT NULL,
  PRIMARY KEY (root_id, rel_path)
) WITHOUT ROWID;

ALTER TABLE roots ADD COLUMN mounts_known INTEGER NOT NULL DEFAULT 0
  CHECK (mounts_known IN (0, 1));
`
}
