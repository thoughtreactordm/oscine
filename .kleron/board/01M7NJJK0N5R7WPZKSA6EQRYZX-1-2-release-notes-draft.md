---
taskId: 01M7NJJK0N5R7WPZKSA6EQRYZX
title: 1.2 release notes draft
status: todo
priority: medium
labels:
  - site
  - copy
  - release-notes
workstream: W26
workstreamId: W26-6
order: 31
created: '2026-11-17T20:18:34.643Z'
updated: '2026-11-17T20:18:34.643Z'
---
S-11 of the `oscine-site-1-2` card map. The site's `/changelog` renders GitHub release bodies (`src/data/releases.ts`), so the 1.2 release body **is** the changelog. It's where the improvements and fixes get told, since the home page no longer has a per-release section.

**Scope:** draft the 1.2 GitHub release body as a markdown file in a wiki page `oscine-1-2-release-notes`, for Michael to paste. Base it on `git log v1.1.4..1.2/integration` in `oscine` and the W23, W24 and W25 cards.

**Shape:**
- **Visualizers:** thirteen effects (2D: Bars, Halo, Trace, Whorl, Silk, Updraft, Gyre; WebGL2: Drift, Plumage, Rainfall, Groove, Murmuration; plus Phase), per-effect tuning, cycle on track change, shortcuts and palette commands, the flash limiter (described as limiting flashing, not as photosensitivity-safe).
- **ReplayGain:** tell it plainly. Oscine said it measured ReplayGain, but nothing in the app could start a measurement and nothing reached your files. 1.2 adds the Measure control, the post-scan nudge, right-click re-measure, and the review in tag write-back.
- **Agent access:** one short paragraph. Off by default, local only, your own agent, nothing written without Apply, and what it reads goes to your agent's service.
- **Quality of life:** the Tools menu and split button, palette commands for tools and EQ presets, seek-bar hover time, the zen transport fade, the stage performance work.
- **Fixes.**

**Gating:** before publishing, check the status of W25's Windows write run, W23-15 and W24-11, and word anything unverified to match. Opus ReplayGain isn't computed; don't imply it is.

**Voice:** warm, first person, American English, no LLM tells.
