import type { Migration } from '../migrate'

/**
 * An album's gain is worked out from the last measurement of each of its tracks,
 * looked up by track across every job. The primary key leads with the job, so
 * without this each lookup walks a whole job: over a large library that is
 * minutes, spent on the main process, whenever a measuring run stops early.
 */
export const replayGainItemTrackIndex: Migration = {
  version: 38,
  name: 'replaygain-item-track-index',
  sql: `
CREATE INDEX idx_replaygain_job_items_track ON replaygain_job_items(track_id, job_id);
`
}
