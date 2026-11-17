---
taskId: 01M7NJJSW0YWK499V4ZE1VJYGQ
title: Learn rewrites — fix the existing articles from the audit
status: backlog
priority: high
labels:
  - site
  - oscine-web
  - learn
  - copy
workstream: W26
workstreamId: W26-7
dependsOn:
  - 01M7NJHRK74VV7AY53CYQVX9ER
order: 34
created: '2026-11-17T20:18:41.662Z'
updated: '2026-11-17T20:18:41.662Z'
---
S-3 of the `oscine-site-1-2` card map. **Repo: oscine-web**, `src/content/learn/`.

Work through the findings in the wiki page `oscine-site-1-2-learn-audit` (from S-2) and fix every existing article: wrong claims, stale wording, missing 1.1.x and 1.2 behavior.

**Scope:**
- Every **wrong** and **stale** finding is resolved, including all version numbers in the article bodies.
- Mention 1.2 additions where they belong in an existing article: the Tools menu and split button in `tools.md`, new palette commands in `quick-access.md` and `keyboard.md`, zen behavior in `getting-started.md` and `keyboard.md`, Noctalia sync in `themes.md`, sorting by year in `library.md`.
- Correct the ReplayGain lines to what 1.2 actually does, and point to the new ReplayGain material from S-4.
- Fix the shot alts in `src/data/learn-shots.ts` (the EQ band count, for example). Leave new shots for S-10 and mark where they go with `<!-- shot: key -->` placeholders.
- Respect the wiki's gating table.

**Voice:** warm, first person, American English, no LLM tells.

**Done when:** every finding from S-2 is resolved or deferred with a reason, and the Learn pages render cleanly in the preview.
