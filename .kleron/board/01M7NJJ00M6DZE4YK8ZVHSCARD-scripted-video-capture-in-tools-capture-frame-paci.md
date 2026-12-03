---
taskId: 01M7NJJ00M6DZE4YK8ZVHSCARD
title: Scripted video capture in tools/capture — frame-pacing spike first
status: done
priority: high
labels:
  - site
  - oscine-web
  - capture
  - video
  - spike-first
workstream: W26
workstreamId: W26-3
order: 32
created: '2026-11-17T20:18:15.186Z'
updated: '2026-12-03T17:40:03.262Z'
---
S-5 of the `oscine-site-1-2` card map. **Repo: oscine-web** (`tools/capture`). Extend the existing CDP screenshot pipeline (`shoot.mjs`, the fake library from `make-library.mjs`) to record **scripted flows** as video, so the hero and pillar clips can be re-recorded each release without screen recording, window chrome or Wayland/Hyprland quirks.

**Spike first: frame pacing.** CDP `Page.startScreencast` delivers frames at variable rates, which stutters in the visualizer and fast-scroll shots that matter most. Record one visualizer flow and one library-scroll flow, and judge them at 60 fps. If screencast isn't smooth enough, try deterministic stepping: CDP virtual time (`Emulation.setVirtualTimePolicy`), or an app-side hook that advances one frame and captures with `HeadlessExperimental.beginFrame` / `Page.captureScreenshot`. Write up what worked before building on it.

**Then:**
- A flow DSL or helpers for the actions the storyboard needs: scroll, type into search, open the palette, click, wait for a selector, play a track, switch theme, toggle a visualizer, drag the EQ curve.
- Each flow captures at a fixed viewport and DPR, independent of the window manager.
- Visualizers need real audio playing in the capture build. Pick a track from the fake library (or a bundled clip) whose license allows it.
- Encode with ffmpeg to AV1/WebM and H.264/MP4, plus a poster frame, into `src/assets/video/` (or `public/`, whichever suits Astro).
- `node tools/capture/record.mjs <flow>|--all`, matching `shoot.mjs`.

**Done when:** one sample flow records smoothly and reproducibly, and the approach is documented in `tools/capture/README` (or the site spec).
