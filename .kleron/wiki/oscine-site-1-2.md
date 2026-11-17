---
title: oscine.app refresh for 1.2
created: '2026-11-17T20:17:46.893Z'
updated: '2026-11-17T20:17:46.893Z'
---
# oscine.app refresh for 1.2

Status: **direction agreed 2026-11-17**, carded as **W26**. This page is the design authority for the stream. Work lands in the `oscine-web` repo; the app facts it depends on live in this board's W23, W24 and W25.

## Why this exists

The site is frozen on 1.1. The home page has a "New in 1.1" section, "1.1" is hard-coded in about ten places, and the hero is one static screenshot that undersells how fast the app feels. The FAQ says Oscine has no AI, which 1.2's agent access makes awkward. The Learn guides have drifted from the app: zen mode is described two different ways, the EQ band count doesn't agree with itself, and the ReplayGain copy describes a feature that only worked end to end in 1.2.

1.2 itself is a **quality-of-life and polish release**. Its user-visible additions:

- **Stage visualizers (W23).** Thirteen audio-reactive effects that grow out of the cover wash and settle back into it. 2D: Bars, Halo, Trace, Whorl, Silk, Updraft, Gyre. WebGL2: Drift, Plumage, Rainfall, Groove, Murmuration. Plus Phase, the X/Y stereo scope. Per-effect tuning, cycle on track change, palette commands and shortcuts, an always-on flash limiter.
- **ReplayGain measurement (W25).** Delivers on a feature the app already claimed. Measure from Settings → Audio, the palette or a right-click. A post-scan nudge. Values go through the tag write-back review with source labels and split-album warnings.
- **Agent access (W24).** A local MCP server, off by default. Minor; see the agent access section below.
- **Smaller changes.** A Tools menu (the Tools tab is now a split button), palette commands to open tools and switch EQ presets, seek-bar hover time, and the zen transport fading when the pointer leaves.
- **Shipped in 1.1.x but never on the site.** Noctalia theme sync on Linux, and sorting the track list by year.

## Principles

1. **Features, not versions.** The home page and Features page describe what Oscine does for someone who has never used it. "Improved X" means nothing to a new user; it belongs in the changelog. Nothing on the home page should go stale when the next version ships.
2. **Show it moving.** The app's strengths are speed and range. Use video where a still undersells it.
3. **Don't claim what isn't verified.** See the gating section below.
4. **Voice.** Copy follows the site voice: warm, first person, American English, no LLM tells.

## Home page

The home page's focus stays on versatility, customization and the values in "A Better Harmony". New order:

1. **Hero.** Keep the headline and the rotating byline; more taglines are welcome. Replace the static shot with a **30–40 second muted, looping video** that keeps the current scroll effect (the shot rising behind the copy). The current still becomes the poster frame and the reduced-motion fallback. Add a small "Oscine 1.2 is out →" link to the changelog above the headline; this is the only version reference on the page. Fix the screen-reader text in `HeroByline.vue` so it matches the rotating words.
   - Storyboard, speed first and range second: fly through a large library and search as you type; palette → jump to an album → play; Stage, where the cover grows into a visualizer with lyrics; a live theme switch; Tunedeck on the current track; drag the EQ curve, then switch a preset from the palette.
2. **"If music is what drives you…": the pillars become full-width alternating rows** (text and media) instead of three small cards that tilt on hover. Each row gets a short clip or large crop and two or three proof points that link into Features.
   - **Control:** library columns and search, the tag editor and write-back review, measuring ReplayGain for even volume across the library.
   - **Elegance:** Stage visualizers, synced lyrics, zen.
   - **Personalization:** themes and the theme editor with contrast checks, per-effect visualizer tuning, EQ presets per album, artist or headphones, Noctalia sync on Linux.
3. **Tools strip** replaces "New in 1.1": four compact cards (Equalizer, CD ripping, Tag editing, ReplayGain) with no version numbers.
4. **"Dive into your tunes" widens into exploring.** Tunedeck leads, with Discover shelves and Stats as smaller crops.
5. A Better Harmony, the FAQ and the download CTA stay as they are.

## Features page

Split the single long page into **five tab routes** under a shared sticky tab bar:

| Route | Sections |
|---|---|
| `/features/library` | Browsing, columns, search, Podcasts |
| `/features/listening` | Playback (gapless, crossfade, formats), Stage and zen, Lyrics, Visualizers, Equalizer |
| `/features/explore` | Tunedeck, Curate and Discover, Stats, Scrobbling and Discord |
| `/features/tools` | Tag editing and write-back, ReplayGain, CD ripping, a short Agent access note |
| `/features/make-it-yours` | Themes and the editor, Noctalia sync, Quick access (palette, quick menu, Tools menu), shortcuts |

`/features` lands on the first tab. The old in-page anchors (`/features#equalizer` and so on) are linked from the home page and Learn articles, so they get a client-side redirect map to their new tab.

## Learn guides

Audit every article against the **1.2 code** (`oscine` on `1.2/integration`), not just the design docs, and record findings per article (wrong / stale / missing) before rewriting anything. Known problems:

- Zen mode: the Features tour and Getting Started disagree, and 1.2 changed the transport behavior again.
- EQ: the home page says twelve bands; the screenshot alt text and the capture script say six. Check the app.
- "Tools tab" needs to cover the Tools menu and the split button.
- Palette and shortcuts: the new visualizer, EQ preset, open-tool and Measure ReplayGain commands.
- ReplayGain claims in `library.md`, `tools.md` and `getting-started.md`.
- Hard-coded "1.1" and "1.0.3" references.

New articles: **Stage** (lyrics, visualizers and zen; there is no lyrics article today), **ReplayGain** (standalone or a section of the tag-editing guide), and **Agent access** (short and technical, with connection setup).

## Video capture pipeline

Record scripted flows by extending `tools/capture`, which already drives a local Oscine build over CDP. Recording the renderer avoids window-manager problems (Wayland, Hyprland, fullscreen) and gives the same output on any platform, so we can re-record each release.

**Open risk: frame pacing.** CDP screencast delivers frames at variable rates, which stutters in the visualizer and scrolling shots that matter most. The capture card spikes this first. If screencast isn't smooth enough, step frames deterministically (virtual time, or a frame-by-frame capture hook) instead.

Output: AV1/WebM with an MP4 fallback and a poster frame, a few MB for the hero. Lazy-load clips below the fold.

## Agent access and the "no AI" language

Agent access is **not a headline**. It's roughly what anyone could do by pointing an agent at the app's SQLite database; Oscine just makes it safe and reviewable. It is not "AI in the app".

- FAQ (`FaqAccordion.vue`): Oscine has no AI built in and never calls an AI service. If you want to, an optional local connection (off by default) lets your own agent work with your library.
- `Disclosure.vue`: update the passage that calls it a possible future feature.
- Wherever it's described: say that what the agent reads goes to whichever AI service you use, that this includes listening history, and that nothing it proposes reaches your files until you click Apply. Don't promise protection from prompt injection.

## Gating: claims wait on app verification

| Claim | Waits on |
|---|---|
| ReplayGain values written to files | W25's write path is held until a Windows run passes. Until then, describe measuring and review; don't demo a write in video. |
| Opus ReplayGain | Not computed yet (no Opus decode for measurement). Leave it out. |
| Visualizers on Windows or integrated GPUs | W23-15 (viewing verification). The hero can feature visualizers once that passes. |
| Agent access on Windows or with Claude Desktop in packaged builds | W24-11 (agent access verification). Until then, document the Claude Code / Linux path. |
| Flash limiter | Describe it as limiting flashing, never as "photosensitivity-safe". |

## Other cleanups

- macOS: the FAQ says "on the radar", Download says "not a target". Pick one.
- The footer nav has Features, Learn and Download commented out; Disclosure is only reachable from the FAQ.
- The home-page scroll script ignores `prefers-reduced-motion`.
- Unused components and images: `PlayerFrame.astro`, `src/data/mock-library.ts`, `tunedeck-playing.png`, `crops/themes-trio.png`.
- A failed GitHub fetch makes the Download page fall back to 1.0.3. Update the fallback in `src/data/release.ts`.
- `docs/1.0-site-release.md` no longer describes the site. Replace it with a current site spec.

## Card map (W26)

Card bodies refer to the S-numbers; the board ids are in the first column.

| Card | S | Title | Depends on |
|---|---|---|---|
| W26-1 | S-1 | Copy fixes: "no AI" wording, macOS, hard-coded versions and fallback, footer nav | — |
| W26-2 | S-2 | Learn audit against the 1.2 code | — |
| W26-7 | S-3 | Learn rewrites of the existing articles | S-2 |
| W26-8 | S-4 | New Learn articles: Stage, ReplayGain, Agent access | S-2 (soft: W24, W25 status) |
| W26-3 | S-5 | Scripted video capture in `tools/capture` (frame-pacing spike first) | — |
| W26-9 | S-6 | Hero video: storyboard, record, integrate | S-5, W23-15 |
| W26-10 | S-7 | Home pillars as full-width rows with clips | S-5 |
| W26-4 | S-8 | Home Tools strip, Explore section, remove "New in 1.1", release link | — |
| W26-5 | S-9 | Features page split into five tab routes | — |
| W26-11 | S-10 | Screenshot refresh and a current site spec | S-3, S-4, S-9 |
| W26-6 | S-11 | 1.2 release notes draft | — |

W26-1 to W26-6 are in To do and can start in parallel; the rest wait in Backlog.
