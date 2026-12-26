import { openTags } from './xml'

/**
 * OPML subscription list import.
 *
 * Only outline nodes with a `xmlUrl` (or `xmlurl`) are subscriptions. Nested
 * folders are walked; folder titles are ignored — Oscine's subscription list
 * is flat for this slice.
 */

export interface OpmlOutline {
  title: string | null
  feedUrl: string
}

export function parseOpml(xml: string): OpmlOutline[] {
  const outlines: OpmlOutline[] = []
  for (const attrs of openTags(xml, 'outline')) {
    const feedUrl = attrs.get('xmlurl')?.trim()
    if (!feedUrl || !/^https?:\/\//i.test(feedUrl)) continue
    const title = attrs.get('title') ?? attrs.get('text')
    outlines.push({ title: title?.trim() || null, feedUrl })
  }
  return outlines
}
