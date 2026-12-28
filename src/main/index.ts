import { app, BrowserWindow, dialog, nativeTheme, powerMonitor, safeStorage, shell } from 'electron'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import type BetterSqlite3 from 'better-sqlite3'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { LibraryNotice, ReplayGainJobProgress, ScanProgress } from '@shared/library'
import { openCacheService } from './cache'
import { openDatabase } from './db'
import {
  artworkCachePath,
  artworkOriginalsPath,
  cacheDatabasePath,
  libraryDatabasePath,
  podcastsDirectoryPath,
  scrobbleCredentialsPath,
  themesDirectoryPath,
  agentTokenPath
} from './db/location'
import { SqlitePlayHistoryService } from './history/service'
import { SqliteListenService } from './listens/service'
import { rebuildTrackCounters } from './stats/counters'
import { SqliteStatsService } from './stats/service'
import { SqliteFavoriteService } from './favorites/service'
import { TagStore } from './tags/store'
import { SqliteSearchService } from './search/service'
import { emit, registerIpcHandlers, setTrustedRendererUrl } from './ipc'
import { DISCORD_APPLICATION_ID } from './discord/appId'
import { createDiscordClient } from './discord/client'
import { createPresenceArtworkResolver } from './discord/artwork'
import { createPresenceService, type PresenceService } from './discord/service'
import { discordSocketCandidates } from './discord/socketPaths'
import { connectFirstSocket } from './discord/transport'
import { WorkerArtworkImageProcessor } from './library/artworkProcessor'
import { createDerivedArtworkStore } from './library/derivedArtwork'
import { SqliteLibraryService } from './library/sqliteService'
import { createLyricsNetworkService } from './library/lyrics/network'
import { SqlitePlaylistService } from './library/playlists/service'
import { registerTrackProtocol, registerTrackScheme } from './library/trackFiles'
import { TagWritebackDiffer } from './library/writeback/differ'
import {
  TagWritebackService,
  trackAlbumResolver,
  trackPathResolver
} from './library/writeback/service'
import { createCdDrive } from './cdrip/drive'
import { createCoverArtArchiveClient } from './artwork/coverArtArchive'
import { createCoverSearchService } from './artwork/coverSearch'
import { createDiscLookup } from './cdrip/discLookup'
import { createFlacEncoder, resolveFlacBinaryPath } from './cdrip/encoder'
import { RipService, ripDestResolver } from './cdrip/service'
import { RipArtworkPicker } from './cdrip/artwork'
import { RipSessionStore } from './cdrip/sessionStore'
import { SqlitePodcastService } from './podcasts/service'
import {
  createArtistIdentityService,
  createArtistLinksService,
  createArtistRelationsService,
  createTagSuggestionService
} from './musicbrainz'
import { createNetService, createNetworkConsent } from './net'
import { createKeyringProbe, selectPasswordStore } from './passwordStore'
import { migrateUserDataDirectory } from './userDataMigration'
import { createScrobbleAccounts } from './scrobble/accounts'
import { createCredentialFileIo, createScrobbleCredentialStore } from './scrobble/credentials'
import { createScrobbleDrainWorker } from './scrobble/drain'
import { createSendingTargets } from './scrobble/enabled'
import { createNowPlayingAnnouncer } from './scrobble/nowPlaying'
import { ScrobbleOutbox } from './scrobble/outbox'
import { createScrobbleStatusService, type ScrobbleStatusService } from './scrobble/status'
import { createLastfmTarget } from './scrobble/lastfm/target'
import { createLastfmTransport } from './scrobble/lastfm/transport'
import { resolveLastfmAppKey } from './scrobble/lastfm/appKey'
import { createListenbrainzTarget } from './scrobble/listenbrainz/target'
import { createListenbrainzTransport } from './scrobble/listenbrainz/transport'
import { backfillOnboardingCompleted, SqliteSettingsService } from './settings'
import { NoctaliaSync } from './theme/noctalia'
import { FsThemeFileService } from './theme/service'
import { createArtistBiographyService, createArtistImageService } from './wikipedia'
import { resolveWindowBackground, WINDOW_BACKGROUND_KEYS } from './windowTheme'
import {
  createGitHubPublishedVersionReader,
  createUpdateService,
  loadAutoUpdater,
  replaceAppImageInPlace,
  scheduleAppImageRelaunch,
  type AppUpdateDriver
} from './update'
import { readCappedText } from './net/http'
import { OSCINE_USER_AGENT } from './net/userAgent'
import type { EpisodeDownloadProgress } from '@shared/podcasts'
import type { ScrobbleTarget } from '@shared/scrobble'
import { detectUpdateChannel, updateChannelCanSelfUpdate, type UpdateStatus } from '@shared/update'
import type { NoctaliaStatus } from '@shared/theme'
import type { AgentAccessStatus } from '@shared/agentAccess'
import type { LibraryChanged } from '@shared/libraryChanges'
import { createLibraryChangeNotifier } from './library/changes'
import {
  AUDIO_REPLAY_GAIN_COMPUTE_WHEN_MISSING,
  DISCORD_DISPLAY,
  DESKTOP_CLOSE_TO_TRAY,
  DESKTOP_OPEN_AT_LOGIN,
  DESKTOP_START_MINIMIZED,
  DISCORD_ENABLED,
  DISCORD_SHOW_ALBUM_ART,
  DISCORD_SHOW_TIMESTAMP,
  DISCORD_STATUS_TEMPLATE,
  DISCORD_WHEN_PAUSED,
  LASTFM_LOVE_ON_FAVORITE,
  THEME_COLOR_SOURCE_KEY,
  type DiscordDisplay,
  type DiscordWhenPaused,
  type SettingsChange
} from '@shared/settings'
import { createAgentAccessService, type AgentAccessService } from './mcp/agentAccess'
import { resolveBridgeLaunch } from './mcp/bridgeLaunch'
import { createJournalEntities } from './mcp/journal/entities'
import { createAgentJournal } from './mcp/journal/journal'
import { createOrganizeReads } from './mcp/organize/reads'
import { createAgentProvenance } from './mcp/journal/provenance'
import { createStageReads } from './mcp/stage/reads'
import { createAgentTokenStore } from './mcp/tokenStore'
import { utilityQueryProcess } from './mcp/query/electronProcess'
import { createQueryHost } from './mcp/query/host'
import { applyOpenAtLogin, isLoginLaunch, type LoginItemHost } from './desktop/loginItem'
import { createTrayController, type TrayController } from './desktop/tray'
import { runShutdownSteps, windowCloseAction, type QuitPhase, type ShutdownStep } from './shutdown'

const isDev = !app.isPackaged
const rendererDir = join(__dirname, '../renderer')
const indexHtml = join(rendererDir, 'index.html')

/**
 * The application window, once it exists.
 *
 * Held because the library service is constructed before it — the track
 * protocol and the IPC handlers have to be registered before the renderer can
 * load — yet both of the service's Electron dependencies need a window. They
 * reach it through this rather than through a construction-order rearrangement
 * that would leave the protocol registered late.
 */
let mainWindow: BrowserWindow | null = null

/**
 * The system tray, constructed before the window like the services above —
 * the renderer reports now-playing over IPC as soon as it loads, and the
 * settings service reports `desktop.closeToTray` writes from the start.
 */
let trayController: TrayController | null = null

/**
 * How far a real quit has got. Decides what closing the window means — see
 * `windowCloseAction`.
 */
let quitPhase: QuitPhase = 'running'

/** How the window first appears. Only a login launch with "start minimized" on is not `show`. */
type WindowStartup = 'show' | 'tray' | 'minimized'

function showMainWindow(): void {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function trayIconPath(): string {
  const windows = process.platform === 'win32'
  if (app.isPackaged) return join(process.resourcesPath, 'tray', windows ? 'tray.ico' : 'tray.png')
  return windows
    ? join(app.getAppPath(), 'build', 'icon.ico')
    : join(app.getAppPath(), 'build', 'icons', '64x64.png')
}

function loginItemHost(): LoginItemHost {
  return {
    platform: process.platform,
    isPackaged: app.isPackaged,
    execPath: process.execPath,
    appImage: process.env.APPIMAGE,
    configHome: process.env.XDG_CONFIG_HOME || join(homedir(), '.config'),
    setLoginItemSettings: (settings) => app.setLoginItemSettings(settings),
    mkdir: async (path) => {
      await mkdir(path, { recursive: true })
    },
    writeFile: (path, contents) => writeFile(path, contents, 'utf8'),
    removeFile: (path) => rm(path, { force: true })
  }
}

function syncOpenAtLogin(enabled: boolean): void {
  void applyOpenAtLogin(enabled, loginItemHost()).catch((error: unknown) => {
    console.error('[desktop] could not update the login item:', error)
  })
}

/** D1's library is folders on disk, so this is the one way tracks get in. */
async function pickMusicFolder(): Promise<string | null> {
  const options: Electron.OpenDialogOptions = {
    title: 'Add music folder',
    buttonLabel: 'Add folder',
    properties: ['openDirectory', 'createDirectory', 'dontAddToRecent']
  }

  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options)

  // Cancelling is an ordinary outcome, not an error — the contract says so.
  if (result.canceled || result.filePaths.length === 0) return null
  return result.filePaths[0]
}

/** W18-7's rip destination. Same dialog shape as add-root; a different title. */
async function pickRipDestination(): Promise<string | null> {
  const options: Electron.OpenDialogOptions = {
    title: 'Choose rip destination',
    buttonLabel: 'Choose folder',
    properties: ['openDirectory', 'createDirectory', 'dontAddToRecent']
  }

  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options)

  // Cancelling is an ordinary outcome, not an error — the contract says so.
  if (result.canceled || result.filePaths.length === 0) return null
  return result.filePaths[0]
}

/**
 * W16-10's cover ingest picker. Main opens it, reads and validates the chosen
 * file, and stores it — the renderer never sees the path or the bytes.
 */
async function pickCoverImage(): Promise<string | null> {
  const options: Electron.OpenDialogOptions = {
    title: 'Choose cover image',
    buttonLabel: 'Set cover',
    filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png'] }],
    properties: ['openFile', 'dontAddToRecent']
  }

  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options)

  // Cancelling is an ordinary outcome, not an error — the contract says so.
  if (result.canceled || result.filePaths.length === 0) return null
  return result.filePaths[0]
}

/**
 * D12's export dialog, and the only file Oscine writes outside its own data
 * directory.
 *
 * The extension is a filter rather than something enforced here: GTK will hand
 * back whatever the operator typed, and `SqlitePlaylistService` is what puts
 * `.m3u8` on a bare name, so the rule lives in one place instead of in every
 * dialog implementation.
 */
async function pickPlaylistExportFile(suggestedName: string): Promise<string | null> {
  const options: Electron.SaveDialogOptions = {
    title: 'Export playlist',
    buttonLabel: 'Export',
    defaultPath: suggestedName,
    filters: [{ name: 'M3U8 playlist', extensions: ['m3u8'] }],
    properties: ['createDirectory', 'showOverwriteConfirmation', 'dontAddToRecent']
  }

  const result = mainWindow
    ? await dialog.showSaveDialog(mainWindow, options)
    : await dialog.showSaveDialog(options)

  // Cancelling is an ordinary outcome, not an error — the contract says so.
  if (result.canceled || result.filePath === undefined || result.filePath === '') return null
  return result.filePath
}

/**
 * W8-13's profile, out and in.
 *
 * Two dialogs rather than one picker with a mode, because they are two different
 * questions to the operator — name a file, choose a file — and Electron models
 * them as two calls. The `.json` filter is a filter only: `SqliteSettingsService`
 * is what puts the extension on a bare name, so that rule stays in one place.
 */
async function pickSettingsExportFile(suggestedName: string): Promise<string | null> {
  const options: Electron.SaveDialogOptions = {
    title: 'Export settings',
    buttonLabel: 'Export',
    defaultPath: suggestedName,
    filters: [{ name: 'Oscine settings', extensions: ['json'] }],
    properties: ['createDirectory', 'showOverwriteConfirmation', 'dontAddToRecent']
  }

  const result = mainWindow
    ? await dialog.showSaveDialog(mainWindow, options)
    : await dialog.showSaveDialog(options)

  // Cancelling is an ordinary outcome, not an error — the contract says so.
  if (result.canceled || result.filePath === undefined || result.filePath === '') return null
  return result.filePath
}

async function pickSettingsImportFile(): Promise<string | null> {
  const options: Electron.OpenDialogOptions = {
    title: 'Import settings',
    buttonLabel: 'Open',
    filters: [{ name: 'Oscine settings', extensions: ['json'] }],
    properties: ['openFile', 'dontAddToRecent']
  }

  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options)

  if (result.canceled || result.filePaths.length === 0) return null
  return result.filePaths[0]
}

/**
 * A theme, out and in. Mirrors the settings pair above — a save dialog to name
 * a file, an open dialog to choose one — but filtered to `.osctheme`. The
 * extension is a filter only; `FsThemeFileService` is what puts it on a bare
 * name, so that rule lives in one place.
 */
async function pickThemeExportFile(suggestedName: string): Promise<string | null> {
  const options: Electron.SaveDialogOptions = {
    title: 'Export theme',
    buttonLabel: 'Export',
    // Anchor the dialog in the themes folder — the same folder the picker scans —
    // so an export lands where it will be found again without the operator having
    // to navigate there. A bare filename would open on the OS's last-used dir.
    defaultPath: join(themesDirectoryPath(), suggestedName),
    filters: [{ name: 'Oscine theme', extensions: ['osctheme'] }],
    properties: ['createDirectory', 'showOverwriteConfirmation', 'dontAddToRecent']
  }

  const result = mainWindow
    ? await dialog.showSaveDialog(mainWindow, options)
    : await dialog.showSaveDialog(options)

  if (result.canceled || result.filePath === undefined || result.filePath === '') return null
  return result.filePath
}

async function pickThemeImportFile(): Promise<string | null> {
  const options: Electron.OpenDialogOptions = {
    title: 'Import theme',
    buttonLabel: 'Open',
    filters: [{ name: 'Oscine theme', extensions: ['osctheme'] }],
    properties: ['openFile', 'dontAddToRecent']
  }

  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options)

  if (result.canceled || result.filePaths.length === 0) return null
  return result.filePaths[0]
}

function broadcastScanProgress(progress: ScanProgress): void {
  if (mainWindow) emit(mainWindow.webContents, 'library.scanProgress', progress)
}

function broadcastReplayGainProgress(progress: ReplayGainJobProgress): void {
  if (mainWindow) emit(mainWindow.webContents, 'library.replayGainProgress', progress)
}

function broadcastLibraryNotice(notice: LibraryNotice): void {
  if (mainWindow) emit(mainWindow.webContents, 'library.notice', notice)
}

function broadcastEpisodeDownloadProgress(progress: EpisodeDownloadProgress): void {
  if (mainWindow) emit(mainWindow.webContents, 'podcasts.downloadProgress', progress)
}

function broadcastSettingsChanged(changes: SettingsChange[]): void {
  if (mainWindow) emit(mainWindow.webContents, 'settings.changed', changes)
}

function requestListenFlush(): void {
  if (mainWindow) emit(mainWindow.webContents, 'listens.flushRequested', null)
}

/**
 * Closes the window for good at the end of a quit, and waits until it has gone.
 *
 * `close` before `destroy`, because only the first lets the page run its
 * `pagehide` handlers. A page too stuck to be closed is destroyed instead: by
 * now it has been asked for everything it holds.
 */
async function releaseWindow(): Promise<void> {
  quitPhase = 'released'
  const win = mainWindow
  if (win === null || win.isDestroyed()) return
  await new Promise<void>((resolve) => {
    const stuck = setTimeout(() => win.destroy(), 1_000)
    win.once('closed', () => {
      clearTimeout(stuck)
      resolve()
    })
    win.close()
  })
}

/**
 * Held at module scope because the two things that announce a status change —
 * a connection changing and a drain pass finishing — are both constructed
 * before the service that composes the status, and both need to reach it.
 */
let scrobbleStatus: ScrobbleStatusService | null = null

/**
 * Held at module scope for the same reason: the settings service is constructed
 * before the presence service, but its `onChanged` callback must reach presence
 * so a live `discord.*` change re-derives at once (W20-4).
 */
let presenceService: PresenceService | null = null

/**
 * The same again: a `theme.colorSource` write has to start or stop the watch,
 * and the settings service that reports it is constructed first.
 */
let noctaliaSync: NoctaliaSync | null = null

/**
 * And agent access (W24-2): `mcp.*` writes start, stop and re-gate the server
 * live, and the settings service that reports them is constructed first.
 */
let agentAccessService: AgentAccessService | null = null

function broadcastAgentAccess(status: AgentAccessStatus): void {
  if (mainWindow) emit(mainWindow.webContents, 'agentAccess.changed', status)
}

function broadcastAgentChangesets(): void {
  if (mainWindow) emit(mainWindow.webContents, 'agentChangesets.changed', null)
}

function broadcastLibraryChanged(event: LibraryChanged): void {
  if (mainWindow) emit(mainWindow.webContents, 'library.changed', event)
}

function broadcastScrobbleStatus(): void {
  if (!mainWindow || !scrobbleStatus) return
  emit(mainWindow.webContents, 'scrobble.statusChanged', [...scrobbleStatus.status().targets])
}

function broadcastUpdateStatus(status: UpdateStatus): void {
  if (mainWindow) emit(mainWindow.webContents, 'update.changed', status)
}

function broadcastNoctaliaStatus(status: NoctaliaStatus): void {
  if (mainWindow) emit(mainWindow.webContents, 'theme.noctaliaChanged', status)
}

/**
 * The one URL the renderer is ever served from: the dev server in development,
 * the packaged HTML on disk otherwise. Used both to load the window and to
 * decide which sender IPC will answer.
 */
const rendererUrl =
  isDev && process.env.ELECTRON_RENDERER_URL
    ? process.env.ELECTRON_RENDERER_URL
    : pathToFileURL(indexHtml).toString()

/**
 * `backgroundColor` is passed in rather than named here, because the colour is
 * the theme's `surface.base` resolved by the same code the renderer uses. A
 * literal in this file was what let the old one drift into claiming to match a
 * token that did not exist.
 */
function createWindow(backgroundColor: string, startup: WindowStartup): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    // The floor the responsive shell is designed down to: below it the transport
    // folds its flanking controls into a popover, the side rail reflows into a
    // band above the list, and the tab row and title bar crunch to icons. Kept
    // above a phone column on purpose — narrower than this the lists stop being
    // worth virtualizing over. Tiling WMs ignore this, which is exactly the case
    // the container-relative breakpoints exist to survive.
    minWidth: 640,
    minHeight: 600,
    show: false,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // Design section 6. These three are not negotiable; the typed preload
      // bridge in src/shared exists specifically so nothing needs them relaxed.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      // The renderer is a single application shell, never a browser.
      webviewTag: false,
      navigateOnDragDrop: false
    }
  })

  win.once('ready-to-show', () => {
    if (startup === 'tray') return
    if (startup === 'minimized') {
      // Shown without focus first: minimizing a window that was never mapped is
      // ignored by some Linux window managers, which would leave no window at all.
      win.showInactive()
      win.minimize()
      return
    }
    win.show()
  })

  // A local music player never opens a window on our own origin. Route real
  // external links to the system browser and refuse everything else.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:$/.test(new URL(url).protocol)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  // In-app routing is hash-based, so no top-level navigation should ever occur.
  // Prefix rather than origin: every file:// URL reports its origin as "null",
  // which would make an origin comparison accept any local file.
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(rendererUrl)) event.preventDefault()
  })

  // Nothing in M1 needs a device permission. Grant explicitly when something does.
  win.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(false)
  })

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(rendererUrl)
  } else {
    void win.loadFile(indexHtml)
  }

  return win
}

// The Fermata → Oscine rename moves the userData directory the whole library
// lives in, so this has to run before anything resolves a path under it — and
// before the single-instance lock, which is a set of files inside it. Inert
// after the first launch under the new name.
const relocated = migrateUserDataDirectory()
if (relocated?.status === 'moved') {
  console.info(`[oscine] migrated userData ${relocated.from} → ${relocated.to}`)
  if (relocated.setAside !== null) console.info(`[oscine] kept ${relocated.setAside}`)
} else if (relocated?.status === 'deferred') {
  console.warn(`[oscine] using ${relocated.from}, which could not be moved yet:`, relocated.error)
}

// A second instance would open a second connection to the same SQLite file
// (W2-1). Cheaper to forbid now than to debug as corruption later.
if (!app.requestSingleInstanceLock()) {
  // Say so. A bare quit here exits 0 with no output, which during development
  // is indistinguishable from a crash: `npm run dev` builds, prints "DevTools
  // listening", then vanishes. The running instance is usually a forgotten one.
  process.stderr.write(
    '[oscine] another instance already holds the single-instance lock; exiting.\n' +
      '[oscine] close the running Oscine (or its dev instance) and start again.\n'
  )
  app.quit()
} else {
  // Must happen before the app is ready, or the scheme is not privileged and
  // fetch() against it fails in ways that look like a CSP problem.
  registerTrackScheme()

  // The identity Windows attaches the SMTC now-playing card to. Without it the
  // card is labelled "Electron" and carries the wrong icon, which is the same
  // failure whether or not the app is packaged. Matches `appId` in
  // electron-builder.yml; the two disagreeing would split the identity in two.
  //
  // Deliberately *not* accompanied by `app.setName`, which is the obvious next
  // reach because Chromium is said to derive the MPRIS bus name from the
  // product name. Measured, it does not:
  // `scripts/media-session-probe.mjs` publishes
  // `org.mpris.MediaPlayer2.chromium.instance<pid>` either way. So setting it
  // would buy nothing and cost something real — `app.getPath('userData')` is
  // derived from the same value, and changing it silently relocates the library
  // database and the artwork cache (`db/location.ts`).
  //
  // Linux identity therefore comes from the desktop entry and StartupWMClass in
  // electron-builder.yml, not from the bus name. No Chromium feature switch is
  // needed for the MPRIS path on Electron 43; the probe confirms it publishes
  // unaided.
  app.setAppUserModelId('app.oscine.desktop')

  // Which credential store `safeStorage` will use, on the sessions where
  // Chromium cannot tell. Read `passwordStore.ts` before changing this — in
  // particular why it is conditional, which is that forcing the libsecret
  // backend with no keyring on disk hangs rather than fails, on this line, with
  // no window yet.
  //
  // Before `whenReady` because a command-line switch after it is a switch
  // Chromium has already finished reading.
  const passwordStore = selectPasswordStore({
    platform: process.platform,
    env: process.env,
    homeDirectory: homedir(),
    probe: createKeyringProbe()
  })
  if (passwordStore !== null) app.commandLine.appendSwitch('password-store', passwordStore)

  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows()
    if (win) {
      if (win.isMinimized()) win.restore()
      // `show` as well: with the tray up the window may be hidden, not minimized,
      // and launching Oscine again is the one way back that needs no tray.
      win.show()
      win.focus()
    }
  })

  void app.whenReady().then(async () => {
    const filePath = libraryDatabasePath()
    let db: BetterSqlite3.Database
    let listensMoved: boolean

    try {
      const opened = openDatabase(filePath)
      db = opened.db
      const { from, to, applied } = opened.migration
      listensMoved = applied.some((migration) => migration.touchesListens === true)
      console.info(
        applied.length === 0
          ? `[db] ${filePath} — schema v${to}, up to date`
          : `[db] ${filePath} — migrated v${from} to v${to} (${applied
              .map((migration) => migration.name)
              .join(', ')})`
      )
    } catch (error) {
      // Without a library there is no application, so fail visibly rather than
      // opening a window that cannot answer a single query.
      dialog.showErrorBox(
        'Oscine could not open its library',
        `${filePath}\n\n${error instanceof Error ? error.message : String(error)}`
      )
      app.quit()
      return
    }

    // Constructed here, before every other service and long before the window,
    // because that is the property the main-side store exists for: its load is
    // synchronous, so anything below this line can read a durable setting to
    // decide how to build itself. Notices are logged rather than thrown — a
    // library whose settings are damaged still opens, with defaults.
    const settings = new SqliteSettingsService({
      db,
      pickExportFile: pickSettingsExportFile,
      pickImportFile: pickSettingsImportFile,
      appVersion: app.getVersion(),
      onChanged: (changes) => {
        broadcastSettingsChanged(changes)
        // The window paints its own background; a theme write has to reach it
        // as well as the renderer, or the frame behind a resize stays the old
        // colour until relaunch.
        if (changes.some((change) => WINDOW_BACKGROUND_KEYS.includes(change.key))) {
          applyWindowBackground()
        }
        // Switching the colour source starts or stops the watch; the status it
        // publishes is what repaints, window background included.
        if (changes.some((change) => change.key === THEME_COLOR_SOURCE_KEY)) {
          noctaliaSync?.sync()
        }
        // A live `discord.*` change re-derives presence now, rather than
        // waiting for the next track (W20-4). Harmless until W20-3 registers the
        // descriptors — no `discord.*` change can fire before then.
        presenceService?.onSettingsChanged(changes)
        // `mcp.enabled`/`mcp.port` start or stop the listener; a capability
        // switch re-gates every open session's tools (W24-2).
        agentAccessService?.onSettingsChanged(changes)
        for (const change of changes) {
          if (change.key === DESKTOP_CLOSE_TO_TRAY)
            trayController?.setEnabled(change.value === true)
          if (change.key === DESKTOP_OPEN_AT_LOGIN) syncOpenAtLogin(change.value === true)
        }
      }
    })

    const applyWindowBackground = (): void => {
      mainWindow?.setBackgroundColor(
        resolveWindowBackground(
          settings,
          nativeTheme.shouldUseDarkColors,
          noctaliaSync?.palette() ?? null
        )
      )
    }
    for (const notice of settings.loadNotices()) {
      console.warn(`[settings] ${notice.key}: ${notice.reason}`)
    }

    // Themes travel as their own `.osctheme` files, out of the settings profile.
    // Reads the three theme keys off `settings` to export; only ever moves files.
    const themeFiles = new FsThemeFileService({
      settings,
      themesDir: themesDirectoryPath(),
      pickExportFile: pickThemeExportFile,
      pickImportFile: pickThemeImportFile,
      appVersion: app.getVersion()
    })

    // Linux desktop colours. Before the window, so its first background is
    // already the desktop's; reads the palette file and never writes Noctalia's
    // configuration except through the explicit setup request.
    const noctalia = new NoctaliaSync({
      enabled: () => settings.get<string>(THEME_COLOR_SOURCE_KEY) === 'noctalia',
      onChanged: (status) => {
        broadcastNoctaliaStatus(status)
        applyWindowBackground()
      }
    })
    noctaliaSync = noctalia
    noctalia.sync()

    // D-ONB-7: an existing install must not be dropped into the wizard. Runs
    // while the key is still unset, and only writes `true` — a fresh directory
    // is left at the default `false`. See `settings/onboarding.ts`.
    backfillOnboardingCompleted(db, settings)

    // Built from `settings` rather than given a copy of the consent flag: the
    // gate reads it live, so switching it off stops fetching without a restart
    // and without an invalidation path to get wrong. See `net/consent.ts`.
    const net = createNetService(settings)

    // The same live-read gate `net`'s client bakes in, as a free-standing object
    // for the two sockets that do not go through that client: podcast Discover's
    // catalogue fetches and the catalogue-artwork proxy. Reading `settings`
    // rather than a copied flag keeps "re-enabling takes effect without a
    // restart" true here too (W9-5).
    const networkConsent = createNetworkConsent(settings)

    // D19's accounts. Built from `net`'s limiter and scope registry rather than
    // from its client, because scrobbling is the one caller outside D14's
    // consent gate and the gate is baked into a client at construction — the
    // argument for that exemption is at the top of `scrobble/lastfm/transport.ts`
    // and in D19, and it is the one thing to read before changing this.
    //
    // `safeStorage` is handed in rather than imported by the store, so the store
    // is testable without a keyring. It is also the first use of `safeStorage`
    // anywhere in Oscine: `scrobble/credentials.ts` is the pattern.
    //
    const scrobbleCredentials = createScrobbleCredentialStore({
      sealer: safeStorage,
      io: createCredentialFileIo(scrobbleCredentialsPath())
    })

    // Held as an array as well as handed to the accounts service, because three
    // other things need the targets themselves rather than the connections the
    // service reports: the drain worker, the listen commit's enqueue, and the
    // now-playing announcer. All three read it through a function rather than
    // capturing it, so connecting an account mid-session reaches them.
    const scrobbleTargets: readonly ScrobbleTarget[] = [
      createLastfmTarget({
        transport: createLastfmTransport({
          limiter: net.limiter,
          scopes: net.scopes,
          // Resolved per call, so pasting an override in Settings takes effect
          // without a restart — the same live-read rule as the consent gate.
          sharedSecret: () => resolveLastfmAppKey(settings)?.apiSecret ?? ''
        }),
        credentials: scrobbleCredentials,
        settings,
        openExternal: (url) => shell.openExternal(url)
      }),
      // The second target, and the abstraction's test (D19): no app key, no
      // signature, no shared secret — a user token carried in a header and a
      // batch limit twenty times Last.fm's. It shares the limiter and scope
      // registry so per-host spacing and `cancelScope('scrobble')` cover both,
      // and it needs no `settings` because there is no shipped credential to
      // override.
      createListenbrainzTarget({
        transport: createListenbrainzTransport({
          limiter: net.limiter,
          scopes: net.scopes
        }),
        credentials: scrobbleCredentials
      })
    ]

    // W11-7's pause switch, applied in exactly one place. Every consumer that
    // *sends* — the drain, the now-playing announcer, the listen commit's
    // enqueue, the loved push — takes its targets through this rather than
    // through the array above, so "off" means off for all four rather than for
    // the three somebody remembered. See `scrobble/enabled.ts`, including why
    // the accounts service keeps the unfiltered list.
    const sendingTargets = createSendingTargets({
      targets: () => scrobbleTargets,
      getBoolean: (key) => settings.get<boolean>(key)
    })

    // Persist first, submit second — the queue is the durable record, and the
    // worker is the only thing that reads it. Started below, after the handlers
    // are registered, rather than here: a drain competing with the first paint
    // is a network round trip nobody is waiting for.
    const scrobbleOutbox = new ScrobbleOutbox(db)
    const scrobbleDrain = createScrobbleDrainWorker({
      outbox: scrobbleOutbox,
      targets: sendingTargets,
      // Once per pass, and the pane re-reads the count itself. This is what
      // makes "unplug the network and watch it grow, plug it back in and watch
      // it empty" a thing that happens without anybody pressing anything.
      onPass: () => broadcastScrobbleStatus()
    })
    const nowPlaying = createNowPlayingAnnouncer({ targets: sendingTargets })

    const scrobble = createScrobbleAccounts({
      targets: scrobbleTargets,
      onLeaving: (target, username) => scrobbleOutbox.adopt(target, username),
      onChanged: () => {
        broadcastScrobbleStatus()
        // Connecting an account is the moment a queue that has been filling up
        // for a target nobody was signed into becomes sendable. Waking here
        // saves the operator the backstop interval watching a depth that ought
        // to be falling.
        void scrobbleDrain.wake()
      }
    })

    // The three reads the pane needs, joined once. See `scrobble/status.ts` for
    // why this is not a method on the accounts service.
    scrobbleStatus = createScrobbleStatusService({
      accounts: scrobble,
      outbox: scrobbleOutbox,
      drain: scrobbleDrain
    })

    // Opened here rather than lazily on the first lookup so that a cache which
    // has to be rebuilt is rebuilt at startup, where the log line is next to the
    // library's, instead of in the middle of the operator opening a deck.
    //
    // Not passed to `createNetService`: the cache sits between the client and
    // its callers, never inside it. W7-9 takes both.
    const cache = openCacheService(cacheDatabasePath())

    // W20-4/W20-5: presence, the Rich Presence sibling of the now-playing
    // announcer, hanging off the same moment. The socket lives here in main (the
    // renderer opens none — the invariant), behind the W20-2 client so a missing
    // Discord is a quiet retry, never a throw (R12). The five `discord.*`
    // descriptors (W20-3) are resolved fresh on every derivation, so a toggle
    // takes effect live — and `onChanged` above re-derives the moment one flips,
    // without waiting for the next track. Created here, after `cache`, so the
    // album-art resolver (W20-5) can share the cache and net layers the cover-art
    // surfaces use; the cover lookup rides the `discord` net scope, and a skip's
    // `cancelScope('discord')` abandons whatever hop is in flight.
    const discordClient = createDiscordClient({
      clientId: DISCORD_APPLICATION_ID,
      connect: connectFirstSocket,
      candidates: () => discordSocketCandidates({ platform: process.platform, env: process.env })
    })
    const presenceArtwork = createPresenceArtworkResolver({ client: net.client, cache })
    const presence = createPresenceService({
      client: discordClient,
      settings: () => ({
        enabled: settings.get<boolean>(DISCORD_ENABLED),
        display: settings.get<DiscordDisplay>(DISCORD_DISPLAY),
        statusTemplate: settings.get<string>(DISCORD_STATUS_TEMPLATE),
        showAlbumArt: settings.get<boolean>(DISCORD_SHOW_ALBUM_ART),
        showTimestamp: settings.get<boolean>(DISCORD_SHOW_TIMESTAMP),
        whenPaused: settings.get<DiscordWhenPaused>(DISCORD_WHEN_PAUSED)
      }),
      resolveCoverArt: (track) => presenceArtwork.resolve(track),
      cancelCoverArt: () => {
        net.cancelScope('discord')
      }
    })
    presenceService = presence

    // R5's resolver, on the library connection and between the two above it. It
    // owns two columns of `artists` and reads nothing else, so it is its own
    // service rather than a method on the library — the same arrangement the
    // playlist and trail services use.
    const artists = createArtistIdentityService({ db, client: net.client, cache })

    // D14's second source, downstream of the first: it reads the MBID the
    // resolver wrote and never searches by name, so a wrong identity produces a
    // wrong biography and a corrected one produces the right biography, with no
    // second opinion in between. `locale` is a getter because `app.getLocale()`
    // is only meaningful after `ready`, which this is inside — but the operator
    // can change it under a running app, and a captured string would not notice.
    const biographies = createArtistBiographyService({
      db,
      client: net.client,
      cache,
      locale: () => app.getLocale()
    })

    // D14's third source, and the only one that reads the library back. It is
    // downstream of the resolver in exactly the way the biography is — the MBID
    // comes off the `artists` row, never from the renderer — and it needs the
    // same connection twice over, because the intersection it draws is between
    // a MusicBrainz document and the `artists` table itself.
    const relations = createArtistRelationsService({ db, client: net.client, cache })

    // D14's fourth source and the only one that ends outside the app: the
    // `url-rels` half of the same MusicBrainz document `relations` reads the
    // `artist-rels` half of, downstream of the resolver in the same strict way.
    // It needs the database only to read the MBID off the `artists` row — there
    // is no library to intersect a homepage against — so unlike `relations` it
    // does not touch the `artists` table a second time.
    const links = createArtistLinksService({ db, client: net.client, cache })

    // One artwork worker for library albums and podcast covers — a second
    // WorkerArtworkImageProcessor was racing the same native sharp module and
    // silently dropping podcast thumbs.
    const artworkProcessor = new WorkerArtworkImageProcessor()

    // D14's fourth source, and the only one that writes outside `cache.db`. The
    // picture goes into the shared thumbnail cache below; only its hash and its
    // Commons credit are cached here, which is what keeps this a decoration the
    // operator can delete rather than a second blob store.
    const images = createArtistImageService({
      db,
      client: net.client,
      cache,
      artwork: createDerivedArtworkStore({
        cacheDir: artworkCachePath(),
        processor: artworkProcessor
      }),
      locale: () => app.getLocale()
    })

    const ripArtwork = new RipArtworkPicker(
      pickCoverImage,
      createDerivedArtworkStore({
        cacheDir: artworkCachePath(),
        processor: artworkProcessor
      })
    )

    // Tier 3 of the lyrics chain (W17-4): LRCLIB behind the shared client and
    // cache, on its own 'lyrics' scope. One more D14 source, no new HTTP stack.
    const lyricsNetwork = createLyricsNetworkService({ client: net.client, cache })

    // D36.9 — one notifier for every write service that can change what the
    // renderer is showing: playlists, both correction layers and user tags.
    // Each committed service call becomes one `library.changed`, whoever made it.
    const libraryChanges = createLibraryChangeNotifier({ emit: broadcastLibraryChanged })

    const library = new SqliteLibraryService({
      db,
      changes: libraryChanges,
      lyricsNetwork,
      artworkCacheDir: artworkCachePath(),
      artworkOriginalsDir: artworkOriginalsPath(),
      artworkProcessor,
      // The half of the arrangement above that the library owns: its prune
      // walks the thumbnail directory and deletes what nothing references, and
      // an artist photograph is referenced from a database it cannot see. Built
      // before the library so this is a plain function reference rather than a
      // late-bound hole.
      externalArtworkReferences: () => [
        ...images.referencedHashes(),
        ...ripArtwork.referencedHashes()
      ],
      pickFolder: pickMusicFolder,
      pickImageFile: pickCoverImage,
      onProgress: broadcastScanProgress,
      onNotice: broadcastLibraryNotice,
      onReplayGainProgress: broadcastReplayGainProgress,
      // Read at the moment the job is asked for, not now: main resolves durable
      // settings before the window exists, and this one can be turned off from
      // the settings view while the app is running.
      canComputeReplayGain: () => settings.get<boolean>(AUDIO_REPLAY_GAIN_COMPUTE_WHEN_MISSING.key)
    })

    // Its own service on the same connection: playlists own two tables the
    // library layer never touches, and the library owns the rest.
    const playlists = new SqlitePlaylistService({
      db,
      pickExportFile: pickPlaylistExportFile,
      changes: libraryChanges
    })

    // And the same again for the trail, which owns one table and reads the
    // library's tracks only through the shared projection.
    //
    // D19's now-playing hangs off it (W11-5). The trail's row *is* the
    // transport-commit moment, so announcing from anywhere else would be a
    // second definition of when a track started.
    const history = new SqlitePlayHistoryService({
      db,
      onRecorded: (entry) => nowPlaying.announce(entry.track)
    })

    // The listens log (D17). Same connection, its own two tables, and the
    // renderer-facing half of the quit-time flush handed in — see `before-quit`.
    //
    // The outbox goes in with it so the queue row is written inside the listen's
    // own transaction (W11-5); the wake is outside it, because a drain is a
    // network round trip and the write must not hold a lock through one.
    const listens = new SqliteListenService({
      db,
      requestFlush: requestListenFlush,
      scrobble: { outbox: scrobbleOutbox, targets: sendingTargets },
      onCommitted: () => void scrobbleDrain.wake()
    })

    // The statistics engine, and today the one thing in it that is not a query:
    // the rebuild of the two counter columns that cache the log.
    const stats = new SqliteStatsService({ db })

    // Agent access (oscine-mcp → D36.1, W24-2). Off by default, and nothing
    // listens while `mcp.enabled` is off: the first sync below is a no-op then.
    // The token is sealed with `safeStorage` like D19's credentials, in a file
    // of its own, and is only touched once the operator has turned access on.
    const queryHost = createQueryHost({ spawn: utilityQueryProcess(filePath) })

    // User tags (W15). Same connection, its own tables, no network: coining and
    // applying a tag is a local write, and D7 keeps it there — v1 never touches
    // the file's own genre frames. Rescan-safe by the W15-1 schema, so the store
    // is just handed the connection and asked nothing more. Built here because
    // the agent journal below restores user tags through it.
    const tags = new TagStore(db, libraryChanges)

    // The agent change journal (W24-6, D36.6): every agent write is recorded
    // with its before and after, and restored only through the services a
    // manual edit uses — so it needs them all, and the change notifier, to
    // revert as one `library.changed`.
    // W16-6 — the staged tag write-back review's main half. It flushes the
    // correction layers `tags` and the override rows own back into the actual
    // file tags through the atomic engine (W16-2/W16-4), reading each file fresh
    // so the diff and the write both reconcile out-of-band edits rather than
    // clobber them (R7). The renderer scopes a review to a track set and never
    // sees a path.
    const tagWriteback = new TagWritebackService({
      differ: new TagWritebackDiffer(db),
      resolvePath: trackPathResolver(db),
      // The review's default is every unwritten correction (W16-6), and a flush
      // retires the overrides it lands so the track leaves the list.
      pendingTrackIds: () => library.pendingWritebackTrackIds(),
      retire: (trackId, fields, readAt) => library.retireWrittenOverrides(trackId, fields, readAt),
      // W16-11: the cover is resolved from the override store at apply time,
      // never from bytes the review held (R7, same discipline as the text fields).
      resolveArtwork: (trackId) => library.artworkWriteIntent(trackId),
      // The per-file retires above each announce; one event for the whole flush.
      batch: (fn) => libraryChanges.batch(fn),
      // W24-8: rows whose correction an agent changeset left are badged in the
      // review — a join against the journal at load time (D36.6). Late-bound:
      // the journal's entities are built below, from services built above.
      provenance: (trackIds) => agentProvenance.forTracks(trackIds),
      // W25-6: the album a staged ReplayGain album gain belongs to, so the
      // review can warn when a selection splits one (oscine-replaygain R21).
      albumOf: trackAlbumResolver(db)
    })

    const journalEntities = createJournalEntities({
      db,
      playlists: playlists.edits,
      overrides: library.overrideEdits,
      tags
    })
    const agentProvenance = createAgentProvenance({ db, entities: journalEntities })
    const agentJournal = createAgentJournal({
      db,
      entities: journalEntities,
      changes: libraryChanges,
      onChanged: broadcastAgentChangesets
    })
    const agentAccess = createAgentAccessService({
      settings,
      tokens: createAgentTokenStore({
        sealer: safeStorage,
        io: createCredentialFileIo(agentTokenPath())
      }),
      // The same services IPC calls (D36.3), which is why this waits for them.
      // `query` is the exception that proves it: agent SQL runs in its own
      // process on a confined read-only connection, never on `db` (D36.4, R19).
      // Nothing is spawned until an agent first queries.
      tools: {
        library,
        playlists,
        stats,
        history,
        query: queryHost,
        journal: agentJournal,
        // Organize (W24-7): the same playlist service and tag store IPC uses.
        organize: { playlists, edits: playlists.edits, tags, reads: createOrganizeReads(db) },
        // Stage corrections (W24-8): the override services IPC calls, and the
        // review's preview — never its apply (D36.5).
        stage: {
          library,
          edits: library.overrideEdits,
          writeback: tagWriteback,
          reads: createStageReads(db)
        }
      },
      version: app.getVersion(),
      onStatusChanged: broadcastAgentAccess
    })
    agentAccessService = agentAccess
    void agentAccess.sync()

    // Favorites (D18), and the loved push (W11-6). Same connection, one table,
    // and still no network of its own: hearting a track is complete before
    // anything is pushed anywhere. The push is the listen commit's arrangement
    // exactly — the outbox goes in so the queue row is written inside the
    // heart's own transaction, and the wake is outside it, because a drain is a
    // network round trip and the write must not hold a lock through one.
    //
    // `lovePushEnabled` is read here, per gesture, rather than captured: the
    // operator can turn it off between one click and the next, and W8 applies a
    // settings write immediately.
    const favorites = new SqliteFavoriteService({
      db,
      scrobble: {
        outbox: scrobbleOutbox,
        targets: sendingTargets,
        lovePushEnabled: () => settings.get<boolean>(LASTFM_LOVE_ON_FAVORITE)
      },
      onChanged: () => void scrobbleDrain.wake()
    })

    // W15-4 — the tag suggestions D14's fifth source. It resolves the playing
    // track's artist MBID off the `artists` row, looks the artist's genres and
    // tags up through the same gate `relations` and `links` use, and dedups the
    // result against the local editor `tags` owns — so a suggestion is only ever
    // offered when it is neither on the file nor already the operator's, and the
    // whole networked half is silent when consent is off.
    const tagSuggestions = createTagSuggestionService({ db, client: net.client, cache, tags })

    // W6-6 — manual in-app updates. The driver is loaded only for the two
    // installs that actually self-update (NSIS, AppImage). A `.deb` never sees
    // it, which is what keeps electron-updater's DebUpdater (sudo `dpkg -i`)
    // off this path. Dev never constructs it either, so `npm run dev` does not
    // touch GitHub.
    const updateChannel = detectUpdateChannel({
      isPackaged: app.isPackaged,
      platform: process.platform,
      appImagePath: process.env.APPIMAGE
    })
    let updater: AppUpdateDriver | null = null
    if (updateChannelCanSelfUpdate(updateChannel)) {
      // A driver that fails to load costs the operator self-update, not the
      // app: the service reports it on the next Check.
      try {
        updater = await loadAutoUpdater()
      } catch (error) {
        console.error('[update] could not load electron-updater', error)
      }
    }
    const updates = createUpdateService(
      {
        isPackaged: app.isPackaged,
        platform: process.platform,
        appImagePath: process.env.APPIMAGE,
        currentVersion: app.getVersion(),
        updater,
        installAppImage: (downloadedFile) => {
          const appImagePath = process.env.APPIMAGE
          if (!appImagePath) throw new Error('APPIMAGE is not set.')
          replaceAppImageInPlace({ downloadedFile, appImagePath, pid: process.pid })
          scheduleAppImageRelaunch({
            appImagePath,
            pid: process.pid,
            argv: process.argv,
            env: process.env
          })
          app.quit()
        },
        readPublishedVersion: createGitHubPublishedVersionReader({
          platform: process.platform,
          userAgent: OSCINE_USER_AGENT,
          readText: readCappedText
        })
      },
      broadcastUpdateStatus
    )

    // W18-5 — the CD-rip session. Lazy native load, fake-drive tests, and the
    // encoder binary resolved from the packaged extraResources layout or the
    // repo-relative vendor copy. Lookup is on the same service so the Tools
    // pane's metadata match (W18-6) does not grow a second orchestrator.
    // W7-15's Cover Art Archive client, shared by both cover-art surfaces: the
    // rip prep (W7-16) that primes a matched release's front, and the edit-time
    // picker (W7-17) below. One client on the 'cover-art' scope, kept apart from
    // the rip's own 'cdrip' scope.
    const coverArt = createCoverArtArchiveClient({ client: net.client, cache })

    const rip = new RipService({
      drive: createCdDrive(),
      lookup: createDiscLookup({ client: net.client, cache }),
      encoder: createFlacEncoder({
        binaryPath: resolveFlacBinaryPath({
          isPackaged: app.isPackaged,
          resourcesPath: process.resourcesPath,
          appRoot: app.getAppPath()
        })
      }),
      resolvePath: ripDestResolver(db),
      ingest: (rootId, absPaths) => library.ingestRippedFiles(rootId, absPaths),
      artwork: ripArtwork,
      // W7-16: the matched release's front cover, primed into the draft slot.
      coverArt,
      sessions: new RipSessionStore(db)
    })

    // W7-17: the edit-time network cover picker for tracks already in the
    // library. Finds a release group for an indexed track (which carries no
    // release MBID), resolves its front through the shared client, adds iTunes
    // as the fallback, and stages a pick through the ordinary `setCover` ingest —
    // so a network cover is an override indistinguishable from a file pick.
    const coverSearch = createCoverSearchService({
      client: net.client,
      coverArt,
      setCover: (trackIds, bytes, mime) => library.setArtworkFromBytes(trackIds, bytes, mime)
    })

    // The command palette's finder (D23). Same connection, no tables of its own
    // and no network: it reuses `tracks_fts` for tracks and a light LIKE over
    // the small entity sets, and reaches nothing but this database.
    const search = new SqliteSearchService({ db })

    // A migration is the one moment `listens` can move without the listen commit
    // maintaining the cache alongside it, so the flag it declares is honoured
    // here, at startup, before the window can sort by a stale play count.
    // Synchronous and blocking on purpose: it is one grouped pass, and a window
    // that opened first would render the numbers this is about to correct.
    if (listensMoved) {
      const repaired = rebuildTrackCounters(db)
      console.info(
        `[stats] counters rebuilt after a listens migration — ` +
          `${repaired.tracksChanged} of ${repaired.tracksScanned} tracks corrected ` +
          `from ${repaired.listensCounted} listens`
      )
    }

    const podcasts = new SqlitePodcastService({
      db,
      podcastsRoot: podcastsDirectoryPath(),
      artworkCacheDir: artworkCachePath(),
      consent: networkConsent,
      artworkProcessor,
      onDownloadProgress: broadcastEpisodeDownloadProgress
    })

    // What a quit has to finish, in the order it has to happen. Anything that
    // must reach the disk before the process ends is a step here: each is waited
    // for up to its limit, and one that fails or hangs costs only itself. See
    // `shutdown.ts`.
    const shutdownSteps: readonly ShutdownStep[] = [
      // Before anything else, and before the database closes under it. Stopping
      // the timer does not abandon a pass in flight — the net scope does that,
      // which is what `'scrobble'` is in `NET_SCOPES` for. Nothing is lost
      // either way: the rows are durable and persist-first means an abandoned
      // drain costs a retry, never a scrobble.
      {
        name: 'scrobble queue',
        run: async () => {
          scrobbleDrain.stop()
          net.cancelScope('scrobble')
          await scrobbleDrain.close()
        }
      },
      {
        name: 'CD rip',
        run: async () => {
          net.cancelScope('cdrip')
          await rip.suspend()
        }
      },
      // Take presence down and disconnect the Discord socket before the window
      // and database go, so a closed Oscine leaves no stale "Playing" card (W20-4).
      { name: 'Discord presence', run: () => presence.stop() },
      { name: 'desktop colours', run: () => noctalia.stop() },
      { name: 'tray', run: () => trayController?.destroy() },

      // The one step that needs the page alive and the database open at the
      // same time. The accumulator holds the in-flight listen in the renderer,
      // so a quit mid-track would otherwise lose one that had already crossed
      // the threshold. Bounded and never rejecting — see the service; a renderer
      // that cannot answer does not get to keep the app open.
      // One that has crashed is not asked at all.
      {
        name: 'listen in progress',
        run: () =>
          mainWindow === null || mainWindow.webContents.isCrashed() ? undefined : listens.flush()
      },
      // The page goes next, while there is still a database to answer it: it
      // saves the last of its settings on the way out.
      { name: 'window', run: releaseWindow },

      // No agent call may start against a database that is about to close.
      { name: 'agent access', run: () => agentAccess.stop() },
      { name: 'agent queries', run: () => queryHost.close() },

      // A tag write-back finishes the file it is on and records it as written.
      { name: 'tag write-back', run: () => tagWriteback.close(), limitMs: 15_000 },
      // An agent's write or revert finishes the change it is on, record and all.
      { name: 'agent journal', run: () => agentJournal.close() },

      // Then wait for worker termination before closing SQLite. This avoids
      // both a native worker keeping the app alive and a final checkpoint
      // racing a closed database connection. A scan in progress is waited for
      // as well, but not to the end of a large library: it writes in whole
      // transactions and picks up where it stopped at the next start.
      { name: 'library', run: () => library.close(), limitMs: 10_000 },

      // Every step that writes to the library belongs above this line.
      { name: 'library database', run: () => db.close() },
      // The disposable database last, where it cannot hold up the close that
      // matters: a cache that will not shut cleanly is a file we would delete
      // anyway.
      { name: 'cache database', run: () => cache.close() }
    ]

    let readyToQuit = false
    app.on('before-quit', (event) => {
      if (readyToQuit) return
      event.preventDefault()
      if (quitPhase !== 'running') return
      quitPhase = 'flushing'
      // Gone from the screen at once, as a closed window should be, however long
      // the steps take. Hidden is still loaded, which is what they need.
      mainWindow?.hide()
      void runShutdownSteps(shutdownSteps).finally(() => {
        readyToQuit = true
        app.quit()
      })
    })

    trayController = createTrayController({
      iconPath: trayIconPath(),
      isWindowVisible: () => mainWindow?.isVisible() === true && !mainWindow.isMinimized(),
      showWindow: showMainWindow,
      hideWindow: () => mainWindow?.hide(),
      send: (command) => {
        // Going to a view means wanting to see it; the transport items do not.
        if (command.kind === 'navigate') showMainWindow()
        if (mainWindow) emit(mainWindow.webContents, 'tray.command', command)
      },
      quit: () => app.quit()
    })

    setTrustedRendererUrl(rendererUrl)
    registerTrackProtocol(library, artworkCachePath(), networkConsent, podcasts)
    registerIpcHandlers(
      library,
      playlists,
      podcasts,
      settings,
      themeFiles,
      history,
      listens,
      stats,
      favorites,
      net,
      scrobble,
      scrobbleStatus,
      artists,
      biographies,
      relations,
      images,
      links,
      search,
      tags,
      tagSuggestions,
      tagWriteback,
      updates,
      rip,
      pickRipDestination,
      coverSearch,
      // W20-4: presence's main-side sink — the service that maps the signal to a
      // Discord activity and drives the client, in place of W20-1's no-op stub.
      presence,
      noctalia,
      agentAccess,
      agentJournal,
      // W24-10: resolved on request, so an AppImage's stable copy of the bridge
      // is refreshed the first time Settings asks after an update.
      () => {
        try {
          return resolveBridgeLaunch({
            isPackaged: app.isPackaged,
            execPath: process.execPath,
            resourcesPath: process.resourcesPath,
            appRoot: app.getAppPath(),
            appImage: process.env.APPIMAGE,
            stableDir: join(app.getPath('userData'), 'mcp')
          })
        } catch (error) {
          console.error('[mcp] could not place the stdio bridge:', error)
          return null
        }
      },
      (state) => trayController?.setNowPlaying(state)
    )

    // On app start, per W11-2: a queue that filled up while the machine was
    // offline drains as soon as there is something to drain it with. After the
    // handlers so that the first pass cannot race the window's own first
    // queries for the write lock, and harmless when nobody has ever signed in —
    // it finds no connected target and goes back to sleep.
    scrobbleDrain.start()

    const closeToTray = settings.get<boolean>(DESKTOP_CLOSE_TO_TRAY)
    const openAtLogin = settings.get<boolean>(DESKTOP_OPEN_AT_LOGIN)
    const startHidden =
      openAtLogin && settings.get<boolean>(DESKTOP_START_MINIMIZED) && isLoginLaunch(process.argv)
    mainWindow = createWindow(
      resolveWindowBackground(settings, nativeTheme.shouldUseDarkColors, noctalia.palette()),
      startHidden ? (closeToTray ? 'tray' : 'minimized') : 'show'
    )
    trayController.setEnabled(closeToTray)
    // Re-applied every launch so the entry follows a moved AppImage (see loginItem.ts).
    syncOpenAtLogin(openAtLogin)

    // Close-to-tray: while the icon is up, the close button hides the window and
    // playback carries on. Without it, closing the window is quitting (D10), and
    // goes through `before-quit` while the page is still there to be asked.
    mainWindow.on('close', (event) => {
      const action = windowCloseAction({
        phase: quitPhase,
        trayActive: trayController?.active === true
      })
      if (action === 'close') return
      event.preventDefault()
      if (action === 'hide') mainWindow?.hide()
      else if (action === 'quit') app.quit()
    })
    mainWindow.on('show', () => trayController?.refresh())
    mainWindow.on('hide', () => trayController?.refresh())
    mainWindow.on('minimize', () => trayController?.refresh())
    mainWindow.on('restore', () => trayController?.refresh())
    // Logging off or shutting down must not be blocked by a close that hides.
    // `session-end` is Windows-only; `shutdown` covers Linux.
    // Both start the ordinary quit; how much of it Windows allows is up to
    // Windows, and the database is safe to be stopped at any point.
    mainWindow.on('session-end', () => {
      app.quit()
    })
    // Linux holds the shutdown for a few seconds if asked, which is what the
    // steps above need. The parameter is documented and missing from the types.
    powerMonitor.on('shutdown', (event?: { preventDefault?: () => void }) => {
      event?.preventDefault?.()
      app.quit()
    })
    // The other way the answer changes: the OS flips while the preference is
    // `system`.
    nativeTheme.on('updated', applyWindowBackground)
    mainWindow.on('maximize', () => {
      if (mainWindow) emit(mainWindow.webContents, 'window.maximizedChange', true)
    })
    mainWindow.on('unmaximize', () => {
      if (mainWindow) emit(mainWindow.webContents, 'window.maximizedChange', false)
    })
    mainWindow.on('enter-full-screen', () => {
      if (mainWindow) emit(mainWindow.webContents, 'window.fullScreenChange', true)
    })
    mainWindow.on('leave-full-screen', () => {
      if (mainWindow) emit(mainWindow.webContents, 'window.fullScreenChange', false)
    })
    void library.initialize().catch((error: unknown) => {
      console.error('[scan] startup reconciliation failed:', error)
    })
    mainWindow.on('closed', () => {
      mainWindow = null
    })
  })

  // D10 scopes Oscine to Windows and Linux, where closing the last window
  // means quitting.
  app.on('window-all-closed', () => {
    app.quit()
  })
}
