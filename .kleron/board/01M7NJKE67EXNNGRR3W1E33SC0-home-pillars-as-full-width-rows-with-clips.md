---
taskId: 01M7NJKE67EXNNGRR3W1E33SC0
title: Home — pillars as full-width rows with clips
status: backlog
priority: medium
labels:
  - site
  - oscine-web
  - home
  - video
workstream: W26
workstreamId: W26-10
dependsOn:
  - 01M7NJJ00M6DZE4YK8ZVHSCARD
order: 37
created: '2026-11-17T20:19:02.469Z'
updated: '2026-11-17T20:19:02.469Z'
---
S-7 of the `oscine-site-1-2` card map. **Repo: oscine-web**, `HomeLanding.vue`, the "If music is what drives you…" section.

Replace the three small pillar cards that tilt on hover with **full-width alternating rows** (text and media). Each row gets a short looping clip (S-5 pipeline) or a large crop, plus two or three proof points that link to Features tab sections (S-9).

| Pillar | Media | Proof points |
|---|---|---|
| **Control** | Library columns and search, then the tag write-back review | Edit nearly any tag and review it before it touches your files. Measure ReplayGain on your own machine for even volume across the library. |
| **Elegance** | Stage: a visualizer growing out of the cover, then zen | Thirteen visualizers built from your cover art, synced lyrics, zen mode. |
| **Personalization** | Theme editor, then the reactive accent | Themes and an editor with contrast checks, per-effect visualizer tuning, EQ presets per album, artist or headphones, Noctalia sync on Linux. |

**Notes:**
- Keep the WCAG footnote for Personalization.
- Clips lazy-load below the fold and fall back to a still with `prefers-reduced-motion`.
- Respect the wiki's gating table (no ReplayGain write claims until W25's Windows run passes).
- Stack the rows on mobile.
- Voice: warm, first person, American English, no LLM tells. Move the copy off `v-html` if that's practical.

**Done when:** the preview looks right at desktop and mobile widths, there are no console errors, and the page weight is acceptable.
