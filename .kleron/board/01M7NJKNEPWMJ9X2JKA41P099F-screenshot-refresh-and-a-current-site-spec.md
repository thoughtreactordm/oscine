---
taskId: 01M7NJKNEPWMJ9X2JKA41P099F
title: Screenshot refresh and a current site spec
status: in-progress
priority: medium
labels:
  - site
  - oscine-web
  - capture
  - docs
workstream: W26
workstreamId: W26-11
dependsOn:
  - 01M7NJJSW0YWK499V4ZE1VJYGQ
  - 01M7NJK1QA4SX40WZ54K78WG39
  - 01M7NJJC450TAYQ30V58VVQA2P
order: 0
created: '2026-11-17T20:19:09.907Z'
updated: '2026-12-03T18:04:05.358Z'
---
S-10 of the `oscine-site-1-2` card map. **Repo: oscine-web**, `tools/capture`, `src/assets/screenshots`, `docs/`.

**Shots:**
- **New:** a visualizer on the Stage (one 2D and one WebGL2 effect), the Tools menu and split button, the ReplayGain review in tag write-back, Settings → Audio's Measure block, Settings → Agent access, Keyboard (no shot today), High Contrast (named in the Themes copy, no shot).
- **Re-shoot:** anything whose UI changed in 1.2 (the transport and seek bar, the Tools tab), and the EQ shot with the correct band count.
- Fill every `<!-- shot: key -->` placeholder left by S-3, S-4 and S-9, and add alts to `src/data/learn-shots.ts`.
- **Remove unused files:** `tunedeck-playing.png`, `crops/themes-trio.png`, `PlayerFrame.astro`, `src/data/mock-library.ts`, and the commented-out column-chooser block in `FeaturesTour.vue` (or its successor). Confirm with grep that each is unused before deleting.

**Site spec:** replace `docs/1.0-site-release.md` with `docs/site-spec.md`, a description of the site as it is now: pages and routes, the Features tabs, the Learn structure, the screenshot and video pipelines (`shoot.mjs`, `record.mjs`, crops), voice, and the "features, not versions" rule. Point to the wiki page `oscine-site-1-2` for the reasoning. Update the memory pointer if the file name changes.

**Done when:** every shot and alt is present and current, nothing on the site references a missing image, and the spec matches the site.
