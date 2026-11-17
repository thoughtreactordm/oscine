---
taskId: 01M7NJHRK74VV7AY53CYQVX9ER
title: Learn audit — every article against the 1.2 code
status: in-progress
priority: high
labels:
  - site
  - oscine-web
  - learn
  - audit
workstream: W26
workstreamId: W26-2
order: 0
created: '2026-11-17T20:18:07.589Z'
updated: '2026-11-17T20:34:05.666Z'
---
S-2 of the `oscine-site-1-2` card map. **Read-only audit; the output is a findings doc, not edits.**

Check each of the 12 articles in `oscine-web/src/content/learn/` against the **actual app code** in `oscine` on `1.2/integration`, not just the design docs. Also check the feature claims in `FeaturesTour.vue` and `HomeLanding.vue`, and the shot alts in `src/data/learn-shots.ts`.

**Output:** a wiki page `oscine-site-1-2-learn-audit` with one section per article. List every **wrong** claim (with what the code actually does and a file:line citation in `oscine`), every **stale** claim (version numbers, renamed UI), and anything **missing** that 1.2 or 1.1.x added. Prioritise each finding.

**Already known (confirm, and look for more):**
- Zen mode: the Features tour says zen hides the transport, Getting Started says it stays. In 1.2 the stage transport fades when the pointer leaves the window.
- EQ band count: the home page says twelve, `learn-shots.ts:31` and `tools/capture/shoot.mjs:78–85` say six.
- "Tools tab" vs the 1.2 Tools menu and split button.
- Palette prefixes and commands (`quick-access.md`, `keyboard.md`): the new visualizer, EQ preset, open-tool and Measure ReplayGain commands, and the visualizer shortcuts.
- ReplayGain claims in `library.md:30`, `getting-started.md:20`, `tools.md:23,43`, `tunedeck.md:22`, `podcasts.md:8`. Measurement wasn't wired up to the UI before 1.2, so check what each line actually claims.
- Discover's nine recipes (`curate.md:20`), including the 1.1 genre-roulette and era shelves.
- Things shipped in 1.1.x with no coverage: Noctalia theme sync, sorting by year.

**Gating:** note any claim that depends on W25's write path (Windows), W23-15 or W24-11. See the gating table in the wiki page.
