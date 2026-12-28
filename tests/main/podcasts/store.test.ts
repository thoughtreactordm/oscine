import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../../src/main/db'
import type { ParsedFeedEpisode } from '../../../src/main/podcasts/rss'
import { PodcastStore } from '../../../src/main/podcasts/store'

let dir: string
let db: Database.Database
let store: PodcastStore
let podcastId: number

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oscine-podcast-store-'))
  db = openDatabase(join(dir, 'library.db')).db
  store = new PodcastStore(db)
  podcastId = subscribe('https://example.com/feed')
})

afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

function subscribe(feedUrl: string): number {
  return store.insertPodcast({
    feedUrl,
    title: 'Show',
    author: null,
    description: null,
    siteUrl: null,
    artworkUrl: null,
    subscribedAt: 1
  })
}

function episode(guid: string, over: Partial<ParsedFeedEpisode> = {}): ParsedFeedEpisode {
  return {
    guid,
    title: 'One',
    description: null,
    pubDateMs: 1000,
    durationMs: null,
    enclosureUrl: 'https://cdn.example/one.mp3',
    enclosureType: null,
    enclosureSize: null,
    ...over
  }
}

function rows(): Array<{ id: number; guid: string; title: string; played: number }> {
  return db
    .prepare('SELECT id, guid, title, played FROM episodes WHERE podcast_id = ? ORDER BY id')
    .all(podcastId) as Array<{ id: number; guid: string; title: string; played: number }>
}

describe('PodcastStore.upsertEpisodes', () => {
  it('keeps one row when a feed without guids re-signs its enclosure URLs', () => {
    store.upsertEpisodes(podcastId, [
      episode('https://cdn.example/one.mp3?sig=a'),
      episode('https://cdn.example/two.mp3?sig=a', { title: 'Two', pubDateMs: 2000 })
    ])
    const [one] = rows()
    store.setPlayed(one!.id, true)
    store.markDownloaded(one!.id, '1-show/1-one.mp3', 4, 5)

    store.upsertEpisodes(podcastId, [
      episode('https://cdn.example/one.mp3?sig=b'),
      episode('https://cdn.example/two.mp3?sig=b', { title: 'Two', pubDateMs: 2000 })
    ])

    expect(rows()).toHaveLength(2)
    expect(rows()[0]).toEqual({
      id: one!.id,
      guid: 'https://cdn.example/one.mp3?sig=b',
      title: 'One',
      played: 1
    })
    expect(store.getEpisodePath(one!.id)?.rel_path).toBe('1-show/1-one.mp3')
  })

  it('moves the copy that holds the download when duplicates already exist', () => {
    store.upsertEpisodes(podcastId, [episode('a'), episode('b')])
    const [first, second] = rows()
    store.markDownloaded(first!.id, '1-show/1-one.mp3', 4, 5)

    store.upsertEpisodes(podcastId, [episode('c')])

    expect(rows().map((row) => row.guid)).toEqual(['c', second!.guid])
  })

  it('does not fold together episodes the feed itself tells apart', () => {
    store.upsertEpisodes(podcastId, [episode('a')])
    store.upsertEpisodes(podcastId, [episode('a'), episode('b')])
    expect(rows().map((row) => row.guid)).toEqual(['a', 'b'])
  })

  it('adds an undated episode rather than guessing from its title', () => {
    store.upsertEpisodes(podcastId, [episode('a', { pubDateMs: null })])
    store.upsertEpisodes(podcastId, [episode('b', { pubDateMs: null })])
    expect(rows()).toHaveLength(2)
  })

  it('recognises rows stored under a guid the parser used to misread', () => {
    // As earlier versions wrote them: a reference left as text, a URL cut at
    // its apostrophe, and a title with an unresolved reference.
    store.upsertEpisodes(podcastId, [
      episode('https://example.com/?p=1&#038;x=2', { title: 'Renamed since', pubDateMs: 1 }),
      episode('https://cdn.example/bob', { title: 'Bob&#8217;s show', pubDateMs: null })
    ])
    for (const row of rows()) store.setPlayed(row.id, true)

    const url = "https://cdn.example/bob's.mp3"
    store.upsertEpisodes(podcastId, [
      episode('https://example.com/?p=1&x=2', { title: 'New title', pubDateMs: 2 }),
      episode(url, { title: 'Bob\u2019s show', pubDateMs: null, enclosureUrl: url })
    ])

    expect(rows().map(({ guid, played }) => ({ guid, played }))).toEqual([
      { guid: 'https://example.com/?p=1&x=2', played: 1 },
      { guid: url, played: 1 }
    ])
  })

  it('gives a shared cut URL only to the episode it belonged to', () => {
    store.upsertEpisodes(podcastId, [episode('https://cdn.example/bob', { title: 'First' })])
    const first = "https://cdn.example/bob's-1.mp3"
    const second = "https://cdn.example/bob's-2.mp3"
    store.upsertEpisodes(podcastId, [
      episode(second, { title: 'Second', pubDateMs: 2000, enclosureUrl: second }),
      episode(first, { title: 'First', pubDateMs: 1000, enclosureUrl: first })
    ])
    expect(rows().map(({ guid, title }) => ({ guid, title }))).toEqual([
      { guid: first, title: 'First' },
      { guid: second, title: 'Second' }
    ])
  })

  it('never takes a row from another show', () => {
    const other = subscribe('https://example.com/other')
    store.upsertEpisodes(other, [episode('a')])
    store.upsertEpisodes(podcastId, [episode('b')])
    expect(rows()).toHaveLength(1)
    expect(store.getPodcast(other)?.episodeCount).toBe(1)
  })
})
