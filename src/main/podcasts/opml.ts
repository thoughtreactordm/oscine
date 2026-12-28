import { asArray, getAttr, getChild, xmlParser } from './xml'

/**
 * OPML subscription list import backed by `fast-xml-parser`.
 *
 * Only outline nodes with an `xmlUrl` (case-insensitive) are subscriptions.
 * Nested folders are walked; folder titles are ignored.
 */

export interface OpmlOutline {
  title: string | null
  feedUrl: string
}

export function parseOpml(xml: string): OpmlOutline[] {
  let parsed: unknown
  try {
    parsed = xmlParser.parse(xml)
  } catch {
    return []
  }

  const outlines: OpmlOutline[] = []
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const item of node) walk(item)
      return
    }
    const record = node as Record<string, unknown>
    for (const outline of asArray(getChild(record, 'outline'))) {
      const feedUrl = getAttr(outline, 'xmlUrl')?.trim()
      if (feedUrl && /^https?:\/\//i.test(feedUrl)) {
        const title = getAttr(outline, 'title') ?? getAttr(outline, 'text')
        outlines.push({ title: title?.trim() || null, feedUrl })
      }
      walk(outline)
    }
    for (const [key, value] of Object.entries(record)) {
      if (key.startsWith('@_') || key === '#text' || key === '__cdata') continue
      if (key.toLowerCase() === 'outline') continue
      walk(value)
    }
  }

  walk(parsed)
  return outlines
}
