# Changelog

All notable changes to Oscine will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.2.1] - 2024-12-11

### Added
- **Volume control**: Wheel-nudge volume in small increments and type an exact value directly
- **Tiling window manager support**: Window controls automatically hide under tiling compositors on Linux

### Changed
- **UI**: Renamed "Library" tab to "Collections" for clarity
- **Tools menu**: Widened the Tools menu target and refined split button styling

### Fixed
- **AppImage updates**: AppImage updates now install in place and relaunch correctly after quit
- **AppImage paths**: Resolve AppImage paths as POSIX on every host for consistency

## [1.2.0] - 2024-12-09

### Added

#### Visualizers
- **Seven new visualizers**: Murmuration (transform-feedback flock), Rainfall (cover ripples), Groove (radial slit-scan), Plumage (kaleidoscope displacement), Drift (feedback field), and updated Whorl, Silk, Updraft, and Gyre with enhanced visuals
- **Phase**: X/Y stereo scope visualizer for monitoring stereo image
- **WebGL2 rendering tier** for improved performance on supported hardware
- **Per-effect tuning knobs**: customize each visualizer's parameters, saved per effect
- **Zen mode enhancement**: stage transport now fades when pointer leaves the window
- **Reactive visualizers**: visualizers colored from cover artwork
- **Stage sizing**: visualizer cluster now sizes from the stage and stacks on narrow stages

#### ReplayGain
- **Measure ReplayGain**: compute ReplayGain loudness values on your own computer using ReplayGain 2.0 semantics (K-weighted BS.1770, -18 LUFS target)
- **Stage for write-back**: measured values can be staged for review before writing to files (write-back is held pending Windows corpus verification)
- **Review surface**: staged ReplayGain values are reviewed before writing, with split-album warnings and source labels
- **Context menu re-measure**: force re-measurement of a selection from the library context menu
- **Opus R128 support**: reads Opus R128_* gain tags with Q7.8 conversion (writing held pending Windows corpus verification)
- **Album gain**: computes album gain when all tracks in an album have been measured
- **Playback**: measured values are used for playback immediately, whether written to files or not

#### Agent Access (MCP)
- **Model Context Protocol server**: query your library from AI coding assistants (Claude Desktop, Cursor, etc.)
- **Loopback HTTP server** with bearer token authentication for secure local access
- **stdio bridge**: dependency-free bridge script for stdio-only MCP clients
- **Library queries**: `library_overview` and `query_library` tools for agents
- **Session management**: streaming sessions with automatic cleanup after 30s grace period

#### UI Improvements
- **Tools menu**: new Tools menu in the shell with organized access to utilities
- **Tools tab split button**: Tools tab now has a split button for quick access
- **Command palette**: open tools and switch EQ presets from the command palette
- **Stereo tap option**: optional stereo tap on both audio paths for monitoring

### Fixed
- Seek bar positioning: keep seek bar out of content area and fix preview hover time
- Audio routing: up-mix stereo tap in a gain node instead of splitter for cleaner signal path
- Visualizer frame pacing: stage now paces at 60 fps on fast displays
- Visualizer resize: stop stage loop from multiplying on resize
- Settings IPC: send plain scope copies across IPC to avoid serialization issues
- Build: extract flac zip with Windows' bsdtar for better compatibility

### Performance
- Moved Updraft, Trace, and Whorl visualizers to WebGL2 tier for better performance
- WebGL2 2D luminance sampling now asynchronous
- CPU raster option for path-heavy 2D effects (later reverted in favor of WebGL2)

## [1.1.4] - Previous release

See [GitHub Releases](https://github.com/thoughtreactordm/oscine/releases) for earlier versions.

[1.2.1]: https://github.com/thoughtreactordm/oscine/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/thoughtreactordm/oscine/compare/v1.1.4...v1.2.0
