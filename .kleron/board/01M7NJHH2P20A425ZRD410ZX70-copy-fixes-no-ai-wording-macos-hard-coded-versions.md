---
taskId: 01M7NJHH2P20A425ZRD410ZX70
title: 'Copy fixes — "no AI" wording, macOS, hard-coded versions, footer nav'
status: in-review
priority: high
labels:
  - site
  - oscine-web
  - copy
workstream: W26
workstreamId: W26-1
order: 0
created: '2026-11-17T20:17:59.892Z'
updated: '2026-11-17T20:34:03.572Z'
---
S-1 of the `oscine-site-1-2` card map. **Repo: oscine-web.** Quick fixes to things that are wrong today, independent of the redesign.

**Scope:**
- **"No AI" wording.** In `src/components/FaqAccordion.vue` (around :37), say that Oscine has no AI built in and never calls an AI service, and that if you want to, an optional local connection (off by default) lets your own agent work with your library. In `src/components/Disclosure.vue` (around :323), update the passage that calls agent access a possible future feature. Keep it low-key; agent access isn't a headline.
- ~~**macOS.**~~ **Done 2026-11-17, uncommitted on oscine-web `main`.** Michael decided on "on the radar" (he's considering an Apple developer account for Kleron that would cover Oscine too). `DownloadView.vue:231` now reads "There's no macOS version yet, but it's on the radar.", matching the FAQ (`FaqAccordion.vue:44`), and the note in `docs/1.0-site-release.md:118` was updated. Pick up those changes with this card's branch.
- **Hard-coded versions.** List every "1.1" and "1.0.3" (`index.astro:34`, `HomeLanding.vue`, `FeaturesTour.vue:121,151,296,386,482`, `FaqAccordion.vue:34`, and the Learn files `equalizer.md`, `cd-ripping.md`, `tools.md`, `stats.md`, `getting-started.md:56`). Remove the version wording from feature copy. Leave the home page's "New in 1.1" section for S-8 and the Learn bodies for S-3; just make sure nothing claims a feature is new.
- **Release fallback.** Update the fallback release in `src/data/release.ts:59–60` so a failed GitHub fetch doesn't offer 1.0.3.
- **Footer nav.** Restore Features, Learn and Download in `SiteFooter.vue:8–11`, and add Disclosure.
- **Hero screen-reader text.** Make the line in `HeroByline.vue:44–46` match the rotating words (it says "ad-free", which never appears on screen).
- **Reduced motion.** Make the home-page scroll script (`index.astro:92–126`) respect `prefers-reduced-motion`.

**Done when:** none of the above contradictions remain, the build passes, and the preview has been checked.
