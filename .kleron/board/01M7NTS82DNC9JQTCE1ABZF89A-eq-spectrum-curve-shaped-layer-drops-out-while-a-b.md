---
taskId: 01M7NTS82DNC9JQTCE1ABZF89A
title: 'EQ spectrum: curve-shaped layer drops out while a band is dragged'
status: triage
priority: low
labels:
  - equalizer
  - oscine
triageKind: bug
order: 1
created: '2026-11-17T22:42:01.418Z'
updated: '2026-11-17T22:42:01.418Z'
---
Found while recording the site's hero video (W26-9) with `tools/capture/record.mjs eq-drag` in oscine-web, against `1.2/integration`.

**What happens:** with Spectrum on in Tools → Equalizer, the yellow curve-shaped spectrum layer (`shapedSpectrumD`, `EQ_PALETTE.spectrumShaped`) disappears the moment a band drag starts. Only the grey raw layer remains, so the fill flips from olive-yellow to a pinkish brown. The yellow layer comes back about 0.3 s (20 frames at 60 fps) after the drag ends. In a 5 s clip with two drags the fill flipped four times, at frames 50 and 170 (drag starts) and 152 and 254 (20 frames after each release).

**Why it looks like a bug:** `EqualizerCurve.vue` only clears `shapedSpectrumD` when `bypassed` (`!eq.enabled`), and the EQ isn't bypassed in those frames: the curve doesn't drop to 0.45 opacity and EQ stays on. So something else empties or skips the shaped path during a drag.

**Not yet confirmed:** whether a real pointer drag in the app does the same, or only the capture's synthetic drag under the virtual clock (`tools/capture/lib/clock.js` steps rAF and timers). First step: drag a band by hand with Spectrum on and watch the fill.

**Site impact:** the hero's EQ clip is now recorded with Spectrum off (`flows.mjs` `eq-drag`). Turn it back on and re-record once this is fixed.
