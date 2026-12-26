import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../../../src/main/db'
import { SqlitePodcastService } from '../../../src/main/podcasts/service'

/**
 * Downloads against everything else that can happen to a show while they run:
 * renames, unsubscribes, refreshes, and the auto-download fill.
 */

let dir: string
let root: string
let db: Database.Database
let podcasts: SqlitePodcastService
let host: ReturnType<typeof fakeHost>

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oscine-podcast-downloads-'))
  root = join(dir, 'podcasts')
  db = openDatabase(join(dir, 'library.db')).db
  host = fakeHost()
  podcasts = new SqlitePodcastService({
    db,
    podcastsRoot: root,
    artworkCacheDir: join(dir, 'artwork'),
    fetchImpl: host.fetch
  })
})

afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

/** Feeds and audio by URL. A held URL sends its headers, then waits. */
function fakeHost() {
  const feeds = new Map<string, string>()
  const held = new Map<string, Promise<void>>()
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    await (url.endsWith('.mp3') ? undefined : held.get(url))
    const feed = feeds.get(url)
    if (feed !== undefined) return new Response(feed, { status: 200 })
    if (!url.endsWith('.mp3')) return new Response('missing', { status: 404 })
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        const abort = (): void => controller.error(new DOMException('aborted', 'AbortError'))
        if (init?.signal?.aborted) return abort()
        init?.signal?.addEventListener('abort', abort)
        await held.get(url)
        if (init?.signal?.aborted) return
        // The body names its source, so a file on disk says whose it is.
        controller.enqueue(new TextEncoder().encode(url))
        controller.close()
      }
    })
    return new Response(body, { status: 200 })
  })
  return {
    fetch: fetchImpl as unknown as typeof fetch,
    feed: (url: string, title: string, episodes: readonly string[]) =>
      feeds.set(url, feedXml(title, episodes)),
    hold: (url: string): (() => void) => {
      let release = (): void => undefined
      held.set(
        url,
        new Promise<void>((resolve) => {
          release = () => {
            held.delete(url)
            resolve()
          }
        })
      )
      return () => release()
    },
    requested: (url: string) => fetchImpl.mock.calls.some(([input]) => String(input) === url)
  }
}

/** Newest last: `['a1', 'a2']` publishes `a2` a day after `a1`. */
function feedXml(title: string, episodes: readonly string[]): string {
  const items = episodes.map(
    (name, i) => `<item><title>${name}</title><guid>${name}</guid>
<pubDate>${new Date(Date.UTC(2024, 0, i + 1)).toUTCString()}</pubDate>
<enclosure url="${audio(name)}" type="audio/mpeg"/></item>`
  )
  return `<rss><channel><title>${title}</title>${items.join('')}</channel></rss>`
}

function audio(name: string): string {
  return `https://cdn.example/${name}.mp3`
}

async function episodes(podcastId: number) {
  const listed = await podcasts.listEpisodes({ podcastId, offset: 0, limit: 50 })
  return new Map(listed.episodes.map((episode) => [episode.title, episode]))
}

async function idOf(podcastId: number, title: string): Promise<number> {
  return (await episodes(podcastId)).get(title)!.id
}

const FEED_A = 'https://example.com/a.xml'
const FEED_B = 'https://example.com/b.xml'

describe('a show that was renamed', () => {
  async function renamedShow() {
    host.feed(FEED_A, 'Old Name', ['a1', 'a2'])
    const show = await podcasts.subscribe(FEED_A)
    await podcasts.downloadEpisode(await idOf(show.id, 'a1'))
    host.feed(FEED_A, 'New Name', ['a1', 'a2'])
    await podcasts.refresh(show.id)
    await podcasts.downloadEpisode(await idOf(show.id, 'a2'))
    expect(readdirSync(root).sort()).toEqual([`${show.id}-new-name`, `${show.id}-old-name`])
    return show
  }

  it('keeps playing what was downloaded under the old name', async () => {
    const show = await renamedShow()
    const path = await podcasts.resolveEpisodePath(await idOf(show.id, 'a1'))
    expect((await stat(path!)).isFile()).toBe(true)
  })

  it('takes the old folder with it when unsubscribed', async () => {
    const show = await renamedShow()
    await podcasts.unsubscribe(show.id)
    expect(readdirSync(root)).toEqual([])
  })

  it('takes the old folder with it when its downloads are removed', async () => {
    const show = await renamedShow()
    await podcasts.clearDownloads(show.id)
    expect(readdirSync(root)).toEqual([])
    expect((await podcasts.getPodcast(show.id))?.undownloadedCount).toBe(2)
  })
})

describe('a hand-made download beside the auto-download fill', () => {
  /** Follows with a window of one, so anything auto but the newest is pruned. */
  async function followNewest() {
    host.feed(FEED_A, 'Show', ['a1', 'a2'])
    const show = await podcasts.subscribe(FEED_A)
    await podcasts.setKeepLast(show.id, 1)
    return show
  }

  async function publishNext(showId: number) {
    host.feed(FEED_A, 'Show', ['a1', 'a2', 'a3'])
    await podcasts.refresh(showId)
    await vi.waitFor(async () => {
      expect((await episodes(showId)).get('a3')?.downloadStatus).toBe('ready')
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
  }

  it('is kept when the fill meets it in flight', async () => {
    const show = await followNewest()
    const release = host.hold(audio('a2'))
    const byHand = podcasts.downloadEpisode(await idOf(show.id, 'a2'))
    await vi.waitFor(() => expect(host.requested(audio('a2'))).toBe(true))
    await podcasts.setAutoDownload(show.id, true)
    release()
    await byHand

    await publishNext(show.id)
    expect((await episodes(show.id)).get('a2')?.downloadStatus).toBe('ready')
  })

  it('is kept when it joins an auto-download in flight', async () => {
    const show = await followNewest()
    const release = host.hold(audio('a2'))
    await podcasts.setAutoDownload(show.id, true)
    await vi.waitFor(() => expect(host.requested(audio('a2'))).toBe(true))
    const byHand = podcasts.downloadEpisode(await idOf(show.id, 'a2'))
    release()
    await byHand

    await publishNext(show.id)
    expect((await episodes(show.id)).get('a2')?.downloadStatus).toBe('ready')
  })

  it('still lets the fill prune what only it asked for', async () => {
    const show = await followNewest()
    await podcasts.setAutoDownload(show.id, true)
    await vi.waitFor(async () => {
      expect((await episodes(show.id)).get('a2')?.downloadStatus).toBe('ready')
    })
    await publishNext(show.id)
    expect((await episodes(show.id)).get('a2')?.downloadStatus).toBe('remote')
  })
})

describe('unsubscribing while the show is busy', () => {
  it('stops a download so it cannot land on the next show’s episode', async () => {
    host.feed(FEED_A, 'Show A', ['a1'])
    host.feed(FEED_B, 'Show B', ['b1'])
    const a = await podcasts.subscribe(FEED_A)
    const a1 = await idOf(a.id, 'a1')
    const release = host.hold(audio('a1'))
    const download = podcasts.downloadEpisode(a1).catch(() => null)
    await vi.waitFor(() => expect(host.requested(audio('a1'))).toBe(true))

    await podcasts.unsubscribe(a.id)
    const b = await podcasts.subscribe(FEED_B)
    // The premise: SQLite reuses both ids.
    expect([b.id, await idOf(b.id, 'b1')]).toEqual([a.id, a1])
    release()
    await download
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect((await episodes(b.id)).get('b1')?.downloadStatus).toBe('remote')
    expect(await podcasts.resolveEpisodePath(a1)).toBeNull()
  })

  it('stops a download that has only just been asked for', async () => {
    host.feed(FEED_A, 'Show A', ['a1'])
    const a = await podcasts.subscribe(FEED_A)
    const download = podcasts.downloadEpisode(await idOf(a.id, 'a1')).catch(() => null)
    await podcasts.unsubscribe(a.id)
    await download
    expect(existsSync(join(root, `${a.id}-show-a`))).toBe(false)
  })

  it('ends an auto-download fill instead of carrying it over', async () => {
    host.feed(FEED_A, 'Show A', ['a1', 'a2', 'a3'])
    host.feed(FEED_B, 'Show B', ['b1', 'b2', 'b3'])
    const a = await podcasts.subscribe(FEED_A)
    const release = host.hold(audio('a3'))
    await podcasts.setAutoDownload(a.id, true)
    await vi.waitFor(() => expect(host.requested(audio('a3'))).toBe(true))

    await podcasts.unsubscribe(a.id)
    const b = await podcasts.subscribe(FEED_B)
    release()
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect((await podcasts.getPodcast(b.id))?.undownloadedCount).toBe(3)
  })

  it('drops a refresh that answers after the id belongs to another show', async () => {
    host.feed(FEED_A, 'Show A', ['a1'])
    host.feed(FEED_B, 'Show B', ['b1'])
    const a = await podcasts.subscribe(FEED_A)
    const release = host.hold(FEED_A)
    const refresh = podcasts.refresh(a.id)
    await podcasts.unsubscribe(a.id)
    const b = await podcasts.subscribe(FEED_B)
    release()

    await expect(refresh).rejects.toMatchObject({ code: 'not-found' })
    expect(await podcasts.getPodcast(b.id)).toMatchObject({
      title: 'Show B',
      episodeCount: 1,
      lastError: null
    })
  })
})

describe('removing a download that is still running', () => {
  it('stops it rather than letting it finish afterwards', async () => {
    host.feed(FEED_A, 'Show', ['a1'])
    const show = await podcasts.subscribe(FEED_A)
    const id = await idOf(show.id, 'a1')
    const release = host.hold(audio('a1'))
    const download = podcasts.downloadEpisode(id).catch(() => null)
    await vi.waitFor(() => expect(host.requested(audio('a1'))).toBe(true))

    await podcasts.clearDownloads(show.id)
    release()
    await download
    expect((await episodes(show.id)).get('a1')?.downloadStatus).toBe('remote')
  })
})
