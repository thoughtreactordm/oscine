# Changelog

All notable changes to Oscine are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

This file is the source of the GitHub release notes and the website changelog. Add user-facing changes under `## [Unreleased]` as they land; a release renames that heading to `## [x.y.z] - YYYY-MM-DD`, and CI refuses to cut a release whose version has no dated section with entries.

## [Unreleased]

### Fixed
- **Disconnected drives**: Starting or rescanning while a music drive is unmounted no longer clears its tracks, or the favorites, playlist entries and play history attached to them. A second drive mounted or linked inside a library folder is covered too. A library folder, or such a drive, with no audio files left in it now keeps its tracks until the files return or you remove the library folder.
- **ReplayGain**: Canceling a measurement of a large library no longer freezes the window for a long time.
- **Scrobbling**: A play that finishes while Oscine is closing is sent at the next start, instead of sometimes twice.
- **Moved and renamed files**: Renaming or moving songs or folders no longer takes away their favorites, playlist places, plays, ratings, corrections, tags and chosen covers. Oscine recognises the file in its new place, also when a tagger rewrote it. What belonged to a file that is gone is kept until that file turns up again, or until you remove the library folder.
- **Links inside a music folder**: Adding a shortcut or link to another folder of the same library no longer files its songs under the link, which deleted the originals from the library along with everything attached to them.
- **Tag write-back**: Saving one corrected field to a file no longer cuts the others down to one artist, one genre and a year. Only the fields you approve are written, and a genre tag you add joins every genre already in the file.
- **Playlist order**: Dropping many tracks into the same spot of a playlist no longer shuffles the whole playlist.
- **Playlist export**: The suggested file name is one Windows accepts for playlists called things like "CON.mix", and is no longer too long to save when a name is mostly emoji.
- **Exports**: Exporting a playlist, the settings or a theme no longer replaces an existing file without asking when you leave the extension off the name; the new file is saved beside it as "name (2)". If the disk fills up during an export, the older file is kept.
- **Closing the window**: The track you are listening to is now counted, and scrobbled, when you close the window during it. Settings changed just before quitting are kept, and closing no longer takes two seconds.
- **Upgrading from Fermata**: The first launch of Oscine now brings your Fermata library, playlists and settings along instead of starting empty. If you have already used Oscine, that library stays as it is, and the old one is still in the Fermata folder beside it.
- **Playlist settings**: A new playlist no longer starts out with the equalizer preset or crossfade of one you deleted.
- **Removing a folder**: Artist stars, MusicBrainz identities you picked by hand, and equalizer presets for an artist or album are kept, and are back when the folder is added again. Search and favorite artists no longer list artists and albums with nothing to play.
- **Corrections**: Correcting an artist's name keeps its star, its MusicBrainz identity and its equalizer preset; correcting an album's title keeps its equalizer preset.
- **Library folders**: Rescanning all folders now reports every folder that could not be read, not just the last. Removing a folder says beforehand that favorites, tags, unsaved corrections and chosen covers go with its tracks.
- **Updates**: Before an update changes the library's format, Oscine keeps a copy of the library beside it (library.db.v33.bak, for example). Only the latest copy is kept.
- Two messages still called the app Fermata.
- **Podcasts**: Refreshing a show whose feed gives episodes no fixed identity no longer lists every episode a second time as unplayed. The played mark and the download stay with the episode.
- **Podcasts**: A show keeps its own title, description, author and artwork instead of taking an episode's. Download links that contain an apostrophe or `&#038;` work, and OPML imports no longer drop or shorten such feeds. Descriptions sent as escaped HTML show as text. Episodes you already have keep their played marks and downloads.
- **Podcasts**: Removing the downloads of a show that has changed its name, or unsubscribing from it, deletes the files saved under the old name too instead of leaving them on disk.
- **Podcasts**: Adding or importing a feed you already follow is recognised when its address differs only by a trailing slash or a #fragment. Shows already followed twice are left alone.
- **Podcasts**: An episode you download yourself is no longer deleted later by the keep-newest limit when auto-download reached the same episode while it was still downloading.
- **Podcasts**: Unsubscribing, or removing downloads, stops that show's running downloads and refreshes first. Before, one could finish later and attach its file or episodes to a different show.
- **Podcasts**: Unsubscribe and Remove downloads ask first and say how many downloaded episodes will be deleted. A show with nothing downloaded or played is still removed straight away.
- **Podcasts**: Playing an episode that has to download first no longer replaces music you started while it was downloading. The episode is ready in the list instead.
- **CD ripping**: Ripping over an existing file no longer deletes it before the new one is ready. If the new rip can't be saved, the old file stays. A rip that fails verification is saved next to the existing file instead of over it.
- **CD ripping**: Two tracks on a disc that end up with the same file name, such as two called "Interlude", are both kept. The second gets " (2)" instead of replacing the first or being skipped.
- **CD ripping**: The last song on an enhanced CD (one with a data part) is ripped to its real end. Before, the rip ran 2.5 minutes past it into sectors most drives can't read, so that track usually failed.
- **CD ripping**: Tracks with very long titles can be ripped. The file name is shortened enough to fit its extension.
- **CD ripping**: Titles, artists, album and year you type are no longer wiped when the disc lookup finishes, when you confirm a release, or when the drive loses the disc for a moment. Only fields you haven't filled in are filled.
- **CD ripping**: Leaving the Rip CD pane while a disc is being looked up no longer loses the lookup. It runs again when you come back.
- **CD ripping**: Confirming a release no longer replaces a cover you picked yourself.
- **CD ripping**: Quitting Oscine during a rip no longer counts as canceling it. The rest of the disc is offered for resuming next time, as it already was after a crash.
- **CD ripping**: An encoder that can't be started is reported on the track instead of raising an unhandled error.
- **Scrobbling**: Un-hearting a song while its heart is still waiting to be sent no longer reaches Last.fm first and leaves the song loved there.
- **Scrobbling**: Loved-track updates waiting to be sent are no longer deleted when Last.fm refuses the API key, signature or sign-in, or a proxy blocks the request. They are kept and sent once that is fixed.
- **Scrobbling**: One listen that Last.fm or ListenBrainz can't read no longer deletes the others sent with it, up to 50 or 1,000 at a time. Only that listen is dropped, and nothing is if the service refuses all of them.
- **Scrobbling**: Scrobbles still waiting when you switch accounts are no longer sent to the new account. They are kept, shown in settings, and sent when their own account is connected again.
- **Scrobbling**: Plays are kept when Last.fm or ListenBrainz stops accepting your sign-in, or when the system keyring is still locked at launch. Before, they were never queued and were lost. They are sent once the account works again; signing out yourself still stops it.
- **Scrobbling**: A scrobble the service refuses for good, and any error while sending, is now written to the log with the song and the reason.
- **Sign-ins on Linux**: The system's credential store is found when `XDG_DATA_DIRS` is set but empty, so scrobbling sign-ins can be saved there.
- **Measure ReplayGain**: Albums fully measured by a run you canceled now get their album gain. Albums left without one by an earlier canceled run are completed the next time Oscine starts.
- **Measure ReplayGain**: Starting a measurement just as another finishes works. Before, it could fail and leave a run that looked active and blocked new ones until Oscine was restarted.
- **Measure ReplayGain**: The number of tracks that couldn't be measured no longer drops to zero after you measure a few other tracks.
- **Stats**: Plays of a track whose artist or album you cleared no longer add a blank entry next to the untagged ones.
- **Cleared titles**: Reverting or clearing the title of an untagged file shows its filename again instead of a blank row, and its plays are recorded. A cleared artist or album no longer logs plays under a blank name.
- **Metadata edits**: An edit that fails part way no longer makes later edits to the same artist or album fail until a restart.
- **Covers**: Setting the same cover twice at once no longer fails, and a cover chosen while the library is tidying its cover files is no longer lost before it can be written.
- **Covers**: A cover you chose but have not written to its file keeps its picture after a rescan instead of turning blank, and one chosen during a rescan is not dropped.
- **Covers in tag write-back**: A chosen cover that matches the album's picture, but is not in the file yet, is now offered and written. Before, it was dropped without being saved to the file.
- **Covers in tag write-back**: Writing a new cover to an M4A file that holds several pictures replaces only the first one.
- **Tag write-back**: A crash or a quit while tags are being written can no longer make a song disappear. A song that an earlier version left hidden this way is put back at the next scan, and a failed write that could not be undone now tells you where the original is.
- **Tag write-back**: Writing tags to a linked file now changes the real file and keeps the link, and a file that another program saves in the meantime is left alone.
- **Tag write-back**: Quitting during a write-back finishes the file being written, and records it as written, before Oscine closes.
- **Tag write-back**: Correcting the artist or album artist of a file that lists several changes the first and keeps the others. The review shows all of them, and the full date when a year replaces one.
- **Tag write-back**: Only values you reviewed are written. A track whose tags or corrections changed after the review was drawn is skipped, marked, and shown again with its current values.
- **Tag write-back**: A correction you change while its file is being written is kept instead of being cleared with the one that was written.
- **Tag write-back**: Corrections you uncheck stay unchecked when the review reloads, after a write, or when you leave the tool and come back. Before, they were checked again and the next write included them.
- **Tag write-back**: If the list cannot be refreshed after a write, the write is still reported as done. A failed Discard all, or a write that stops, now says so instead of showing nothing or closing the review.
- **Tag write-back**: Discard all discards the edits it counts in its question. Edits on files that cannot be read right now, which the review does not list, are kept, and so is ReplayGain staged for later.
- **Metadata editor**: Opening the editor on one selection right after closing it on another no longer mixes the two, so edits cannot land on the wrong tracks. A save that finishes late no longer closes the editor you have since opened, and the internet cover picker shows covers for the current album.
- **Metadata editor**: An emptied or mistyped year, track or disc number is now reported and the editor stays open, instead of closing as if it had been saved. Closing the editor with Escape or a click outside asks before discarding what you typed.
- **Metadata editor**: Reverting a field to the file now says so when the file cannot be read, instead of closing with the correction still in place.
- **Artist picker**: Opening "Not this artist?" while the track is changing can no longer bring back the previous artist and correct them instead.
- **Tags**: Renaming one of your tags to a name that already exists as a suggestion keeps it as your own tag.
- **Tags**: Tagging everything by an artist, or an album, with more than 10,000 tracks works instead of doing nothing.
- **Tunedeck**: Playing a podcast episode with the deck open no longer leaves its Tags panels stuck on "Looking…" and its library panels failing.
- **Tunedeck**: A tag you are typing when the track changes stays with the track, album or artist you started it on, and says so, instead of landing on whatever plays next. A tag entered while another is being saved is no longer dropped, and one that could not be saved is given back to you.
- **Tunedeck**: Removing a tag from everything by an artist now asks first, with the number of tracks.
- **Tunedeck**: The Tags hints no longer say that Oscine never writes tags to your files. They now explain that your labels reach a file's genre when you approve that file in Tag write-back.
- **Agent access**: Reverting an agent's changes no longer puts anything else you do at that moment at risk. A playlist made, a favorite or a finished listen could be lost if you quit, or if the revert failed, while it was still reading files. Quitting now waits for the change being reverted, and the rest can be reverted later.
- **Metadata**: Pressing Escape in the editor with a value half typed in a list field, such as Composers, now asks before discarding it.
- **Up next**: Removing or reordering a track in the Continuing list now sticks. Pressing Next used to bring removed tracks back and drop the ones a moved track had been placed above.
- **Restored queue**: The queue Oscine reopens now shows the position it was saved at, lets you seek before you press Play, and keeps that position if you close the app without playing or if the track fails to load the first time.
- **Restored queue**: Next, Previous, jumping to a queued track and the shuffle button now work on the queue Oscine reopens before you have pressed Play. Next used to remove tracks from the list without playing any.
- **Restored queue**: A queue of podcast episodes is now reopened like any other. If the episode you were on has since been removed, the queue carries on from the next one that is still downloaded.
- **Restored queue**: The position in the current track is now really saved when you quit, and every ten seconds while playing in case Oscine is closed abruptly. A queue used to reopen at the start of the track.
- **Up next**: Pressing Enter on a row's Remove button no longer also jumps playback to that track, and double-clicking a button in a podcast's episode list no longer plays the episode.
- **Equalizer**: Changes made with Edit override on are kept when the track changes. They carry on through an album that shares the preset, and come back, still unsaved, the next time that preset plays. Undo can no longer put your own curve into a track's override.
- **Equalizer import**: A profile's gain or pre-amp written with a plus sign is no longer read as 0 dB, and a bandwidth in octaves is understood. Any filter that cannot be imported, such as a shelf with a fixed 6 or 12 dB slope, is now named instead of being left out without a word.
- **Number fields**: Emptying an equalizer band's frequency, gain or Q and leaving the field puts the old value back. It used to write the lowest value the field allows.
- **Equalizer presets**: Deleting a preset now asks first and says which albums, artists and playlists use it. Save as and Rename act on the preset and curve that were showing when you opened them, even if the track changes while you type.
- **Equalizer presets**: You can save thousands of presets. The list used to stop growing at about fifty, with the next one disappearing. Oscine also now says so when any setting could not be saved.
- **Reset settings**: Reverting the Audio section, or resetting everything, no longer deletes your saved equalizer presets and curve or your visualizer tuning.
- **Settings import**: Importing a settings profile with Merge adds its equalizer presets to yours instead of replacing the whole list. A preset that was changed in both places is kept twice, the file's copy marked as imported. Visualizer tuning is merged knob by knob.
- **Reset settings**: If a reset cannot be carried out, the settings on screen go back to what is stored and Oscine says so. A value typed just before could stay showing although it had never been saved.
- **Themes**: A theme exported with a name longer than 64 characters can be imported and appears in the picker, including files exported before. Oscine used to write such a file and then refuse to read it.
- **Themes**: Picking another theme no longer throws away token overrides you made by hand. They are first saved as a theme, such as “Oscine (edited)”, that you can pick again from the same menu. Reverting the Theme section and resetting all settings do the same.
- **Upgrading from Fermata**: Window layout, open tabs and column settings from the old version are no longer removed if copying them to the new location failed.
- **Track lists**: Clicking a row while a long Shift-selection is still loading now keeps your click. The long selection used to replace it a moment later, so the next delete or drag took the wrong tracks.
- **Playlists**: Opening another playlist no longer keeps the keyboard's place from the last one, so Enter and the arrow keys start from the top.
- **Track menus**: Choosing Remove, Add to queue, Edit metadata or any other item always acts on the track you right-clicked. If the list refreshed while the menu was open, such as a smart playlist updating, it could act on a different track.
- **Track lists**: A triple click no longer counts as two double clicks, which added the track to a queue or playlist twice.
- **Smart playlists**: A brief you are writing is kept when its popover closes, until you save it, and right after saving the field shows what you saved.

## [1.2.2] - 2026-12-21

### Added
- **Visual effects**: Automatic, Full or Reduced atmosphere for the cover wash and waveform ribbon. Automatic drops to Reduced when hardware acceleration is unavailable or the system asks for reduced motion, so unaccelerated machines keep a warm look without burning a core on live CSS blur.
- **Close to tray**: Closing the window can keep Oscine running in the system tray.
- **Open at login**: Oscine can start when you log in, optionally minimized.
- **Save as playlist**: A smart playlist's menu and header can copy its current tracks into a new, dated static playlist, so you can keep a mix before the next refresh changes it.
- **Quit Oscine** in the Library menu, for quitting while close to tray is on.
- A notice on launch when a newer version is available.
- A stacked sidebar layout setting, with an option to put the sidebar band below the main view.

### Changed
- The Interface settings are split into Now Playing and Window & Startup.

## [1.2.1] - 2026-12-10

### Added
- **Volume control**: Scroll over the volume readout to adjust it one point per notch. Double-click the readout, or focus it with the keyboard, to type an exact value from 0 to 100.
- **Tiling window manager support**: On Linux, window controls hide automatically under tiling compositors such as Hyprland, Sway, i3 and niri. A Window controls setting (Automatic, Always show, Always hide) overrides this.

### Changed
- **Collections tab**: The Library tab is now called Collections, in the tab, its route and its labels. The command palette still finds it when you type "library".
- **Tools menu**: The click target is wider, and the split button's two parts are visually separated.

### Fixed
- **AppImage updates**: Updates replace the existing AppImage in place, so desktop launchers keep working, and the updated app relaunches after you quit.

## [1.2.0] - 2026-12-03

### Added
- **Visualizer stage**: Playback can be shown on a visualizer stage with the effects Bars (default), Halo, Trace, Whorl, Silk, Updraft, Gyre, Drift, Plumage, Rainfall, Groove and Murmuration. The cover-art card sits in the upper left and lyrics on the right, and the stage stacks the caption above the lyrics on narrow windows.
- **Phase**: An X/Y stereo scope for judging the stereo image.
- Visualizer colors follow the current cover art.
- Each effect has a few tuning controls in the stage popover. Settings are saved separately for each effect.
- Ctrl+Shift+V shows or hides the visualizer. While the stage is open, the Left and Right arrows step through effects. The command palette lists a command for each effect.
- **Zen mode**: The stage transport fades out while the pointer is outside the window and returns when it comes back.
- **Tools menu**: The title bar has a Tools menu with each tool, the equalizer on/off switch and a preset submenu. The Tools tab's button is now a split button that opens the same menu.
- **Command palette**: Open any tool, switch equalizer presets and toggle the equalizer from the palette.
- **Measure ReplayGain**: Computes ReplayGain 2.0 loudness values (K-weighted, -18 LUFS target) on your own computer. Settings → Audio has Start, Cancel and Resume controls. The track, selection and album menus and the command palette also offer it.
- After a library scan leaves untagged tracks, a notice offers to measure them.
- Measured gains are used for playback straight away, whether or not they have been written to files.
- Measured gains are staged in the tag write-back review, where you check them before anything is written. Writing ReplayGain values into files is not enabled in this release.
- Opus files with R128 gain tags, such as those tagged by opusenc or rsgain, are read directly and no longer measured again.
- **Agent access (MCP)**: AI assistants such as Claude Desktop and Claude Code can query your library through a local server. Turn it on in Settings → Agent access, which shows the connection details and a token to copy. The server accepts connections from this computer only. The token is stored in the operating system's credential store, and regenerating it ends every open session.
- Agents have three separate capabilities that you switch on individually. Read lets them search tracks, albums, artists, playlists, listening history and library issues. Organize lets them create and edit playlists and user tags. Stage lets them propose tag corrections, which are never applied without your review.
- Settings → Agent access lists recent agent changesets, each with a Revert button that restores the agent's changes unless you have edited them since.
- Corrections an agent stages show an Agent badge in the write-back review, and a filter shows only those rows.
- A stdio bridge lets clients that only speak stdio connect. Settings → Agent access provides a ready-to-paste Claude Desktop configuration.
- The title bar shows when an agent is connected and pulses while it writes.
- **Smart playlists**: A playlist can be made smart with Make smart in its menu. An agent keeps it up to date from a brief you write, and tracks you remove are excluded so they are not added back. Make static returns it to a normal playlist.

### Changed
- Hovering or dragging the seek bar shows the time a click would seek to.

### Fixed
- The seek bar no longer covers the bottom of lists, so a list's horizontal scrollbar can be clicked.

### Performance
- Visualizers draw on the GPU through WebGL2 where the hardware supports it, and fall back to 2D rendering otherwise.

## [1.1.4] - 2026-10-16

### Added
- Sort the track list by year. Albums are grouped by year and read A to Z within each year, whichever direction the years run. Tracks play in disc and track order within each album, and tracks without a year sort last.

## [1.1.3] - 2026-10-16

### Fixed
- **Self-update**: On packaged Windows (NSIS) and Linux (AppImage) installs, in-app update checks failed with "Updater is not available." in every version from 1.0.2 through 1.1.2. Installs of 1.0.2 through 1.1.2 cannot update themselves to this fix, so download 1.1.3 or later manually.
- A failure to load the updater is now logged instead of stopping the app from starting.

## [1.1.2] - 2026-10-16

### Added
- **Noctalia palette sync (Linux)**: A new Color source setting under Theme. With Noctalia selected, setup installs the user template for the installed Noctalia version, and the app repaints live from the exported palette, including the window background. Noctalia supplies the neutrals, surfaces, text, borders, secondary, error and info colors. Primary stays with the theme, your override, or the cover color. Sync never writes to your theme overrides, so switching back restores the theme unchanged.

## [1.1.1] - 2026-10-10

### Fixed
- Long tracks played through the streaming path no longer open a separate system audio stream for each playback slot, so the system mixer no longer lists idle "oscine" streams.
- The update panel in Settings now shows the underlying reason when an update check or download fails, not only the general message.
- Windows installer file names no longer contain spaces, which had left the update feed pointing at a file the release did not carry.

## [1.1.0] - 2026-09-30

### Added
- **CD ripping**: Rip audio CDs to FLAC. Rip sessions can be resumed after an interruption. Discs without a matched release still rip, using CD-TEXT or manually entered tags.
- **Cover art from the network**: A ripped disc's matched release proposes its front cover from the Cover Art Archive. You can accept it, replace it with a file, or clear it before the rip is written. With online lookups off, nothing is fetched and the file picker still works.
- Network cover search for indexed tracks: search by artist and album and pick a cover from thumbnails. Results come from MusicBrainz, with iTunes as a fallback. A chosen cover is stored the same way as a cover picked from a file.
- **Synced lyrics**: The Now Playing stage shows lyrics from a sidecar .lrc file, from embedded tags, or from LRCLIB. The active line highlights and follows playback. The lyrics pane can be shown or hidden from the stage.
- **Discord Rich Presence**: Off by default, and requires the Discord desktop app to be running. Shows the current track in Discord with title and artist, title only, or generic display modes. The status line can be customized with tokens for title, artist, album and album artist. Album art comes from the Cover Art Archive when online lookups are on. Presence is cleared when playback is paused, by default.
- **Equalizer**: A parametric equalizer in a new Equalizer pane under Tools. Edit a 12-band response curve by dragging its handles or in a band table. The pane includes a preamp with an auto-gain suggestion, a clip indicator, a spectrum display behind the curve, undo and redo, and named presets. The equalizer also applies to long tracks played through the streaming path.
- **EQ import and device profiles**: Paste AutoEq or Equalizer APO parametric EQ text to load a curve, or pick from a bundled library of 736 oratory1990 headphone and in-ear profiles.
- **Per-album, artist and playlist EQ presets**: Assign a saved preset to an album, artist or playlist, and it applies when those tracks play. Assignments are listed in the pane and can be revoked there. A preset can be edited in place for its assignment without changing the global curve.
- **Full tag editing**: The metadata editor has an All fields section covering about forty portable tags. Album artist is now editable, so a compilation split by performer can be merged into one album. Changes are still staged and written to files only after you review and confirm them. Track Info shows genre and other tag fields read from the file.
- **Shuffle all songs**: A shuffle button on the Songs header and a command in the command palette start shuffled playback of the whole library.

### Changed
- In the command palette, choosing an artist plays the artist in place instead of opening the Library.

## [1.0.3] - 2026-09-10

Includes the unreleased 1.0.2 changes.

### Added
- **Portable themes**: Themes can be exported and imported as `.osctheme` files. Themes dropped into the themes folder appear in the Theme dropdown.
- **In-app updates**: On Windows (installer) and Linux (AppImage), Oscine can check for a newer release, download it, and restart into it. Deb installs are pointed to the releases page instead.

### Changed
- The Now Playing stage backdrop follows the theme's cover blur and bleed settings.
- Updated transport bar animations.

## [1.0.1] - 2026-09-08

### Changed
- Linux downloads are attached as separate `.deb` and AppImage files instead of one tarball.
- The Help menu's "Documentation" entry is split into "How to Use" (the guide) and "GitHub" (the source).

### Fixed
- The focused artist header no longer shifts the track list when its tags load. Its tags stay on one row and scroll sideways when they overflow.

## [1.0.0] - 2026-09-07

The first stable release.

### Added
- **Genre roulette shelf**: Discover includes a shelf that picks one genre from your library each day.
- The Songs list shows a focused header when the filter is a single genre, artist or album.

### Changed
- Pressing Previous near the start of a track restarts that track; a second press skips back. A Playback setting restores the always-skip behavior.
- Interface text uses American English spelling.
- Oscine is released under the MIT license.

### Fixed
- At narrow widths, the transport bar and the stage caption no longer collide. The cover thumbnail hides with the sidebar pane, flanking controls fold when the volume slider is expanded, and long titles truncate on the stage.

## [1.0.0-rc.3] - 2026-08-29

### Added
- **ListenBrainz scrobbling**: ListenBrainz is available as a second scrobble target. Paste your user token in the scrobbling settings. A pause switch is included.

### Changed
- The window can be resized down to 640 px wide. At narrow widths, the transport folds extra controls into a popover, the side rail moves into a band above the list, and the tab row and title bar show icons.
- The volume slider follows a perceptual decibel curve, so equal slider movement is an equal change in loudness. Existing volume values are reinterpreted as slider positions.
- Artist biography, relations and outbound links show a "lookups are off" state when online lookups are disabled, instead of an error with a retry button.
- The Zen mode toggle uses a new icon.

### Fixed
- The side rail no longer goes blank when switching to a tab other than the launch tab.
- The rail cover is hidden when the sidebar is too short to fit it, so the facets are no longer crushed.

## [1.0.0-rc.2] - 2026-08-28

### Added
- **First-run setup**: A fresh install opens a wizard that adds a library folder and walks through the first settings. Existing libraries skip it. The wizard can be re-run from Settings or the command palette, and indexing progress stays visible in the title bar after Finish.

## [1.0.0-rc.1] - 2026-08-28

### Added
- **Zen mode**: A minimal fullscreen Now Playing display for TVs and secondary monitors. Toggle it from the command palette, the View menu, an optional title-bar button, or F11 or Ctrl+Shift+Z. Exit with the same controls, Esc, or the Exit button that appears on hover.
- A merged transport setting (off by default) puts the transport controls on the Now Playing stage in place of the bottom bar.
- A light/dark color mode toggle in Settings.

### Changed
- The volume level and the expanded state of the cover art persist across restarts.
- A plain click on a genre facet replaces the selection, and Ctrl+click toggles an item, matching the other browse panes.
- The title-bar logo is larger. The About dialog shows a larger mark and adds mission and support text.
- The app logo and app icon use a refined wave shape.

### Fixed
- The Now Playing song info holds a minimum and maximum width, so the favorite and menu buttons no longer crowd short titles.

## [0.10.1] - 2026-08-28

### Added
- **Tag write-back**: Corrections made in the metadata editor can be written into the audio files. Nothing is written until you confirm a staged review. Each file is written atomically with a backup, its contents are verified by hash, and the original is restored if verification fails.
- Album art can be set, cleared or reverted in the metadata editor. The front cover is the only picture written to files.
- Tracks with unwritten corrections are marked in lists.

## [0.10.0] - 2026-08-27

### Added
- **User tags**: Free-form tags can be added to tracks, albums and artists. Tags are stored in the library database and are never written to the audio files.
- The Tunedeck Tags pane applies a tag to a single track, to every track on an album, or to every track by an artist.
- The track list has a Genre/Tags column that shows file genres and user tags as chips. Clicking a chip shows the matching tracks. The browse chain has a Genres & tags section above genre, artist and album.

### Changed
- The Genres & tags pane in Sources can be resized, like the Artists and Albums lists.
- Discover treats user tags as genres, so tagged albums appear in its genre-based shelves.

## [0.9.1] - 2026-08-27

### Added
- **Keyboard shortcuts**: Space plays and pauses. Ctrl/Cmd with the arrow keys moves to the previous or next track and adjusts volume. Shift with the arrow keys seeks. Ctrl/Cmd with 1–6 switches tabs. Ctrl/Cmd+K opens the command palette, and Ctrl/Cmd+F focuses search. Help → Keyboard shortcuts lists them.
- The Playback and View menus show the shortcut for each item.
- Two Interface settings, both on by default, that show the title-bar search box and the tab bar. Ctrl/Cmd+K still opens the palette when the search box is hidden.
- Track context menus share one set of actions in the library, playlists, queue, Curate and Now Playing: Play, Play next, Add to queue, Add to playlist, View artist, View album and Track info. Queue rows now have a menu.
- The artist page shows an "On the web" group with the artist's homepage, Bandcamp, purchase links and social links. Links open in the system browser.

### Changed
- Long titles, albums and artists on Now Playing scroll on hover when they overflow.
- Controls in the settings panels, track column headers, the column chooser and the Listening view show tooltips.

## [0.9.0] - 2026-08-26

### Added
- The Now Playing song options menu includes Add to playlist, View artist and View album.
- **Idle auto-show**: An optional Interface setting (off by default) switches to Now Playing after 5, 10, 15, 30 or 60 minutes without interaction while a track plays.
- Stats ranked lists show cover art: tracks and albums use square covers, artists use round covers, and genres stay text.

### Changed
- The transport bar has three columns: track info on the left, transport controls in the centre, and modes, queue and deck on the right.
- The volume slider collapses to its icon and readout until you hover, focus or drag it.
- The cover art blow-up no longer repeats the title and artist, which the transport bar shows.

### Fixed
- Scrolling over a Stats ranked list that is at its end now scrolls the page instead of stopping.

## [0.8.4] - 2026-08-26

### Added
- **Restore last queue** (off by default): The queue that was playing when Oscine closed returns paused at the same track and position. Hand-queued "play next" rows are not restored.
- **Podcast auto-refresh**: Opening a show refreshes its feed if it was last fetched more than 15 minutes ago. A failed refresh shows its error on the show header.
- **Podcast auto-download**: A per-show toggle (off by default) keeps the newest N episodes downloaded, with N set per show (default 3). Older automatic downloads are removed; episodes you downloaded manually are kept.
- The episode action button cycles through Download, Cancel (with progress) and Play.
- Podcast Subscriptions and Recent sections are split by a resizable divider.

### Changed
- Podcast navigation is in the left rail. Discover is pinned at the top of Subscriptions.
- The Now Playing tab is hidden when nothing is loaded, and the view returns to the previous tab when the queue plays through to its end.

## [0.8.3] - 2026-08-26

### Changed
- Release downloads: the Windows installer is attached as a single file, and the Linux AppImage and deb are bundled into one tarball.

## [0.8.2] - 2026-08-26

First tagged release. Oscine is a desktop music player for large local libraries: it indexes folders of audio files on disk, with no streaming service involved.

### Added
- **Library**: Indexes folders of audio files into a local database, with multiple roots, manual rescans, and folder removal that prunes albums and artists no longer referenced.
- **Formats**: Plays MP3, FLAC, Ogg Vorbis, Opus, M4A (AAC and ALAC) and WAV. A format readout shows codec, bitrate, and bit depth and sample rate where the file carries them.
- **Browsing**: Artist and album facets and sortable song lists with album grouping, built to stay fast on libraries of 100,000 tracks.
- **Playback**: Gapless playback, crossfade set globally or per playlist, ReplayGain levelling with a pre-amp setting, and an output device picker.
- **Long tracks**: Tracks too large to decode within the memory budget stream instead of failing.
- **Queue**: An up-next queue with drag to reorder, remove, clear and jump, plus shuffle and repeat (off, all, one).
- **Playlists**: Manual playlists with add-to-playlist from any song list, drag reordering and album-major display.
- **Favorites**: Hearts on tracks, favorite playlists and artists, a pinned My Favorites view, and a Quick Menu drawer on Now Playing.
- **Command palette**: Ctrl/Cmd+K searches tracks, albums, artists, playlists and shows, runs transport actions, and opens settings.
- **Tunedeck**: A side panel showing the playing track's format and loudness, its artist, related albums in your library, and the up-next queue.
- **Artist details**: MusicBrainz identity matching with a correction picker for ambiguous names, plus biographies and photographs from Wikipedia, Wikidata and Wikimedia Commons with attribution.
- **Listening history**: A Stats view with 7, 30 and 90 day, year and all-time ranges, rankings for tracks, albums, artists and genres, and a play-history trail.
- **Discover**: Daily shelves built from your library and listening history, saveable as playlists.
- **Podcasts**: Subscribe by feed URL or search Apple's catalogue, download episodes, and play them through the same engine.
- **Scrobbling**: Last.fm sign-in through the system browser, with scrobbles, now-playing updates and loved tracks sent through a retrying queue.
- **Online lookups**: Off by default behind one "Allow online lookups" setting, so nothing contacts an external service until you enable it.
- **Settings**: A searchable settings view with per-setting revert, per-playlist overrides, and export and import of settings profiles.
- **Theming**: Light, dark and system modes, built-in Oscine, Nocturne and High Contrast themes, a token editor for colours, fonts, radius and spacing, and an optional accent colour taken from album art.
- **Platforms**: Windows installer, Linux AppImage and deb.

[Unreleased]: https://github.com/thoughtreactordm/oscine/compare/v1.2.2...HEAD
[1.2.2]: https://github.com/thoughtreactordm/oscine/compare/v1.2.1...v1.2.2
[1.2.1]: https://github.com/thoughtreactordm/oscine/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/thoughtreactordm/oscine/compare/v1.1.4...v1.2.0
[1.1.4]: https://github.com/thoughtreactordm/oscine/compare/v1.1.3...v1.1.4
[1.1.3]: https://github.com/thoughtreactordm/oscine/compare/v1.1.2...v1.1.3
[1.1.2]: https://github.com/thoughtreactordm/oscine/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/thoughtreactordm/oscine/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/thoughtreactordm/oscine/compare/v1.0.3...v1.1.0
[1.0.3]: https://github.com/thoughtreactordm/oscine/compare/v1.0.1...v1.0.3
[1.0.1]: https://github.com/thoughtreactordm/oscine/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/thoughtreactordm/oscine/compare/v1.0.0-rc.3...v1.0.0
[1.0.0-rc.3]: https://github.com/thoughtreactordm/oscine/compare/v1.0.0-rc.2...v1.0.0-rc.3
[1.0.0-rc.2]: https://github.com/thoughtreactordm/oscine/compare/v1.0.0-rc.1...v1.0.0-rc.2
[1.0.0-rc.1]: https://github.com/thoughtreactordm/oscine/compare/v0.10.1...v1.0.0-rc.1
[0.10.1]: https://github.com/thoughtreactordm/oscine/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/thoughtreactordm/oscine/compare/v0.9.1...v0.10.0
[0.9.1]: https://github.com/thoughtreactordm/oscine/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/thoughtreactordm/oscine/compare/v0.8.4...v0.9.0
[0.8.4]: https://github.com/thoughtreactordm/oscine/compare/v0.8.3...v0.8.4
[0.8.3]: https://github.com/thoughtreactordm/oscine/compare/v0.8.2...v0.8.3
[0.8.2]: https://github.com/thoughtreactordm/oscine/releases/tag/v0.8.2
