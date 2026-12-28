import { asArray, getAttr, getChild, nodeHtmlText, nodePlainText, xmlParser } from './xml'

/**
 * Podcast RSS 2.0 + iTunes parser backed by `fast-xml-parser`.
 *
 * Unknown extension tags (Podcasting 2.0, etc.) are naturally ignored.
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
  let parsed: Record<string, unknown>
  try {
    parsed = xmlParser.parse(xml) as Record<string, unknown>
  } catch {
    throw new RssParseError('This does not look like a podcast feed (malformed XML).')
  }

  const channel = findChannel(parsed)
  if (!channel) {
    throw new RssParseError('This does not look like a podcast feed (no channel).')
  }

  const title = nodePlainText(getChild(channel, 'title'))
  if (!title) {
    throw new RssParseError('This feed has no title.')
  }

  const author =
    nodePlainText(getChild(channel, 'itunes:author')) ??
    nodePlainText(getChild(channel, 'author')) ??
    nodePlainText(getChild(channel, 'managingEditor'))

  const description =
    nodeHtmlText(getChild(channel, 'description')) ??
    nodeHtmlText(getChild(channel, 'itunes:summary'))

  const siteUrl = firstHttpHref(getChild(channel, 'link'))

  const itunesImage = asArray(getChild(channel, 'itunes:image'))[0]
  const imageBlock = asArray(getChild(channel, 'image'))[0]
  const imageBlockUrl =
    imageBlock && typeof imageBlock === 'object'
      ? nodePlainText(getChild(imageBlock as Record<string, unknown>, 'url'))
      : null
  const artworkUrl = getAttr(itunesImage, 'href') ?? imageBlockUrl

  const episodes: ParsedFeedEpisode[] = []
  for (const rawItem of asArray(getChild(channel, 'item'))) {
    if (!rawItem || typeof rawItem !== 'object') continue
    const item = rawItem as Record<string, unknown>
    const enclosure = asArray(getChild(item, 'enclosure'))[0]
    const enclosureUrl = getAttr(enclosure, 'url')?.trim()
    if (!enclosureUrl || !/^https?:\/\//i.test(enclosureUrl)) continue

    const itemTitle = nodePlainText(getChild(item, 'title')) || 'Untitled episode'
    const guid = nodePlainText(getChild(item, 'guid')) || enclosureUrl

    const lengthRaw = getAttr(enclosure, 'length')
    const enclosureSize = lengthRaw && /^\d+$/.test(lengthRaw) ? Number(lengthRaw) : null

    const pubDateRaw = nodePlainText(getChild(item, 'pubDate'))
    const pubParsed = pubDateRaw ? Date.parse(pubDateRaw) : Number.NaN
    const pubDateMs = Number.isFinite(pubParsed) ? pubParsed : null

    episodes.push({
      guid,
      title: itemTitle,
      description:
        nodeHtmlText(getChild(item, 'description')) ??
        nodeHtmlText(getChild(item, 'itunes:summary')),
      pubDateMs,
      durationMs: parseItunesDuration(nodePlainText(getChild(item, 'itunes:duration'))),
      enclosureUrl,
      enclosureType: getAttr(enclosure, 'type') ?? null,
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

function findChannel(root: Record<string, unknown>): Record<string, unknown> | null {
  const direct = asArray(getChild(root, 'channel'))[0]
  if (direct && typeof direct === 'object') return direct as Record<string, unknown>
  const rss = asArray(getChild(root, 'rss'))[0]
  if (rss && typeof rss === 'object') {
    const channel = asArray(getChild(rss as Record<string, unknown>, 'channel'))[0]
    if (channel && typeof channel === 'object') return channel as Record<string, unknown>
  }
  const rdf = asArray(getChild(root, 'rdf:RDF'))[0]
  if (rdf && typeof rdf === 'object') {
    const channel = asArray(getChild(rdf as Record<string, unknown>, 'channel'))[0]
    if (channel && typeof channel === 'object') return channel as Record<string, unknown>
  }
  return null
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

/** Prefer the channel's HTML http(s) link over atom self-links; reject non-http schemes. */
function firstHttpHref(links: unknown): string | null {
  let href: string | null = null
  for (const link of asArray(links)) {
    const text = nodePlainText(link) ?? ''
    if (/^https?:\/\//i.test(text)) return text
    const attr = getAttr(link, 'href')
    if (href === null && attr && /^https?:\/\//i.test(attr)) href = attr
  }
  return href
}
