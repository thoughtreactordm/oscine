import { describe, expect, it } from 'vitest'
import { parseOpml } from '../../../src/main/podcasts/opml'

describe('parseOpml', () => {
  it('collects nested outline xmlUrl feeds', () => {
    const outlines = parseOpml(`<?xml version="1.0"?>
<opml version="2.0">
  <body>
    <outline text="News">
      <outline text="Daily" title="Daily News" type="rss" xmlUrl="https://a.example/feed.xml" />
    </outline>
    <outline text="Tech" xmlUrl="https://b.example/rss" xmlurl="https://ignored.example" />
    <outline text="Folder only" />
  </body>
</opml>`)
    expect(outlines).toEqual([
      { title: 'Daily News', feedUrl: 'https://a.example/feed.xml' },
      { title: 'Tech', feedUrl: 'https://b.example/rss' }
    ])
  })

  it('keeps apostrophes, angle brackets and character references in attributes', () => {
    expect(
      parseOpml(`<opml><body>
<outline text="Bob's > Best" xmlUrl="https://a.example/bob's/feed?x=1&#038;y=2"/>
<outline text='Say &quot;hi&quot; &amp;lt;' xmlUrl='https://b.example/rss'/>
</body></opml>`)
    ).toEqual([
      { title: "Bob's > Best", feedUrl: "https://a.example/bob's/feed?x=1&y=2" },
      { title: 'Say "hi" &lt;', feedUrl: 'https://b.example/rss' }
    ])
  })

  it('survives a stray quote without swallowing the feeds after it', () => {
    expect(
      parseOpml(`<outline text="12" single" xmlUrl="https://a.example/feed"/>
<outline text="Next" xmlUrl="https://b.example/feed"/>`).map((outline) => outline.feedUrl)
    ).toEqual(['https://a.example/feed', 'https://b.example/feed'])
  })
})
