---
taskId: 01M7NJK1QA4SX40WZ54K78WG39
title: 'New Learn articles — Stage, ReplayGain, Agent access'
status: backlog
priority: medium
labels:
  - site
  - oscine-web
  - learn
  - copy
workstream: W26
workstreamId: W26-8
workstreamDependsOn:
  - W25
  - W24
dependsOn:
  - 01M7NJHRK74VV7AY53CYQVX9ER
order: 35
created: '2026-11-17T20:18:49.704Z'
updated: '2026-11-17T20:18:49.704Z'
---
S-4 of the `oscine-site-1-2` card map. **Repo: oscine-web**, `src/content/learn/` and the order in `LearnIndex.vue`. Write from the 1.2 code and the design wiki pages `oscine-visualizers`, `oscine-replaygain` and `oscine-mcp`.

**1. Stage** (new; there's no lyrics article today). Now Playing, synced lyrics (`.lrc`, embedded tags, LRCLIB behind the network consent setting), visualizers (all thirteen effects with a line each, 2D vs WebGL2, cycle on track change, per-effect tuning, shortcuts and palette commands, what happens without a GPU, pausing when hidden or with reduced motion, the flash limiter described as limiting flashing), and zen. Move the zen material out of `getting-started.md` if S-3 hasn't already.

**2. ReplayGain.** Standalone or as a section of the tag-editing guide; decide based on length. Measuring (Settings → Audio, the palette, right-click to re-measure), the post-scan nudge, the review in tag write-back, source labels, all-or-nothing album gain, mixed and split-album warnings, why gains can't be typed by hand. **Gating:** only describe writing to files if W25's Windows run has passed by the time this is written. Leave Opus out.

**3. Agent access.** Short and technical. Off by default, loopback only, the token, the three switches (Read, Organize, Stage corrections), what each can and can't do, the change log with Revert, smart playlists, connecting Claude Code, and the stdio bridge for Claude Desktop. Say plainly that what the agent reads, including listening history, goes to your agent's provider, and that tag text could try to mislead an agent. **Gating:** document Claude Code on Linux as verified; label Windows and packaged Claude Desktop according to W24-11's status.

**Voice:** warm, first person, American English, no LLM tells. Put `<!-- shot: key -->` placeholders where shots belong; S-10 captures them.
