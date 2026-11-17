---
taskId: 01M7NJK8BYQK3K0PXSGP8BXCAW
title: 'Hero video — storyboard, record, integrate'
status: backlog
priority: high
labels:
  - site
  - oscine-web
  - home
  - video
workstream: W26
workstreamId: W26-9
dependsOn:
  - 01M7NJJ00M6DZE4YK8ZVHSCARD
  - 01M69F1R8NFQVNDC97DV447SN5
order: 36
created: '2026-11-17T20:18:56.508Z'
updated: '2026-11-17T20:18:56.508Z'
---
S-6 of the `oscine-site-1-2` card map. **Repo: oscine-web.** Replace the static hero shot with a 30–40 second muted, looping demo recorded through the S-5 pipeline.

**Storyboard (speed first, range second):**
1. Fly through a large library and search as you type.
2. Command palette → jump to an album → play.
3. Stage: the cover grows into a visualizer, with lyrics alongside.
4. A live theme switch repainting the app.
5. Tunedeck opening on the current track.
6. Drag the EQ curve, then switch a preset from the palette.

Check the storyboard with Michael before the final recording. Don't show a ReplayGain write.

**Integration (`HomeLanding.vue` hero):**
- `<video autoplay muted loop playsinline>` with AV1/WebM and MP4 sources, inside the existing `hero-shot` so the scroll effect (the shot rising behind the copy) still works.
- The current `library-hero` still is the poster and the **`prefers-reduced-motion` fallback**. Consider a pause control for accessibility.
- Keep the first frame light: preload the poster, and load the video so it doesn't block the largest-contentful-paint metric. Check Speed Insights afterwards.
- Update the `og` image crop if the poster changes.

**Depends on W23-15** (visualizer viewing checks on both platforms and on GPU fallback) before visualizers are featured in the hero.

**Done when:** the video plays smoothly in the preview at desktop and mobile widths, the reduced-motion fallback works, and the file size is reasonable (a few MB).
