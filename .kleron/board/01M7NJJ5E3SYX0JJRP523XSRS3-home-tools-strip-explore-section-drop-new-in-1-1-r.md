---
taskId: 01M7NJJ5E3SYX0JJRP523XSRS3
title: 'Home — Tools strip, Explore section, drop "New in 1.1", release link'
status: done
priority: medium
labels:
  - site
  - oscine-web
  - home
workstream: W26
workstreamId: W26-4
order: 33
created: '2026-11-17T20:18:20.737Z'
updated: '2026-12-03T17:40:04.235Z'
---
S-8 of the `oscine-site-1-2` card map. **Repo: oscine-web**, `src/components/HomeLanding.vue` and `src/pages/index.astro`.

**Scope:**
- **Remove the "New in 1.1" section** (`#new-in-1-1`) and its `newInRelease` data. The home page should have no per-release section.
- **Add a Tools strip:** four compact cards (Equalizer, CD ripping, Tag editing, ReplayGain), no version numbers, each linking to its section on the Features page (use the new tab routes from S-9 if it has landed, otherwise the current anchors). ReplayGain copy describes measuring on your own machine and reviewing before anything is written; don't claim file writes until W25's Windows run passes (see the wiki gating table).
- **Widen "Dive into your tunes" into exploring:** Tunedeck stays the lead shot, with Discover shelves and Stats as smaller crops beside or below it.
- **Release link:** a small "Oscine 1.2 is out →" link to `/changelog` above the hero headline, driven by the live release data (`src/data/release.ts`) so it never goes stale. This is the only version reference on the page.
- Update the `index.astro` meta description so it doesn't mention 1.1.
- Update the blooms and slots to match the shots each section now uses.

**Out of scope:** the pillar rows (S-7) and the hero video (S-6).

**Done when:** the preview matches at mobile and desktop widths, there are no console errors, and the copy follows the site voice.
