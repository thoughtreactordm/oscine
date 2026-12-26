import { elements, firstElement, htmlText, plainText, withoutElements } from './xml'

/**
 * Minimal podcast RSS parser.
 *
 * Enough of RSS 2.0 + the itunes namespace for subscribe/refresh. Tags we do
 * not understand are ignored — that is how Podcasting 2.0 stays backward
 * compatible, and how this file stays small.
 *
 * No XML dependency: feeds in the wild are messy, and a purpose-built extractor
 * with tests beats pulling a general parser for five tags.
 */

export interface ParsedFeedEpisode {
  guid: string
  title: string
  description: string | null
  pubDateMs: number | null
  durationMs: number | null
  enclosureUrl: string
  enclosureType: string | null
  enclosureSize: number | null
}

export interface ParsedFeed {
  title: string
  author: string | null
  description: string | null
  siteUrl: string | null
  artworkUrl: string | null
  episodes: ParsedFeedEpisode[]
}

export class RssParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RssParseError'
  }
}

export function parsePodcastRss(xml: string): ParsedFeed {
  const channel = firstElement(xml, 'channel')?.inner ?? null
  if (channel === null) {
    throw new RssParseError('This does not look like a podcast feed (no channel).')
  }

  // Everything about the show is read from the channel with its items cut out.
  // Otherwise a field the channel omits is silently answered by an episode.
  const show = withoutElements(channel, 'item')
  // `<image>` and `<textInput>` carry a title, link and description of their own.
  const own = withoutElements(withoutElements(show, 'image'), 'textInput')

  const title = textContent(own, 'title')
  if (!title) {
    throw new RssParseError('This feed has no title.')
  }

  const author =
    textContent(own, 'itunes:author') ??
    textContent(own, 'author') ??
    textContent(own, 'managingEditor')

  const description = htmlContent(own, 'description') ?? htmlContent(own, 'itunes:summary')

  const siteUrl = firstHttpHref(own) ?? textContent(own, 'link')

  const imageBlock = firstElement(show, 'image')?.inner ?? null
  const artworkUrl =
    firstElement(show, 'itunes:image')?.attrs.get('href') ??
    (imageBlock ? textContent(imageBlock, 'url') : null)

  const episodes: ParsedFeedEpisode[] = []
  for (const { inner: item } of elements(channel, 'item')) {
    if (item === null) continue
    const enclosure = firstElement(item, 'enclosure')?.attrs
    const enclosureUrl = enclosure?.get('url')?.trim()
    if (!enclosureUrl || !/^https?:\/\//i.test(enclosureUrl)) continue

    const itemTitle = textContent(item, 'title') || 'Untitled episode'
    const guid = textContent(item, 'guid') || enclosureUrl

    const lengthRaw = enclosure?.get('length')
    const enclosureSize = lengthRaw && /^\d+$/.test(lengthRaw) ? Number(lengthRaw) : null

    const pubDateRaw = textContent(item, 'pubDate')
    const pubParsed = pubDateRaw ? Date.parse(pubDateRaw) : Number.NaN
    const pubDateMs = Number.isFinite(pubParsed) ? pubParsed : null

    episodes.push({
      guid,
      title: itemTitle,
      description: htmlContent(item, 'description') ?? htmlContent(item, 'itunes:summary'),
      pubDateMs,
      durationMs: parseItunesDuration(textContent(item, 'itunes:duration')),
      enclosureUrl,
      enclosureType: enclosure?.get('type') ?? null,
      enclosureSize
    })
  }

  if (episodes.length === 0) {
    throw new RssParseError('This feed has no downloadable episodes.')
  }

  return {
    title,
    author: author?.trim() || null,
    description: description?.trim() || null,
    siteUrl: siteUrl?.trim() || null,
    artworkUrl: artworkUrl?.trim() || null,
    episodes
  }
}

/** itunes:duration is seconds, or H:MM:SS / M:SS. */
export function parseItunesDuration(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null
  const value = raw.trim()
  if (value === '') return null
  if (/^\d+(\.\d+)?$/.test(value)) {
    return Math.round(Number(value) * 1000)
  }
  const parts = value.split(':').map((part) => Number(part))
  if (parts.some((part) => !Number.isFinite(part) || part < 0)) return null
  if (parts.length === 3) {
    const [hours, minutes, seconds] = parts
    return Math.round(((hours ?? 0) * 3600 + (minutes ?? 0) * 60 + (seconds ?? 0)) * 1000)
  }
  if (parts.length === 2) {
    const [minutes, seconds] = parts
    return Math.round(((minutes ?? 0) * 60 + (seconds ?? 0)) * 1000)
  }
  return null
}

function textContent(scope: string, name: string): string | null {
  const inner = firstElement(scope, name)?.inner ?? null
  return inner === null ? null : plainText(inner)
}

function htmlContent(scope: string, name: string): string | null {
  const inner = firstElement(scope, name)?.inner ?? null
  return inner === null ? null : htmlText(inner)
}

/** Prefer the channel's HTML link over atom self-links. */
function firstHttpHref(channel: string): string | null {
  let href: string | null = null
  for (const link of elements(channel, 'link')) {
    const text = link.inner === null ? '' : plainText(link.inner)
    if (/^https?:\/\//i.test(text)) return text
    // Self-closing / attribute form: <link href="…"/>
    const attr = link.attrs.get('href')
    if (href === null && attr && /^https?:\/\//i.test(attr)) href = attr
  }
  return href
}
