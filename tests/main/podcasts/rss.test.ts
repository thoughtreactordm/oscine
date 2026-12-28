import { describe, expect, it } from 'vitest'
import { parseItunesDuration, parsePodcastRss } from '../../../src/main/podcasts/rss'

const SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
  <channel>
    <title>Sample Show</title>
    <link>https://example.com/show</link>
    <description><![CDATA[A <b>fine</b> show.]]></description>
    <itunes:author>Ada Example</itunes:author>
    <itunes:image href="https://example.com/art.jpg" />
    <item>
      <title>Episode One</title>
      <guid>ep-1</guid>
      <pubDate>Mon, 01 Jan 2024 12:00:00 GMT</pubDate>
      <itunes:duration>1:02:03</itunes:duration>
      <enclosure url="https://cdn.example.com/ep1.mp3" type="audio/mpeg" length="12345" />
      <description>First episode.</description>
    </item>
    <item>
      <title>Episode Two</title>
      <guid isPermaLink="false">ep-2</guid>
      <itunes:duration>90</itunes:duration>
      <enclosure url="https://cdn.example.com/ep2.mp3" length="99" />
    </item>
    <item>
      <title>No audio</title>
      <guid>ep-skip</guid>
    </item>
  </channel>
</rss>`

describe('parsePodcastRss', () => {
  it('extracts channel metadata and enclosure-backed episodes', () => {
    const feed = parsePodcastRss(SAMPLE)
    expect(feed.title).toBe('Sample Show')
    expect(feed.author).toBe('Ada Example')
    expect(feed.description).toBe('A fine show.')
    expect(feed.siteUrl).toBe('https://example.com/show')
    expect(feed.artworkUrl).toBe('https://example.com/art.jpg')
    expect(feed.episodes).toHaveLength(2)
    expect(feed.episodes[0]).toMatchObject({
      guid: 'ep-1',
      title: 'Episode One',
      enclosureUrl: 'https://cdn.example.com/ep1.mp3',
      enclosureType: 'audio/mpeg',
      enclosureSize: 12345,
      durationMs: (1 * 3600 + 2 * 60 + 3) * 1000
    })
    expect(feed.episodes[0]?.pubDateMs).toBe(Date.parse('Mon, 01 Jan 2024 12:00:00 GMT'))
    expect(feed.episodes[1]?.durationMs).toBe(90_000)
  })

  it('rejects feeds without a channel or enclosures', () => {
    expect(() => parsePodcastRss('<rss></rss>')).toThrow(/channel/i)
    expect(() => parsePodcastRss('<rss><channel><title>Empty</title></channel></rss>')).toThrow(
      /episodes/i
    )
  })
})

/** A one-item feed; `show` and `item` are spliced in as raw XML. */
function feedOf(show: string, item: string): string {
  return `<rss><channel>${show}<item>${item}</item></channel></rss>`
}

const ITEM = `<title>Ep</title><guid>g</guid><enclosure url="https://cdn.example/e.mp3"/>`

describe('show fields', () => {
  it('reads the show from the channel even when an item uses CDATA', () => {
    const feed = parsePodcastRss(
      feedOf(
        '<title>My Show</title><description>About us</description>',
        `<title><![CDATA[Episode One]]></title><description><![CDATA[Ep notes]]></description>
         <enclosure url="https://cdn.example/e.mp3"/>`
      )
    )
    expect(feed.title).toBe('My Show')
    expect(feed.description).toBe('About us')
    expect(feed.episodes[0]?.title).toBe('Episode One')
  })

  it('leaves a field the channel omits empty rather than borrowing an episode one', () => {
    const feed = parsePodcastRss(
      feedOf(
        '<title>My Show</title>',
        `${ITEM}<description>Ep notes</description><link>https://example.com/ep</link>
         <itunes:author>Guest</itunes:author><itunes:image href="https://example.com/ep.jpg"/>`
      )
    )
    expect(feed.author).toBeNull()
    expect(feed.description).toBeNull()
    expect(feed.artworkUrl).toBeNull()
    expect(feed.siteUrl).toBeNull()
  })

  it('finds channel fields written after the items, and not the image block title', () => {
    const feed = parsePodcastRss(
      `<rss><channel><image><title>Logo</title><url>https://example.com/a.jpg</url></image>
       <item>${ITEM}</item><title>My Show</title></channel></rss>`
    )
    expect(feed.title).toBe('My Show')
    expect(feed.artworkUrl).toBe('https://example.com/a.jpg')
  })
})

describe('markup in values', () => {
  const show = '<title>S</title>'

  it('keeps an apostrophe inside a double-quoted attribute', () => {
    const [episode] = parsePodcastRss(
      feedOf(show, `<title>Ep</title><enclosure url="https://cdn.example/it's-here.mp3?a>b" />`)
    ).episodes
    expect(episode?.enclosureUrl).toBe("https://cdn.example/it's-here.mp3?a>b")
    expect(episode?.guid).toBe("https://cdn.example/it's-here.mp3?a>b")
  })

  it('decodes decimal, hex and named references once', () => {
    const [episode] = parsePodcastRss(
      feedOf(
        show,
        `<title>Rock &#8217;n&#x2019; Roll &amp;#8211; &hellip;</title>
         <enclosure url="https://cdn.example/e.mp3?a=1&#038;b=2&amp;c=3" />`
      )
    ).episodes
    expect(episode?.enclosureUrl).toBe('https://cdn.example/e.mp3?a=1&b=2&c=3')
    expect(episode?.title).toBe('Rock \u2019n\u2019 Roll &#8211; \u2026')
  })

  it('leaves references that are not characters alone', () => {
    const [episode] = parsePodcastRss(
      feedOf(show, `<title>&#0; &#x110000; &#xD800; &nope;</title>${ITEM.slice(17)}`)
    ).episodes
    expect(episode?.title).toBe('&#0; &#x110000; &#xD800; &nope;')
  })

  it('reduces an entity-escaped HTML description to text, as it does a CDATA one', () => {
    const escaped = parsePodcastRss(
      feedOf(
        `${show}<description>&lt;p&gt;Tom &amp;amp; Jerry&lt;/p&gt;</description>`,
        `${ITEM}<description><![CDATA[<p>1 &lt; 2 &amp; I <3 it</p>]]></description>`
      )
    )
    expect(escaped.description).toBe('Tom & Jerry')
    expect(escaped.episodes[0]?.description).toBe('1 < 2 & I <3 it')
  })

  it('does not mistake markup quoted in CDATA for the feed\u2019s own', () => {
    const feed = parsePodcastRss(
      feedOf(
        show,
        `<description><![CDATA[<title>Not this</title></item>]]></description>
         <title>Real</title><enclosure url="https://cdn.example/e.mp3"/>`
      )
    )
    expect(feed.episodes.map((episode) => episode.title)).toEqual(['Real'])
  })
})

describe('parseItunesDuration', () => {
  it('accepts seconds and clock forms', () => {
    expect(parseItunesDuration('125')).toBe(125_000)
    expect(parseItunesDuration('3:05')).toBe((3 * 60 + 5) * 1000)
    expect(parseItunesDuration('1:02:03')).toBe((3600 + 120 + 3) * 1000)
    expect(parseItunesDuration('')).toBeNull()
    expect(parseItunesDuration(null)).toBeNull()
  })
})
