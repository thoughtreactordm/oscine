---
taskId: 01M7NJJC450TAYQ30V58VVQA2P
title: Features page — split into five tab routes with a sticky tab bar
status: todo
priority: medium
labels:
  - site
  - oscine-web
  - features
  - routing
workstream: W26
workstreamId: W26-5
order: 30
created: '2026-11-17T20:18:27.587Z'
updated: '2026-11-17T20:18:27.587Z'
---
S-9 of the `oscine-site-1-2` card map. **Repo: oscine-web.** Split the 14-section `FeaturesTour.vue` into five pages under a shared sticky tab bar:

| Route | Sections |
|---|---|
| `/features/library` | Browsing, columns, search, Podcasts |
| `/features/listening` | Playback (gapless, crossfade, formats), Stage and zen, Lyrics, Visualizers, Equalizer |
| `/features/explore` | Tunedeck, Curate and Discover, Stats, Scrobbling and Discord |
| `/features/tools` | Tag editing and write-back, ReplayGain, CD ripping, a short Agent access note |
| `/features/make-it-yours` | Themes and the editor, Noctalia sync, Quick access (palette, quick menu, Tools menu), shortcuts |

**Scope:**
- Separate Astro routes (good for links, the back button and search indexing). Each tab is a real `<a>` link; the active tab is highlighted. Use a Nuxt UI navigation component styled as tabs.
- `/features` redirects to or renders `/features/library`.
- **Anchor redirect map:** old links like `/features#equalizer` (from the home page, Learn articles and outside sites) resolve to the right tab and section with a small client-side script on `/features`.
- Split `FeaturesTour.vue` into a section per component so the tab pages compose them.
- Remove every "New in 1.1" / "As of 1.1" / "With 1.1" badge.
- Add placeholder sections for **Visualizers**, **ReplayGain**, **Noctalia sync** and **Agent access**, with copy only for now. S-10 fills in the shots. Respect the wiki's gating table.
- Update the header nav link and any `/features` links on the site.

**Done when:** all five routes render, every old anchor redirects correctly, the tab bar works on mobile, and the preview is clean.
