---
title: 'Digest 2026-11-27: what changed and why'
created: '2026-11-27T21:03:03.657Z'
updated: '2026-11-27T21:03:03.657Z'
---
# Digest 2026-11-27: what changed and why

**Space:** oscine (app repo `oscine` and site repo `oscine-web`, both on the `oscine` board).

**Window.** Nothing merged in either repo during 20–27 November. The last merges in both repos landed on 16–17 November, and this is the first digest, so it covers that work instead. The only activity this week was an unmerged dependency bump in `oscine-web` (PR #10, Monday hygiene) and board status moves.

**Where the work sits.**
- App: PR #38 (W25 ReplayGain) merged into `1.2/integration` on 16 Nov. The W23-14 Phase, Tools menu, seek bar and three small fixes were committed straight to `1.2/integration` on 17 Nov. Nothing is on `main` yet.
- Site: W26-1 to W26-5 and W26-7 to W26-10 are merged locally into `oscine-web` `1.2/integration`. That branch is 32 commits ahead of `main` and has no PR open.

---

## App: ReplayGain (W25, D37)

Spec: `oscine-replaygain` (D37, R20, R21). PR #38, which folds in #37.

### 1. Measuring starts only when the operator asks (D37 Decision A)

- **Chosen:** a scan that finds untagged tracks shows a non-modal nudge ("1,204 tracks have no ReplayGain — Measure") and does nothing else. There is no automatic measure after a scan.
- **Over:** an automatic background run after a scan. The old Learn copy also described one ("can be measured in the background"), and the W26-2 audit marked that claim WRONG.
- **Why:** decoding is the most expensive thing the app does. At the 100k-track scale target, a full measurement is hours of CPU on two workers.
- **Source:** `oscine-replaygain` D37 Decision A. Commits 7e4da44 and 8d48154 (W25-1).

### 2. `readOnly` now means "never hand-edited", not "never written" (D37 Decision B, amending tag-writeback Decision F)

- **Chosen:**
  - ReplayGain stays out of the editor, and every hand-edit entry point refuses it: `tagOverrides.*` IPC and MCP `stage_tag_changes`.
  - Its rows can enter `track_tag_overrides` only from the ReplayGain staging service.
  - The split is three predicates in `src/shared/tagFields.ts`:
    - `isEditableTagField` gates hand edits.
    - `isFlushableTagField` gates writes.
    - `isShownTagField` keeps a held field visible.
- **Over:** dropping Decision F outright, or keeping it as written. As written, Decision F said the app "computes and writes it through its own path", and that path never existed.
- **Why:** the old Decision F blocked the only route by which a measured gain could reach a file. The amendment rewords it and does not reopen D7 or D28. A gain still reaches disk only through the reviewed flush.
- **Source:** `oscine-replaygain` D37 Decision B. `oscine-tag-writeback` Decision F (amended 2026-11-16 by W25-3). Commit 98404ba.

### 3. Albums are staged whole or not at all (D37 Decision C)

- **Chosen:** if any track on an album is unmeasured, failed, or has no album gain, staging skips the whole album and reports why. Singles stage only track gain and peak.
- **Why:** an album gain is correct only if every track on the album carries it.
- **Follow-on (H.2):** forced re-measure takes `albumIds`, and main expands them to every track on the album, not just the visible rows, "so Decision C still holds when the result is staged."
- **Source:** D37 Decisions C and H.2. Commits 673d220 and 9b17abf.

### 4. Partial flushes are warned about, not made atomic (R21)

- **Chosen:** if you deselect rows or one file fails, an album can end up with mixed album gains. The review warns when a selection splits an album, and the apply summary lists every album left partial.
- **Over:** an album-atomic flush.
- **Why:** an atomic album flush would need rollback across several files. The existing writer is atomic per file only (backup, hash-verify, rollback).
- **Source:** `oscine-replaygain` R21, Decision G. Commit 189ae73 (W25-6).

### 5. Opus gets `R128_*` tags, never `REPLAYGAIN_*` (D37 Decision E)

- **Chosen:**
  - The gain is written as Q7.8 relative to −23 LUFS, `round((gainDb − 5) × 256)`, through the raw `PROPERTY_ACCESS` path. The same write removes `REPLAYGAIN_*` for the scope being written. Peaks are refused.
  - The scanner reads `R128_*` back.
  - Opus is detected from the decoded codec, not the file extension, so Opus inside `.ogg` works.
- **Over:** the portable property. node-taglib-sharp would write `REPLAYGAIN_*` like any other Vorbis comment.
- **Why:**
  - RFC 7845 §5.2.1 defines `R128_*` for Opus, and other players ignore `REPLAYGAIN_*` on Opus or apply it twice.
  - Without the reader, every Opus file tagged by `rsgain` or `opusenc` would be measured again, and Oscine's own writes would never read back as `'tag'`.
  - E.1: only the written scope's `REPLAYGAIN_*` is removed, because a flush can carry one scope alone. Removing the other would delete the file's only value for it.
- **Still held:** Opus writes stay off (`OPUS_R128_WRITE_CONFIRMED = false`) until R20 is checked: does the decoder apply the Opus header output gain? OQ1 is open because the worker's `decodeAudioData` currently rejects Opus outright.
- **Source:** D37 Decision E and E.1 to E.5, R20, OQ1. Commits a2e39f0 and ecc31c0.

### 6. Staged gains are a snapshot, and re-measuring throws them away (D37 Decision F)

- **Chosen:** re-measuring a track deletes its staged ReplayGain rows in the same transaction. The diff uses tolerances of ±0.005 dB for gain and ±1e-6 for peak. H.5 adds a change notification so an open review re-reads.
- **Why:** so a review never offers a stale measurement, and so staging the same values again doesn't count as a pending change.
- **Name clash:** D37 has its own Decision F, which is not tag-writeback's Decision F from section 2.
- **Source:** D37 Decision F and H.5. Commit 673d220.

### 7. "Forced" is stored on the job (D37 Decision H)

- **Chosen:** `replaygain_jobs.forced` (migration 032). A forced item overwrites `'tag'` and `'computed'` values in the database only; files change only through the review. The context menu's "Measure ReplayGain" always forces.
- **Why:**
  - Storing it on the job means a forced job that is paused resumes under the same rule.
  - The context-menu action always forces because it "is the explicit request D37 asks for."
  - A scoped start replaces a paused job, because "only the latest job is resumable, since it is the one every surface shows."
- **Source:** D37 Decision H. Commit 9b17abf (W25-7).

## App: everything else on `1.2/integration`

### 8. The stereo tap up-mixes in a gain node, not in the splitter (W23-13 fix)

- **Chosen:** the `ChannelSplitterNode` stays `discrete`, behind a unity gain node forced to two channels with `speakers` interpretation. That node up-mixes mono to both channels and folds wider layouts down to stereo.
- **Over:** setting `channelInterpretation = 'speakers'` on the splitter itself, which is what W23-13 did.
- **Why:** a real splitter's interpretation is fixed at `discrete`, and assigning `speakers` throws `InvalidStateError`. W23-13's test fakes accepted the assignment, so the bug first showed when Phase subscribed and the stage's frame loop died.
- **Lessons kept in code:**
  - The fake splitter now throws the way the real one does.
  - The host contains a throwing subscribe or read, so a tap failure leaves Phase blank instead of freezing the stage.
- **Source:** commit 9b687ca.

### 9. Phase keeps its persistence in a ring buffer, and the tap exists only while Phase shows (W23-14)

- **Chosen:**
  - Persistence is a preallocated ring of sweeps, laid every 1/30 s and redrawn at (1 − age/life)². It is not a canvas that fades itself.
  - The engine's stereo tap is subscribed in `createInstance` and released in `disposeInstance`, so the splitter and analysers exist only while Phase is on screen.
  - Phase is dropped from `availableEffects()` when the playback surface lacks the subscribe/read pair.
- **Why:** the commit doesn't say. It fits the visualizer stream's rule against allocating per frame and its lazy-attach pattern. See "Reasons not written down" below.
- **Source:** commit e5e7ac6. Spec `oscine-visualizers`.

### 10. A Tools menu, and choosing a preset from it turns the EQ on

- **Chosen:**
  - A title-bar Tools menu, and a split Tools button in the tab row. Both are built by one builder (`toolsMenu.ts`) so they can't drift apart.
  - Choosing a preset from the menus or the palette turns the EQ on. The Equalizer pane's own selector still only loads the curve.
  - Presets live in a submenu.
  - Tools now comes before Stats, which moves Tools to Ctrl+5 and Stats to Ctrl+6.
- **Why:**
  - Turning the EQ on: otherwise choosing a preset while the EQ is off "would seem to do nothing."
  - The submenu: a long preset list would push the tools out of view.
- **Open:** the agent put these choices to you to check. Nothing in the record shows you confirmed them.
- **Source:** commits 890012a and 176f3ff. The chat "Refactoring Tools, EQs, and UI Navigation", 17 Nov.

### 11. MCP sessions end 30 s after their event stream closes

- **Chosen:** a session that held a GET event stream and then went 30 s with it closed (`MCP_STREAM_GRACE_MS`) is ended. POST-only clients keep the 10-minute idle timeout. The sweep now runs every 10 s.
- **Over:** applying the idle timeout to every session.
- **Why:** SDK clients reopen a dropped stream within a second or two, so 30 s without one means the client has gone. Before this, every short-lived agent process stayed "connected" for 10 minutes.
- **Source:** commit 072f48d. Spec `oscine-mcp`.

### 12. The settings store copies a scope at the IPC boundary

- **Chosen:** the store copies `kind` and `id` before `getOverrides`, `set` and `reset` send a scope over IPC.
- **Over:** making each caller call `toRaw`.
- **Why:** a scope read out of reactive state is a Vue proxy, and structured clone refuses proxies ("An object could not be cloned"). Fixing it in one place means no caller has to remember. This follows the "`src/shared` is the contract" rule: the boundary owns its own safety.
- **Source:** commit 23c064a.

### 13. Smaller layout calls

- **Seek bar (3175ab7):**
  - The strip now takes its own height in the footer instead of pulling 4px up into the content with a negative margin. That overhang had hidden part of a list's horizontal scrollbar and made it unclickable.
  - Hovering previews the time a click would seek to.
  - 96be2a6 brought the round handle back after the first fix made it a flat playhead.
- **Stage cluster (ffedd71):**
  - The cluster is sized from `--stage-u` (1% of the stage's measured width) instead of `vw`, so a stage narrowed by Tunedeck or half a monitor no longer squeezes the caption.
  - An empty lyrics column stands down in the visualizer layout.

## Site: oscine.app for 1.2 (W26)

Spec: `oscine-site-1-2`, with the audit `oscine-site-1-2-learn-audit`.

### 14. The site work lives on the `oscine` board, not on a board of its own

- **Chosen:** a new workstream, W26 "Site 1.2", on the app's board. Its cards are labelled `site` and `oscine-web`.
- **Over:** switching the Kleron PM root to `oscine-web`.
- **Why:** site cards depend on app cards, and dependency links only work within one board. Examples: ReplayGain copy waits on the W25 Windows run, and visualizer claims wait on W23-15. Switching roots back and forth would also split the history.
- **Source:** the chat "Planning Site Redesign for 1.2 Release Features", 17 Nov.

### 15. Features, not versions, and nothing is claimed until it's verified

- **Chosen:**
  - The home and Features pages describe what Oscine does, never "improved X".
  - The only version mention is an "Oscine X.Y is out" link above the headline, read from the live release.
  - "New in 1.1" is replaced by a Tools strip with no version in it.
  - Claims wait on gates:
    - ReplayGain is described as measuring and review only, with no write demoed, until the Windows run passes. Opus is left out.
    - Visualizer claims for Windows and integrated GPUs wait on W23-15.
    - Agent access is documented only for Claude Code on Linux until W24-11.
    - The flash limiter "limits flashing" and is never called "photosensitivity-safe".
- **Why:** "improved X" means nothing to a new user, and the home page shouldn't go stale when the next version ships. Version-specific copy belongs in the changelog.
- **Source:** `oscine-site-1-2` Principles and Gating. Commit 218b602 (W26-4).

### 16. The Learn audit's rule: an unbacked claim is cut, not softened

- **Chosen:**
  - A claim the code doesn't back is removed, including features that exist only as dead code, like a column nothing writes.
  - A planned feature becomes an app card, and the copy follows once the code lands.
- **Over:** softening a claim, or keeping it "for later".
- **Why:** the old Learn copy was a first-pass draft and is not a source of truth.
- **Examples found:**
  - Per-episode podcast position: `progress_ms` exists, but nothing calls `setProgress`.
  - A "remap the folder" command that doesn't exist.
  - An EQ "Resume" banner, which was removed with the derived-override rewrite.
  - "Theme overrides travel with a settings export": they travel as `.osctheme` files.
- **Source:** `oscine-site-1-2-learn-audit`. Commits ba25d6a (W26-7) and 434bb9b (W26-8).

### 17. Video is recorded from the app over CDP, frame by frame, as 8-bit AV1

- **Chosen:**
  - Scripted flows in `tools/capture` drive the local build over CDP.
  - Frames are captured in lockstep under a virtual clock injected into the renderer.
  - Output is AV1/WebM with an H.264/MP4 fallback and a poster. The AV1 is 8-bit 4:2:0.
- **Over:**
  - Window-manager screen recording.
  - CDP screencast resampled to 60 fps.
  - 10-bit AV1.
- **Why:**
  - Recording inside the renderer avoids Wayland, Hyprland and fullscreen problems, gives the same output on any platform, and can be re-run each release.
  - Screencast juddered when resampled to 60 fps, which shows worst in exactly the visualizer and scrolling shots.
  - Hardware AV1 decoders on Linux (Chromium and Electron with VA-API) show 10-bit streams as black. A headless check passed only because it used software decode.
- **Follow-on (88442b7):** the recorder parks the pointer outside the window and ignores real input for the whole clip. The capture window is a real window, so your mouse crossing it flipped Zen's hover state between frames.
- **Source:** `oscine-site-1-2` "Video capture pipeline". Commits e80d0bb (W26-3), 99e3b56 and 88442b7.

### 18. Agent access is described, not headlined

- **Chosen:** Agent access is not a headline feature. The FAQ says Oscine has no built-in AI and never calls an AI service itself. Wherever agent access is described, the copy says that what the agent reads goes to the user's chosen AI service, including listening history, and that nothing reaches files until Apply.
- **Why (headline):** it's roughly what anyone could do by pointing an agent at the SQLite database. Oscine makes that safe and reviewable; it isn't "AI in the app".
- **Source:** `oscine-site-1-2` "Agent access and 'no AI'".

### 19. Only one pillar clip plays at a time

- **Chosen:** one coordinator plays only the clip whose center is closest to the middle of the viewport. Pressing play on another clip hands it the turn, and a pause sticks to its clip. Clips use `preload="none"` and keep their poster under reduced motion.
- **Over:** each clip playing whenever it was on screen, which ran all three at once.
- **Source:** commits 5a75146 and 834abea (W26-10).

---

## Reasons not written down

These decisions shipped, but no spec, commit or chat says why. That's worth knowing, because each one is the kind of choice someone will want to reopen later.

- **D37 Decision D's 0.1 dB threshold.** A tagged track whose album gain differs by more than 0.1 dB is staged but deselected. The title says "never overwrite silently", but nothing says why the line is 0.1 dB rather than, say, the ±0.005 dB diff tolerance from Decision F.
- **D37 E.2: Opus peaks fail the file instead of being dropped.** The only explanation is "the way a held key does".
- **D37 Decision G.1 to G.5,** the review-surface rules, including "deselected is derived, never stored". No reasons are written.
- **Features page as five tab routes,** and **pillars as full-width rows.** The site spec states both as choices with no reason.
- **Phase's ring-buffer persistence** instead of a self-fading canvas. The commit doesn't say, though it matches the visualizer stream's no-allocation habit.

## Open items carried forward

- **ReplayGain scanner gaps.**
  - OQ2: a rescan doesn't reset `'computed'`.
  - OQ5: the next scan of an album-only file drops the measured track gain.
  - Both are on one triage card: "Scanner: reset computed ReplayGain when a file's content changes".
- **R20 and OQ1:** Opus output gain is unverified, and Opus decode currently fails in the worker.
- **The Tools-menu choices in section 10** went to you to check and haven't been confirmed.
- **Neither 1.2 branch has reached `main`.** `oscine-web` `1.2/integration` has no PR open.
