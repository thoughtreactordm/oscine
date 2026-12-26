import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LibraryNotice, LibraryRoot, ScanSummary } from '@shared/library'

const ipc = vi.hoisted(() => ({
  library: {
    listRoots: vi.fn(),
    scanRoot: vi.fn(),
    onScanProgress: vi.fn(() => () => undefined),
    onNotice: vi.fn()
  }
}))
vi.mock('@renderer/ipc', () => ({
  library: ipc.library,
  OscineError: class OscineError extends Error {}
}))

/** The part of the store these tests touch. */
interface RootsStore {
  notice: string | null
  removePrompt: { message: string } | null
  start(): void
  rescan(rootId: number): Promise<void>
  rescanAll(): Promise<void>
  requestRemove(rootId: number): void
}

// By a name the compiler does not follow: the store imports `@renderer/ipc`,
// which belongs to the web project and is not part of the one tests are in.
const modulePath: string = '../../../src/renderer/stores/libraryRoots'
const { useLibraryRootsStore } = (await import(modulePath)) as {
  useLibraryRootsStore: () => RootsStore
}

const root = (id: number, path: string): LibraryRoot =>
  ({ id, path, trackCount: 12, addedAt: '', lastScanAt: null }) as unknown as LibraryRoot

/** What a scan resolves with: a missing folder counts itself as skipped. */
const summary = (rootId: number, filesSeen: number, filesSkipped: number): ScanSummary =>
  ({ rootId, filesSeen, filesSkipped }) as ScanSummary

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

describe('library roots', () => {
  let announce: (finding: LibraryNotice) => void

  beforeEach(async () => {
    setActivePinia(createPinia())
    ipc.library.listRoots.mockResolvedValue([
      root(1, '/mnt/usb'),
      root(2, '/mnt/nas'),
      root(3, '/music')
    ])
    ipc.library.onNotice.mockImplementation((listener: typeof announce) => {
      announce = listener
      return () => undefined
    })
    ipc.library.scanRoot.mockReset()
    useLibraryRootsStore().start()
    await flush()
  })

  it('keeps every folder’s warning when all of them are rescanned', async () => {
    ipc.library.scanRoot.mockImplementation(async (id: number) => {
      if (id === 2) announce({ message: 'Watching is limited.' } as LibraryNotice)
      return id === 3 ? summary(id, 40, 0) : summary(id, 0, 1)
    })
    const store = useLibraryRootsStore()

    await store.rescanAll()

    expect(store.notice).toContain('Could not read /mnt/usb.')
    expect(store.notice).toContain('Could not read /mnt/nas.')
    expect(store.notice).toContain('Watching is limited.')

    // The next one starts from nothing.
    ipc.library.scanRoot.mockResolvedValue(summary(1, 40, 0))
    await store.rescanAll()
    expect(store.notice).toBeNull()
  })

  it('shows only the latest warning when folders are rescanned one at a time', async () => {
    ipc.library.scanRoot.mockImplementation(async (id: number) => summary(id, 0, 1))
    const store = useLibraryRootsStore()
    await store.rescan(1)
    await store.rescan(2)
    expect(store.notice).toContain('/mnt/nas')
    expect(store.notice).not.toContain('/mnt/usb')
  })

  it('says everything that leaves the library with a folder', () => {
    const store = useLibraryRootsStore()
    store.requestRemove(1)
    for (const lost of [
      '12 tracks',
      'favorites',
      'tags',
      'play history',
      'playlist entries',
      'corrections',
      'covers'
    ]) {
      expect(store.removePrompt?.message).toContain(lost)
    }
  })
})
