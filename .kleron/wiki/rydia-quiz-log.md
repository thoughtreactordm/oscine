---
title: Rydia quiz log
created: '2026-11-23T17:31:01.485Z'
updated: '2026-11-27T14:16:44.657Z'
---
# Rydia quiz log

Rydia's spaced-repetition record of daily questions about this codebase. Wrong answers come back the next day. Right answers double the last gap, starting at 3 days, up to 60.

Backlog rule: with four or more questions open (asked, not answered), ask the oldest again and add no new ones. Due questions go first; at most two a day.

## Entries

### Q1 — Why capture video under a virtual clock

- **Space:** oscine (oscine-web)
- **Kind:** Multiple choice
- **Question:** The site's video capture in `tools/capture` grabs frames in lockstep under a virtual clock injected into the renderer, instead of using CDP's screencast. Why?
  - A. CDP screencast can't record the window under Wayland/Hyprland or fullscreen
  - B. CDP screencast delivered frames at variable rates and juddered when resampled to 60 fps
  - C. CDP screencast output was 10-bit and showed as a black frame on hardware AV1 decoders
  - D. CDP screencast can't capture WebGL2 canvases, so the visualizers came out blank
- **Answer:** B. Screencast frame pacing was the open risk in the spec, and it stuttered in the visualizer and scrolling shots. (A is why the site records the renderer over CDP at all, not why it steps frames. C was a separate encoding bug.)
- **Source:** commit e80d0bb "Scripted video capture in tools/capture (W26-3)"; wiki `oscine-site-1-2`, "Video capture pipeline" (open risk: frame pacing)
- **Asked:** 2026-11-23; re-asked 2026-11-27 (due 2026-11-26 review)
- **Last answer:** B (2026-11-23). 2026-11-27: asked, not yet answered.
- **Result:** right (2026-11-23); review pending
- **Interval:** 3 days (next: 6 if right, 1 if wrong)
- **Due again:** set when answered

### Q2 — What breaks with 10-bit AV1

- **Space:** oscine (oscine-web)
- **Kind:** Open
- **Question:** The site's videos are encoded as 8-bit AV1 (`av01.0.12M.08`) with an H.264 fallback. What would break if they went back to 10-bit, and why didn't the earlier check catch it?
- **Answer:** On Linux, Chromium and Electron with hardware AV1 decode (VA-API) show 10-bit streams as a black frame, so the hero rendered black in real browsers. Software decode plays 10-bit fine, which is why a headless check passed.
- **Source:** commit 99e3b56 "Encode site video as 8-bit AV1 so it plays on GPU decoders"
- **Asked:** 2026-11-23; re-asked 2026-11-24, 2026-11-25 and 2026-11-27 (due after a wrong answer, still unanswered)
- **Last answer:** "Unsure, please elaborate" (2026-11-23). Explained in the thread. 2026-11-24, 2026-11-25: no answer. 2026-11-27: asked, not yet answered.
- **Result:** wrong (didn't know); pending re-ask
- **Interval:** 1 day
- **Due again:** set when answered

### Q3 — How ReplayGain goes into an Opus file

- **Space:** oscine (app)
- **Kind:** Multiple choice
- **Question:** When Oscine writes ReplayGain to an Opus file (once the R20 hold is lifted), what ends up in the file?
  - A. `REPLAYGAIN_TRACK/ALBUM_GAIN` and `_PEAK`, the same Vorbis comments an Ogg Vorbis file gets
  - B. Both `R128_*` and `REPLAYGAIN_*`, so a player that reads either convention finds a value
  - C. `R128_TRACK_GAIN` / `R128_ALBUM_GAIN` as Q7.8 integers relative to −23 LUFS, the written scope's `REPLAYGAIN_*` removed, and no peaks
  - D. `R128_*` gains plus `REPLAYGAIN_*_PEAK`, since R128 has no peak tag of its own
- **Answer:** C. RFC 7845 §5.2.1 defines `R128_*` for Opus, relative to −23 LUFS and applied on top of the header output gain. node-taglib-sharp would write `REPLAYGAIN_*` by default (A), which other Opus players ignore or apply twice, so writing both (B) is the bug, not a compatibility win. There is no Opus peak tag, so peaks are refused, not written (E.2), which rules out D. E.1 narrows the removal to the written scope only: removing the other scope would delete the file's only value for it.
- **Source:** wiki `oscine-replaygain`, D37 Decision E and "Decision E, as built" (E.1, E.2); PR #38 (W25)
- **Asked:** 2026-11-24
- **Last answer:** not yet answered (no answer in the thread as of 2026-11-27; left open, not re-asked, to keep to two a day)
- **Result:** pending
- **Interval:** none yet
- **Due again:** set when answered

### Q4 — Why the stereo tap up-mixes in a gain node

- **Space:** oscine (app)
- **Kind:** Multiple choice
- **Question:** The visualizers' stereo tap (W23-13) feeds its `ChannelSplitterNode` through a unity `GainNode` forced to two channels with `channelInterpretation = 'speakers'`, instead of setting `'speakers'` on the splitter itself. Why?
  - A. A splitter's `channelInterpretation` is pinned to `'discrete'`; assigning `'speakers'` throws `InvalidStateError`
  - B. With `'speakers'` on the splitter, mono up-mixes 3 dB down per side, so Phase's trace came out undersized
  - C. A splitter can only up-mix mono; it can't fold 5.1 down to stereo, so wider sources lost their surrounds
  - D. Setting it on the splitter would change the main playback path too, because the splitter is shared with the EQ router
- **Answer:** A. The Web Audio spec pins `ChannelSplitterNode`'s interpretation to `'discrete'`, and assigning `'speakers'` throws. W23-13's test fakes accepted the assignment, so the first real subscription (Phase, W23-14) threw while attaching and took the stage's frame loop down. The fix puts the up-mix in a gain in front, makes the fake splitter throw like the real one, and has the host's stereo feed catch a throwing subscribe/read so a tap failure leaves Phase blank instead of freezing the stage.
- **Source:** commit 9b687ca "fix(audio): up-mix the stereo tap in a gain, not the splitter" (W23-13/W23-14)
- **Asked:** 2026-11-25
- **Last answer:** not yet answered (no answer in the thread as of 2026-11-27; still open)
- **Result:** pending
- **Interval:** none yet
- **Due again:** set when answered
