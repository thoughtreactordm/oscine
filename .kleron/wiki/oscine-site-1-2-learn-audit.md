---
title: Learn audit against the 1.2 code (W26-2)
created: '2026-11-17T20:46:06.780Z'
updated: '2026-12-03T17:32:32.527Z'
---
# Learn audit against the 1.2 code (W26-2)

S-2 of [[oscine-site-1-2]]. Read-only audit; S-3 (W26-7) and S-4 (W26-8) do the rewrites from this.

**Baseline (first pass, 2026-11-17).** App: `oscine` on `1.2/integration` @ `9ab6944` (`1.2.0-beta.1`). Site: `oscine-web` working tree on `copy-fixes-s1`.
**Verification pass (2026-12-03).** App: `oscine` on `1.2/integration` @ `354bb97` (app source unchanged since `9ab6944`; only `.kleron/` metadata changed). Site: `oscine-web` on `1.2/integration` @ `a308c8e` (post W26-1, W26-4, W26-5, W26-7, W26-8, W26-9, W26-10). All `file:line` citations are in `oscine/` unless prefixed `web:`.

## Rule for the rewrite (decided 2026-11-17)

The existing Learn copy was a first-pass draft; the second pass only added screenshots. It isn't a source of truth. **Any claim that working code doesn't back gets removed, not softened or kept "for later".** This includes code that exists but isn't wired up (dead stores, columns nothing writes). If a feature is meant to ship, that's an app card, and the copy follows once the code lands. Anything marked UNVERIFIED stays out until someone verifies it.

**Priority.** **P1**: wrong in a way a reader will trip over, or a headline 1.2 feature that's missing. **P2**: wrong or stale detail, or a missing feature that's worth a sentence. **P3**: label nits and nice-to-haves.

**Tags.** REMOVE = no working code backs it, so cut it. WRONG = the code does something else, so rewrite to match. STALE = was true, or half-true, before 1.2. MISSING = shipped but not covered. Lines marked **⛔ gated** depend on a row in the gating table.

---

## Verification pass (2026-12-03) — current state on `1.2/integration`

### What passed

- **Original 12 Learn articles (W26-7):** every P1, P2, and P3 finding from the 2026-11-17 audit was fixed (`getting-started.md`, `keyboard.md`, `quick-access.md`, `library.md`, `tools.md`, `podcasts.md`, `cd-ripping.md`, `equalizer.md`, `themes.md`, `stats.md`, `curate.md`, `tunedeck.md`). One shortcut collision in `equalizer.md` remains (below).
- **New `stage.md` (W26-8):** verified clean against code. Effect count and tiers (5 2D: Bars, Halo, Gyre, Silk, Phase; 8 WebGL2: Trace, Whorl, Updraft, Drift, Plumage, Rainfall, Groove, Murmuration — `src/renderer/visualizer/registry.ts:21-85` and `effects/*.ts`), Bars and Murmuration tuning labels (`effects/bars.ts:42-45`, `effects/murmurationModel.ts:186-193`), lyrics source labels (`StageView.vue:436-445`) and **Jump to current** (`LyricsPane.vue:487`), 3 s pause hold (`stageTransition.ts:57`), `MAX_CONTEXT_LOSSES = 2` (`glAvailability.ts:27`), reduced motion (`StageView.vue:128-132`), flash limiter (`flashGuard.ts:68-69`, never claims "photosensitivity-safe"), and Zen fading transport all match. *(Note: `oscine-site-1-2` wiki still lists the old pre-W23-16 2D/WebGL split; `stage.md` has the right 5/8 split.)*
- **New `replaygain.md` (W26-8):** verified clean against code. Setting labels and ranges (`src/shared/settings/audio.ts:143-220`), all four measure entry points including right-click tracks/albums (`replayGainMenu.ts:46`, `LibraryView.vue:155,225`, `Sources.vue:302`), album gain finalization across tagged + measured tracks (`jobStore.ts:323-378`), whole-album staging and > 0.1 dB rule (`staging.ts:44-56,168-201`), `Read-only` group (`tagFields.ts:47`), W25 write hold (`tagFields.ts:257-288`, `TagWritebackReview.vue:400`), and Opus omitted.
- **`learn-shots.ts`:** `:26` Zen alt text is fixed (`"Fullscreen Now Playing with the title bar and tabs gone and play controls on the stage."`). `:25` and `:41` waveform ribbon alts match the default **Waveform ribbon on the Now Playing view** (`interface.ts:414-418`, `StageView.vue:818-825`).

### Remaining issues in Learn articles

- **`web:src/content/learn/agent-access.md`**
  - **P2 WRONG** `:44`: "**Recent agent changes**, under the switches, lists every batch of changes an agent has made..." `AgentAccessPanel` (which renders `<AgentChangesets />` / **Recent agent changes**) sits in the leading slot **above** the settings rows (`src/renderer/panels/settings/SettingsPane.vue:342-375`; `src/renderer/panels/settings/AgentAccessPanel.vue:172,320` — line 172 literally reads `Turn on “Allow AI agents” below to start it.`). Change to "above the switches" or "at the bottom of the server panel".
  - **P3 WRONG** `:38`: "Only your **Write** button does that." The button is **Write N tracks** (`src/renderer/panels/tools/TagWritebackReview.vue:226`), matching `tools.md:31`.
  - *(Everything else in `agent-access.md` verified clean: `127.0.0.1:47318/mcp`, all three capability switches default on in `src/shared/settings/mcp.ts:34-39`, two-press Regenerate confirm, safeStorage token, bridge env vars and snippets in `src/shared/agentAccess.ts:117-185`, Smart playlist labels in `SmartPlaylistHeader.vue:91-197`, `refresh_smart_playlists` prompt, and W24-11 gating.)*
- **`web:src/content/learn/equalizer.md`**
  - **P2 WRONG (app shortcut collision)** `:20`: "`Ctrl+Z` / `Ctrl+Shift+Z` work too." `EqualizerTool.vue:96-108,121` binds `Ctrl+Shift+Z` (and `Ctrl+Y`) for redo on `window` without stopping propagation, while `useGlobalShortcuts.ts:132-148` is already registered on `window` mapping `Ctrl+Shift+Z` to **Toggle Zen mode** (`globalShortcuts.ts:226-237`). Pressing `Ctrl+Shift+Z` in the Equalizer toggles fullscreen Zen mode **and** calls `eq.redo()`. Until the app resolves the collision, `Ctrl+Y` is the clean redo key; don't send readers into Zen mode.
- **`web:src/content/learn/stage.md`**
  - **P3 MISSING**: Doesn't mention the default **Waveform ribbon on the Now Playing view** (`src/shared/settings/interface.ts:414-418`, `src/renderer/views/StageView.vue:818-825`), which sits on the Stage until a visualizer takes over and is referenced in `StageSection.vue` and `learn-shots.ts`.

### Remaining issues in Features sections (`web:src/components/features/*.vue`)

W26-5 split `FeaturesTour.vue` into per-section components, carrying over several unfixed 2026-11-17 audit findings and adding a few new mismatches:

- **`StageSection.vue`**
  - **P1 WRONG** `:25`: "Zen mode drops the title bar, the tabs, and the transport controls and goes fullscreen." Unresolved from Nov 17 — the stage transport stays in Zen mode and fades when the pointer leaves the window (`StageView.vue:480-508,1263-1266`).
- **`CurateDiscoverSection.vue`**
  - **P1 WRONG** `:29`: "using nine recipes." Unresolved from Nov 17 — there are **ten** (`src/shared/discover.ts:26-37`, `src/main/library/discover/recipes/genreRoulette.ts:53`).
  - **P2 WRONG** `:20`: "with My Favorites pinned to the top." **Discover** is first and **My Favorites** is second (`src/renderer/panels/PlaylistRail.vue:306-344`).
- **`ReplayGainSection.vue`**
  - **P1 WRONG ⛔ W25** `:24-25`: "Measured values wait in the Tools tab with the rest of your staged tag changes, next to whatever each file has now and labeled with where each number came from." Two issues: (1) measured values don't enter Tag write-back automatically — the user clicks **Stage measured ReplayGain** (`TagWritebackReview.vue:291-293`); (2) while all four RG fields are `held()` (`src/shared/tagFields.ts:257-288`), staged ReplayGain values do **not** appear in the review table next to file values (`TagWritebackReview.vue:400`: `"ReplayGain writes are on hold for now. Staged values are kept and join this review once the hold lifts."`). The **Source** label lives in Track Info and Tunedeck → Track (`signalReadout.ts:317-320`).
- **`ScrobblingSection.vue`**
  - **P2 WRONG** `:27-28`: "with the album art and a status line you can word however you like." Unresolved from Nov 17 — **Show album art** is off by default and requires **Allow online lookups**, and the status line is a token template capped at 128 characters (`src/shared/settings/discord.ts:43,150-158,176-181`).
- **`TagEditingSection.vue`**
  - **P2 WRONG** `:26`: "look over every change side by side." Cells stack the new value on top with the old value struck through underneath (`TagWritebackReview.vue:543-554`). Also `:25` names only "the Tools tab", omitting the Tools menu / split button.
- **`AgentAccessSection.vue`**
  - **P2 WRONG** `:23`: "nothing reaches your files until you click Apply." The button is **Write N tracks** (`TagWritebackReview.vue:226`), not **Apply**.
- **`NoctaliaSection.vue`**
  - **P2 WRONG** `:11-12`: "Pick Noctalia as the color source in the theme settings and Oscine sets itself up inside Noctalia." Picking **Noctalia desktop** opens the **Noctalia sync** modal when setup is needed, where the user clicks **Set up Noctalia** (`src/renderer/panels/settings/theme/ColorSourceControl.vue:76-85,127-170`); switching the dropdown does not silently install the template on its own.
- **`EqualizerSection.vue`**
  - **P3 WRONG** `:22-23`: "A live spectrum runs behind the curve." Unresolved from Nov 17 — **Spectrum** is an opt-in toggle, off by default (`EqualizerTool.vue:35-36,365-372`). Also `:20` omits the Tools menu / split button and palette switching.
- **`LibrarySection.vue`**
  - **P3 MISSING** `:30-31`: doesn't mention sorting by **Year** (1.1.x) or that only a subset of columns sort.
- **`QuickAccessSection.vue`**
  - **P3 MISSING** `:24-39`: omits the 1.2 palette commands (tools, EQ presets, visualizers, ReplayGain) and the Tools split-button chevron.
- **`StatsSection.vue`**
  - **P3 STALE** `:20-21`: "over whatever time range you pick" (five fixed presets, no custom range — `listeningRange.ts:57-72`), and omits **Top genres** (`StatsView.vue:56-76`).

### Remaining issues on Home, Download, Disclosure, and FAQ

- **`web:src/components/HomeLanding.vue`**
  - **P1 WRONG** `:66`: "Pick the columns you want, sort by any of them, and search the whole library as you type." Same bug that was fixed in `library.md:24` — only `#`, title, artist, album, year, time, plays, and last played sort (`src/shared/library.ts:187-196`); format, sample rate, bit depth, size, tags, album artist, and disc do not.
  - **P2 GATED ⛔ W25** `:169`: "You review the values before anything is written to your files." Even though the file comment at `:139-140` notes the W25 hold, this card copy still implies writing ReplayGain to files works today.
  - *(Note: `:92` "colored from the cover art when Reactive color is on" is backed by `src/renderer/visualizer/palette.ts:19-21`, though cover-based effects like Drift/Plumage/Rainfall/Groove/Murmuration/Halo also sample the cover directly regardless of Reactive color.)*
- **`web:src/components/DownloadView.vue`**
  - **P1 WRONG** `:219`: "Oscine 1.0.3 and later can update itself." Self-update really works from **1.1.3** (`src/main/update/driver.ts:9-10`; fixed in `getting-started.md:61`, missed here).
  - **P2 STALE** `:221-222`: "download the new version and install it when you restart." `autoDownload` and `autoInstallOnAppQuit` are both `false` (`src/main/update/service.ts:97-99`); the flow is **Check for updates** → **Download update** → **Restart to install** (`AppUpdates.vue:145-166`; fixed in `getting-started.md:59`, missed here).
- **`web:src/components/Disclosure.vue`**
  - **P2 STALE** `:323-324`: "The extent to which Oscine could interface with an LLM would a opt-in only, MCP server that could be used..." Still describes Agent access as a possible future feature (plus typo "would a"). Flagged in `oscine-site-1-2` for W26-1, not yet updated.
- **`web:src/components/FaqAccordion.vue`**
  - **P3 STALE** `:34`: "open Rip CD in the Tools tab" — still works; can also mention the Tools menu.

### Gating status as of 2026-12-03

All gates from 2026-11-17 remain **open**:
- **W25 write path**: all four ReplayGain fields are still `held()` (`src/shared/tagFields.ts:257-288`); W25-1..7 are `in-review`.
- **Opus ReplayGain**: not measured yet; `OPUS_R128_WRITE_CONFIRMED = false`.
- **W23-15** (Windows / iGPU visualizer viewing verification): `in-review`.
- **W24-11** (Windows / Claude Desktop packaged agent access verification): `todo`.

### New app-side issue found (not site work)

- **Equalizer `Ctrl+Shift+Z` collides with Zen mode:** `EqualizerTool.vue:96-108,121` registers a `window` `keydown` listener for `Ctrl+Shift+Z` (redo) without stopping propagation, after `useGlobalShortcuts.ts:132-148` has already bound `Ctrl+Shift+Z` to `zen.toggle()` (`globalShortcuts.ts:226-237`). Pressing `Ctrl+Shift+Z` in the Equalizer throws the user into fullscreen Zen mode while also redoing the curve.

---

## First-pass audit archive (2026-11-17, pre-W26-7/W26-8)

### Known issues: resolved

| Known issue | Verdict |
|---|---|
| Zen transport | Neither version is right. In Zen the title bar, tabs and player bar go away and the **stage transport stays**. It fades (opacity only) when the pointer leaves the window, returns when the pointer comes back, and stays while a control in it has keyboard focus. This is Zen only; the merged Now Playing view keeps its transport. `src/renderer/views/StageView.vue:480-508`, `:1263-1266`. |
| EQ bands: twelve or six | **Both are true; they describe different things.** `EQUALIZER_BAND_LIMIT = 12` (`src/shared/audio/equalizer.ts:60-61`). The default curve has **zero** bands and there are no built-in presets (`equalizer.ts:87-91`, `src/shared/settings/audio.ts:289-293`). The six comes from the curve `shoot.mjs:78-85` stages for the screenshot. Home copy should say "up to twelve bands". The alt text is accurate, but its "live spectrum" is the **Spectrum** toggle, which is off by default. |
| Tools tab vs. menu | The Tools tab is now a **split button**. The icon opens the tab; the chevron opens the same list as the title-bar **Tools** menu: Tag write-back, Rip CD, Equalizer, then **Equalizer on** and an **Equalizer preset** submenu (`src/renderer/shell/ShellTabs.vue:49-53`, `:95-126`; `src/renderer/shell/toolsMenu.ts:37-76`). "Tools → Rip CD" still works as a path. |
| Palette and shortcuts | None of the 1.2 commands or visualizer chords appear in Learn. The full lists are in the appendix. |
| ReplayGain | Every existing line describes **playback levelling from stored gain**, and that's accurate. Nothing describes **measuring**, which is new in 1.2. `library.md:32` overstates it as automatic background measurement. Details are in the article sections and the appendix. |
| Discover: nine recipes | **Ten** recipes. The tenth is **Tonight's crate: {genre}** (`genre-roulette`). **There is no era or decade shelf in the code** (`src/shared/discover.ts:26-37`; there's no `recipes/era.ts`, only a board note). Drop "era shelves" from the plan. |
| Noctalia, sort by year | Both shipped and neither is covered. Noctalia is Settings → Theme → **Color source** → **Noctalia desktop** on Linux only (`src/shared/settings/theme.ts:135-149`). Year is a hidden-by-default column that can sort (`src/shared/library.ts:183-196`, `src/renderer/panels/columnLayout.ts:136-142`). |

---

## getting-started.md

- **P1 WRONG** `:44`: "just the Stage, with the transport on it." The transport is there, but in Zen it fades when the pointer leaves the window (see the Zen row above). Say so.
- **P1 WRONG** `:56`: "In-app updates arrived in 1.0.3." Destructuring `autoUpdater` from 1.0.2 through 1.1.2 left packaged installs unable to self-update (`src/main/update/driver.ts:9-10`). Self-update really works from **1.1.3**. Either say "1.1.3 or later" or drop the version.
- **P2 STALE** `:54`: "Oscine downloads the new version and installs it when you restart." `autoDownload` and `autoInstallOnAppQuit` are both false (`src/main/update/service.ts:97-99`). The flow is **Check for updates** → **Download update** → **Restart to install** (`src/renderer/panels/settings/AppUpdates.vue:145-166`). Quitting on your own doesn't install.
- **P2 WRONG** `:21`: the "Online lookups" step. The step is titled **Online & sharing**. It covers artist info, album art, the podcast catalog, and **Discord presence**, a separate switch that's off by default (`src/renderer/onboarding/steps.ts:99-111`). Lyrics and CD lookups are gated by the same toggle but aren't what the step lists.
- **P2 STALE** `:36`: "The Library tab is artist, album, and song." The sidebar is **Genres & tags**, **Artists**, **Albums** and a folder picker; the body is the song list (`src/renderer/panels/Sources.vue:447,491,543`).
- **P3 OK, wording** `:20`: "level volume across tracks with ReplayGain." Correct. The step is **Volume levelling**: Off / Per track (default) / Per album. It applies stored gain and doesn't measure (`steps.ts:89-96`, `src/shared/settings/audio.ts:140-157`). Add a pointer to measuring once the ReplayGain article exists.
- **P3 STALE** `:26`: re-running setup is **Run setup again** in the Settings → Library header, or the palette's **Run first-run setup again** (`src/renderer/panels/settings/SettingsPane.vue:259-261`, `src/renderer/shell/onboardingCommands.ts:29`).
- **P3 MISSING**: seek-bar hover time (`src/renderer/panels/transport/SeekBar.vue:33-56`), the Year column, and Noctalia as a look option on Linux.
- UNVERIFIED, so keep it out: Esc leaving Zen. There's no Esc → `zen.exit()` binding. Zen exits when fullscreen ends (`src/renderer/stores/zen.ts:54-64`), so Esc works only if the OS ends fullscreen on Esc. Don't claim it unless it's tested on Windows and Hyprland.

## keyboard.md

- **P1 MISSING** `:36-42`: visualizer chords. **Ctrl+Shift+V** shows or hides the visualizer (stage only). **Ctrl+Shift+← / →** go to the previous or next effect, only while one is showing (`src/renderer/shell/globalShortcuts.ts:245-270`, `useGlobalShortcuts.ts:113-126`). ⛔ W23-15 for any visual demo.
- **P2 STALE** `:38`: "Ctrl+1–Ctrl+6." There are seven tabs (Library, Curate, Podcasts, Now Playing, Tools, Stats, Settings; `src/renderer/shell/routes.ts:71-151`), so **Ctrl+7** opens Settings. ⚠ **App bug:** the in-app shortcut sheet still prints `1 – 6` (`globalShortcuts.ts:184`).
- **P2 WRONG** `:8`: "About → Keyboard shortcuts." **Keyboard shortcuts** is its own item in the **Help** menu, next to **About Oscine** (`src/renderer/panels/AppTitleBar.vue:349-374`).
- **P2 STALE** `:32`: "Space stands down while you're typing." **Every** shortcut stands down in a text field, including Ctrl+K. Space also stands down when a button or link has focus (`globalShortcuts.ts:45-57`, `:281-282`).
- **P3 MISSING**: Ctrl+Shift+Z also toggles Zen, not only F11. ⚠ The in-app sheet shows only F11 (`globalShortcuts.ts:226-237`). Media keys also cover stop, seek, and seek-to, with a 10 s default step (`mediaSession.ts:36-45,463-485`). Esc in the song list clears the selection (`src/renderer/panels/TrackList.vue:762-766`).

## quick-access.md

- **P1 MISSING** `:12-19`: the 1.2 `>` commands. **Open Tag write-back / Open Rip CD / Open Equalizer**, **Turn equalizer on/off**, **Equalizer: {preset}** for each saved preset, **Toggle visualizer**, **Next visualizer**, **Previous visualizer**, **Visualizer: {effect}**, **Measure missing ReplayGain**, and **Run first-run setup again**. The full list is in the appendix.
- **P2 WRONG** `:23`: "Play, queue, and download fire and close." Album, artist and track hits **play now**; they don't queue. A show hit downloads the latest episode and opens the show. A playlist hit opens Curate (`src/renderer/shell/paletteActivation.ts:81-104`). **Clear queue** is a `>` command, not a hit verb.
- **P2 STALE** `:23`: "Simple settings toggle in place." Toggles flip; selects **cycle to the next option**. Both close the palette. Number, slider, path and text settings jump to the row in Settings (`settingsCommands.ts:44-50,93-119`).
- **P2 MISSING**: the Tools menu and split button belong in this "get anywhere fast" article.
- **P3**: it points to keyboard.md for the full set, so it inherits that article's gaps.
- OK: the four prefixes `>` `@` `#` `/` (`src/renderer/shell/paletteMode.ts:16-21`), the title-bar search box toggle, and the Quick Menu contents.

## library.md

- **P1 WRONG** `:32`: "untagged tracks can be measured in the background." Nothing is measured automatically. Measuring starts only from **Measure ReplayGain** (Settings → Audio), the palette's **Measure missing ReplayGain**, right-click **Measure ReplayGain**, or the **Measure** button on the post-scan toast "N tracks have no ReplayGain" (`src/renderer/replaygain/measureModel.ts:182-192`, `src/renderer/shell/useReplayGainNudge.ts:50-68`). The job decodes in the background, writes **only the database**, and doesn't touch files (`MeasureReplayGain.vue:127-129`). The first half of the line ("applied when tags exist") is correct.
- **P1 REMOVE** `:14`: "remap the folder, and the library still makes sense." There's no relocate or remap command. Folders can only be added, removed and rescanned (`src/shared/ipc.ts:240,254`; `src/renderer/panels/AppTitleBar.vue:144-164`). Cut the claim; don't describe a remove-and-re-add workaround.
- **P2 WRONG** `:24`: "any of them sorts." Sortable columns are #, title, artist, album, **year**, time, plays, and last played (`src/shared/library.ts:187-196`). Format, sample rate, bit depth, size, tags, album artist and disc don't sort. Name Year here (1.1.x).
- **P2 MISSING** `:20`: search is a trigram match on title, artist and album. Words under three characters are dropped, and the box says "Enter at least 3 characters in one word to search." (`src/renderer/stores/browse.ts:231-233`, `src/main/library/store.ts:2657-2668`).
- **P3** `:26`: album group headers appear only while the list is sorted by album. The settings are **Group tracks by album** and **Album header artwork** (`src/shared/settings/interface.ts:258-286`, `src/renderer/views/LibraryView.vue:306`).

## tools.md

- **P1 MISSING**: ReplayGain measurement and staging. The review has **Stage measured ReplayGain**. Track Info gains a **Source** row ("from file", "measured — staged", "measured — not in file"). The review shows split-album warnings and a **Differs** flag at more than 0.1 dB (`src/renderer/panels/tools/TagWritebackReview.vue:200-209,286-294,469-477`; `src/renderer/panels/tunedeck/signalReadout.ts:317-320`). ⛔ **W25 Windows**: all four RG fields are still `held()` (`src/shared/tagFields.ts:257-288`), so staged gains aren't written and the review says writes are on hold. Describe measuring and review only.
- **P2 STALE** `:43`: ReplayGain "survive[s] a write untouched." That's true only while the hold is in place. Once W25 lifts it, ticked staged gains **are** written. Rewrite with the W25 gate in mind.
- **P2 STALE** `:23`: "ReplayGain values are shown too, but they're read-only." Hand edits are still refused (`tagFields.ts:320-328`), but add the Source row and point to measuring.
- **P2 WRONG** `:27`: the old value isn't shown "struck through with the new value beside it". The **new value is on top**, with the old one struck through underneath (`TagWritebackReview.vue:543-554`).
- **P3 WRONG** `:29`: the button is **Write N tracks**, not **Write** (`TagWritebackReview.vue:226`).
- **P3 WRONG** `:16`: the field is **Remixed by**, not "remixer" (`src/shared/tagFields.ts:209`).
- **P3 STALE** `:8,:27`: "the Tools tab." Mention the split button and the Tools menu.
- **P3**: write formats also cover `.oga` (Vorbis) and `.mp4` (AAC). Multiple genres are written as one `; `-joined value (`src/main/library/writeback/writer.ts:80-86,144-154`).

## podcasts.md

- **P1 REMOVE** `:24`: "Played position is remembered per episode." The `progress_ms` column and `PodcastStore.setProgress` exist (`src/main/podcasts/store.ts:420-421`), but **nothing calls them**: there's no IPC and no resume seek. Only played/unplayed works. Cut the sentence.
- **P2 MISSING** `:14`: **Import OPML** in Discover (`src/renderer/panels/PodcastDiscoverPane.vue:256-269`). **Allow online lookups** gates only the Apple catalog. Feed refresh doesn't check it (`src/main/podcasts/service.ts:820-828`), which matters for the privacy wording.
- **P2 MISSING** `:18`: rows also have **Mark played / Mark unplayed** and remove-download (`src/renderer/panels/PodcastShowPane.vue:249-259`). Playback is from the downloaded file, not a stream.
- **P3 OK** `:8`: the ReplayGain line holds. Episodes carry no gain (`src/renderer/playback/episodeTrack.ts:29-46`). Auto-refresh happens at most every 15 minutes, keep-last defaults to 3 (range 1–50), and hand downloads are excluded from pruning.

## cd-ripping.md

- **P3 STALE** `:7`: "Tools → Rip CD." This still works; mention the split button and menu. Windows and Linux only, FLAC only: OK.
- **P3 WRONG** `:18`: **Include every track** is the header checkbox's accessible name, not a visible label (`src/renderer/panels/tools/DiscTrackTable.vue:95-99`).
- **P3 WRONG** `:22`: the button reads **Choose…** or **Replace…**; "Choose album art" is its accessible name (`src/renderer/panels/tools/CdRipPane.vue:236-244`).
- **P3 WRONG** `:36`: "Cancel stops it almost right away." Cancel is checked between reads of up to 450 sectors, roughly 6 s of audio (`src/main/cdrip/service.ts:48-49,387-390`). "Within a few seconds" is accurate.
- **P3** `:38`: **Verify CD rips** reads twice and compares SHA-256. On a mismatch the file is still kept and flagged (`service.ts:619-668`). It's an advanced Library setting that doubles rip time.
- No AccurateRip or drive-offset claims; good, because neither exists.

## equalizer.md

- **P1 REMOVE** `:37`: "Oscine pauses the assignment… and a banner lets you **Resume** it." There's no suspend and no Resume (`src/renderer/playback/eqAssignmentBinding.ts:11-16`). Cut it. What actually happens: with **Edit override** off, edits go to the global curve while the assignment keeps masking playback (`src/renderer/stores/equalizerState.ts:160-166`).
- **P2 STALE** `:35`: "switches in whenever you play music from there." One assignment wins, most specific first: album, then artist, then playlist. Playlist means the playlist that's **playing**, not playlists that contain the track. No per-track, per-genre or per-output-device assignment (`src/renderer/playback/eqAssignment.ts:10-13`, `src/shared/settings/audio.ts:321-348`).
- **P2 MISSING** `:8`: Tools menu **Equalizer on** and **Equalizer preset**, plus the palette's **Turn equalizer on/off** and **Equalizer: {preset}** (`toolsMenu.ts:61-73`, `toolCommands.ts:39-73`). This is a 1.2 headline for the EQ.
- **P3 MISSING** `:14`: Alt-click bypasses a band and Shift-drag changes Q. Gain doesn't apply to low-pass, high-pass or notch, which show `n/a` (`src/renderer/panels/tools/EqualizerCurve.vue:183-207`).
- **P3 MISSING** `:26,:31`: the preset menu has **Save**. Import is Equalizer APO/AutoEq `ParametricEQ.txt` only, with filters past 12 dropped. There's no export (`src/shared/audio/parametricEq.ts:4-29`).
- Facts for the rewrite: up to 12 bands; Peak, Low shelf, High shelf, Low-pass, High-pass and Notch; 20 Hz–20 kHz, ±24 dB, Q 0.1–18; preamp slider −24 to +12 dB; graph ±12 or ±24 dB; **EQ on/off** defaults to off; 736 bundled oratory1990 headphone profiles (`src/shared/audio/equalizer.ts:26,60-80`, `deviceEqLibrary.generated.ts`).

## themes.md

- **P1 WRONG** `:30`: "Overrides travel with a settings export… Shareable theme files are not supported yet." Theme keys are `portable: false` and are **left out** of settings profiles. Themes travel as `.osctheme` files via **Export theme…** and **Import theme…** in Settings → Theme (`src/shared/settings/theme.ts:84-85`, `src/renderer/panels/settings/theme/ThemeActions.vue:109-122`).
- **P1 MISSING** `:12`: Noctalia sync (1.1.x). On Linux, **Color source** is **Oscine theme** or **Noctalia desktop**, with **Set up Noctalia**. Noctalia supplies surfaces, text and supporting colors; the accent stays with the theme, or with the cover when **Reactive color** is on (`theme.ts:135-149`, `src/shared/theme/noctalia.ts:103-112`, `ColorSourceControl.vue:33-41,149-174`).
- **P3 STALE** `:12`: the control is **Mode** with **Match system / Light / Dark** (`theme.ts:87-97`).
- **P3 MISSING** `:24`: the editor also has **Accents** and **Motion** groups. Contrast warnings appear on the row but don't block saving (`src/shared/theme/tokens.ts:38-59`, `TokenEditorRow.vue:186-189`).

## stats.md

- **P2 WRONG** `:12`: "half the track or four minutes, whichever comes first." That rule applies only to tracks **over 30 s**; shorter tracks never count. Paused time and seeks over 2 s aren't credited (`src/renderer/playback/listenAccumulator.ts:27-41,163,181`).
- **P2 REMOVE** `:24`: "nothing is dropped." Plays made while a target is **disconnected** are never queued, and plays the service refuses are deleted (`src/main/listens/store.ts:204-207`, `src/main/scrobble/drain.ts:278-290`). Keep only what's backed: plays made while connected but offline wait and retry (`drain.ts:217-243`).
- **P2 WRONG** `:22`: the payload. ListenBrainz doesn't send album artist. Last.fm sends it only when it differs from the track artist (`src/main/scrobble/lastfm/scrobbles.ts:107-147`, `src/main/scrobble/listenbrainz/listens.ts:51-68`).
- **P2 MISSING** `:8`: **Top genres**, the **Listening over time** chart, the headline tiles, and **By plays / By time** sorting (`src/renderer/views/StatsView.vue:56-76,218-237`).
- **P3 REMOVE** `:3`: "for any range you ask." There's no custom range, only five presets: 7 days, 30 days (default), 90 days, This year, All time (`listeningRange.ts:57-72`).
- **P3**: **Love favorited tracks on Last.fm** defaults to on. Un-hearting removes the love, and existing favorites aren't back-filled (`src/shared/settings/scrobbling.ts:145-160`).
- **P3 STALE** `:32`: Discord labels are **Show a progress bar** and **While paused** (Hide presence / Show "Paused") (`src/shared/settings/discord.ts:103-105,210,223-225`). The template is ignored at "Listening to music". Album art comes from MusicBrainz plus the Cover Art Archive only; local art is never sent.

## curate.md

- **P1 WRONG** `:20`: "nine recipes." There are **ten**. Add **Tonight's crate: {genre}** (`src/main/library/discover/recipes/genreRoulette.ts:53`). The other nine titles match. **No era shelf exists, so don't add one.**
- **P2 WRONG** `:14`: "My Favorites sits at the top of the rail." **Discover** is first and My Favorites second (`src/renderer/panels/PlaylistRail.vue:306-344`).
- **P2 STALE** `:28`: "The queue is for this sitting." That's the default; **Keep the play queue between sessions** reloads the queue paused (`src/shared/settings/interface.ts:372-381`).
- **P2 MISSING** `:12`: **Make smart / Make static** with a free-text **Brief**. "Smart" means an agent may refresh the playlist. There's no rule engine, and Oscine never runs the agent itself (`src/shared/playlists.ts:44-54`, `src/renderer/panels/SmartPlaylistHeader.vue:98-110`). ⛔ **W24-11**. This belongs with agent access (S-4) more than here; at most a one-line mention. Never imply rule-based smart playlists.
- **P3**: reorder is off in **By album** view. The playlist context menu has **EQ preset**.

## tunedeck.md

- **P2 WRONG** `:16`: "related artists… shown where they match your library." The **Members** group lists current and former members, bands, side projects, collaborations and aliases, **including artists you don't own**. Ownership is shown as a count on the row (`src/renderer/panels/tunedeck/relationRows.ts:50-60`, `RelationsPane.vue:221-226`).
- **P2 MISSING** `:22`: "the ReplayGain being applied right now." **Accurate.** It uses the same `resolveNormalization` as playback. Add the **Source** row (from file / measured — staged / measured — not in file) and a link to measuring (`src/renderer/panels/tunedeck/signalReadout.ts:217-320`).
- **P3**: **In your library** is **More by this artist** plus **Appears on**, not only albums the artist fronts (`relatedRows.ts:50-51`). Everything else checked out: the four tabs, the 500-play Trail, Not this artist?, and the online-lookups gating.

---

## Features tour and home page (2026-11-17 baseline)

### FeaturesTour.vue
- **P1 WRONG** `:299`: "Zen mode drops the title bar, the tabs, and the transport controls." The transport stays and fades when the pointer leaves (see above). *(Still unresolved in `StageSection.vue:25` as of 2026-12-03.)*
- **P1 WRONG** `:271`: "nine recipes" should be **ten**. *(Still unresolved in `CurateDiscoverSection.vue:29` as of 2026-12-03.)*
- **P1 MISSING** `:290`: Stage visualizers. There are 13 effects: Bars, Halo, Gyre, Trace, Whorl, Silk, Updraft, Drift, Plumage, Rainfall, Groove, Murmuration, and Phase, the X/Y scope, which is hidden without a stereo tap (`visualizer/registry.ts:72-99`). Each effect has its own tuning via **Tune this effect**; there's cycle-on-track-change and a flash limiter (`flashGuard.ts:5-8`). ⛔ **W23-15** for Windows and iGPU claims. Describe the flash limiter as "limits flashing", never as "photosensitivity-safe". *(Added in `VisualizersSection.vue`.)*
- **P2 WRONG** `:480-481`: Discord "with the album art." Album art is a separate switch, off by default, and needs online lookups. The status line is a token template capped at 128 characters (`discord.ts:43,172-181`). *(Still unresolved in `ScrobblingSection.vue:27-28` as of 2026-12-03.)*
- **P2 MISSING** `:129,:157,:388`: the Tools menu and split button. `:430`: the tool, EQ and visualizer palette commands. `:200`: Noctalia. `:460`: agent access, as a short note (⛔ **W24-11**). `:100`: the Year column. *(Noctalia and Agent access added; Tools split button, 1.2 palette commands, and Year column still missing.)*
- **P3 WRONG** `:131`: "A live spectrum runs behind the curve." It's a **Spectrum** toggle, off by default (`EqualizerTool.vue:35-36,365-372`). *(Still unresolved in `EqualizerSection.vue:22-23` as of 2026-12-03.)*
- **P3 MISSING**: seek-bar hover time.

### HomeLanding.vue
- **P2 STALE** `:210-217`: "Oscine 1.1" and "New in 1.1". S-8 (W26-4) removes this block. *(Resolved.)*
- **P3** `:88`: "a twelve-band parametric EQ." Change to "up to twelve bands"; nothing in the app is a fixed twelve-band rack. *(Resolved.)*
- **P2 MISSING**: visualizers, ReplayGain measurement, the Tools menu, Noctalia. These are covered by the S-7 and S-8 plans. *(Resolved in W26-4/W26-10; see verification pass above for two new/remaining lines at `:66` and `:169`.)*

### learn-shots.ts
- **P2 WRONG** `:26`: "Fullscreen Now Playing with the title bar and transport dropped." The capture enters Zen without moving the pointer out (`web:tools/capture/shoot.mjs:600-606`), so **the transport is in the shot**. Fix the alt text, or have S-10 dispatch a `pointerout` with a null `relatedTarget` before shooting. *(Alt text fixed.)*
- **P3 OK** `:31`: the "six-band curve" matches the staged capture. If the Spectrum toggle stays on, "over a live spectrum" is fine.

---

## New 1.2 coverage that has no home today (for S-4 — now written in W26-8)

- **Stage article:** visualizers (13 effects, tuning, cycle on track change, **Visualizer on the Now Playing view**, **Always show the visualizer in Zen mode**, **Visualizer quality**), synced lyrics (`.lrc`, then embedded tags, then LRCLIB when lookups are on), Zen and the fading transport, and the shortcuts. ⛔ W23-15.
- **ReplayGain article:** **Volume levelling**, **Levelling pre-amp**, **Untagged track gain**, **Analyze untagged tracks**; the four measure entry points; EBU R128 at −18 LUFS (`src/main/replaygain/loudness.ts:1-6`); the Source labels; staging in the write-back review, with the split-album and Differs warnings. ⛔ W25 for writing to files. ⛔ **Opus**: existing `R128_*` tags are read and applied (`src/main/library/metadata.ts:285-317`), but Opus files can't be measured (`genericFields.ts:428-435`) and `OPUS_R128_WRITE_CONFIRMED = false`. Leave Opus out.
- **Agent access article:** the Settings → Agent access rows are **Allow AI agents**, **Port**, **Read the library**, **Organize playlists and tags**, and **Stage tag corrections**. The server listens on `127.0.0.1` only and is off by default (`src/shared/settings/mcp.ts:49-58`). Smart-playlist briefs belong here. ⛔ W24-11.

## Gating summary

| Finding | Gate |
|---|---|
| tools.md RG staging and writes; tools.md:43 rewrite; ReplayGainSection.vue:24-25; HomeLanding.vue:169; the ReplayGain article's write section | W25 Windows write path (`held()` in `tagFields.ts:257-288`) |
| Opus ReplayGain anywhere | Not computed; leave it out |
| Visualizer copy, shots or video beyond Linux and a discrete GPU (FeaturesTour / VisualizersSection, Stage article, keyboard.md chords in video) | W23-15 |
| Agent access, smart-playlist briefs | W24-11 (document Claude Code on Linux only until then) |
| Flash limiter wording | Never "photosensitivity-safe" |

## App-side issues found (not site work)

- The in-app shortcut sheet prints `Ctrl+1 – 6` though there are seven tabs (`globalShortcuts.ts:184`), and it omits Ctrl+Shift+Z for Zen (`:229`).
- Podcast `progress_ms` and `setProgress` are dead code. The site claim is removed either way; resume would be its own app card.
- There's no Esc-to-exit-Zen binding; it relies on the OS ending fullscreen. Verify on Windows and Hyprland before any copy mentions Esc.
- **New (2026-12-03):** `Ctrl+Shift+Z` in the Equalizer (`EqualizerTool.vue:96-108,121`) collides with global Zen mode (`globalShortcuts.ts:226-237`, `useGlobalShortcuts.ts:132-148`) — pressing it in the Equalizer toggles fullscreen Zen mode while also calling `eq.redo()`.

## Appendix A: palette (from code)

Prefixes: `>` actions, `@` artists, `#` playlists, `/` settings, and no prefix for blended results (`paletteMode.ts:16-42`).
**Views:** Library, Curate, Podcasts, Now Playing, Tools, Stats, Settings.
**Actions:** Play / Pause, Next track, Previous track, Toggle shuffle, Shuffle all songs, Cycle repeat, Clear queue, Toggle Zen mode (`actionCommands.ts:43-123`).
**1.2:** Open Tag write-back, Open Rip CD, Open Equalizer, Turn equalizer on/off, Equalizer: {preset} (`toolCommands.ts:39-73`); Toggle visualizer, Next visualizer, Previous visualizer, Visualizer: {effect} (`visualizerCommands.ts:38-78`); Measure missing ReplayGain (`replayGainCommands.ts:26`); Run first-run setup again (`onboardingCommands.ts:29`).
**Settings (`/`):** every non-internal registry entry, including the new Interface visualizer rows, **Keep the play queue between sessions**, Theme **Color source**, and the Agent access rows.

## Appendix B: shortcuts (from `globalShortcuts.ts`)

| Keys | Action |
|---|---|
| Space | Play / pause |
| Ctrl+← / → | Previous / next track |
| Shift+← / → | Seek ±5 s |
| Ctrl+↑ / ↓ | Volume ±5% |
| Ctrl+1…7 | Tabs |
| Ctrl+K | Toggle the palette |
| Ctrl+F | Open the palette |
| Esc | Close the palette |
| F11 / Ctrl+Shift+Z | Toggle Zen |
| Ctrl+Shift+V | Show or hide the visualizer (stage only) |
| Ctrl+Shift+← / → | Previous / next visualizer (while showing) |

Ctrl and ⌘ both match. Every shortcut is ignored while a text field has focus.
