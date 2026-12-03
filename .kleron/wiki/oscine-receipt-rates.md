---
title: Oscine Receipt — Rates & Prices Research
created: '2026-11-19T15:42:01.186Z'
updated: '2026-11-19T15:42:01.186Z'
---
# Oscine Receipt — Rates & Prices Research

P0 research for `[[oscine-receipt-charter]]` (C4, C8, C18–C21). Gathered 2026-11-19 from secondary
sources. **Nothing here ships until every row has a primary source**; see *Verification* below.

## US subscription prices

### Spotify

| Plan | Before | Jul 2023 | Jul 2024 | Feb 2026 |
|---|---|---|---|---|
| Individual | $9.99 (since 2011) | $10.99 | $11.99 | $12.99 |
| Duo | $12.99 | $14.99 | $16.99 | $18.99 |
| Family | $14.99; $15.99 from Apr 2021 | $16.99 | $19.99 | $21.99 |
| Student | $4.99 | $5.99 | — | $6.99 |

- 2011 launch: sources split between $4.99 and $9.99. Working belief (from memory, unverified):
  both true — "Unlimited" $4.99 (desktop, ad-free) and Premium $9.99 (mobile); Unlimited later
  retired.
- Duo/Family/Student dates partly from tracker snapshots, which record *a* date the price was
  seen, not the change date.
- Unverified: a US "Basic" tier without audiobooks (reportedly 2024) — needs a row if real.

### Apple Music

| Plan | Launch (Jun 2015) | 2022 | Jul 2026 |
|---|---|---|---|
| Individual | $9.99 | $10.99 (Oct) | $11.99 |
| Family | $14.99 | $16.99 (Oct) | $19.99 |
| Student | $4.99 (Student launched 2016) | $5.99 (May?) | $6.99 |

- Unverified: annual Individual plan pricing; Voice plan (discontinued); **Apple One** bundles,
  where the Apple Music portion of the price is not stated (see charter K9).

### Headline lines (true if the tables verify)

- Spotify Individual **+30% since mid-2023** ($9.99 → $12.99) after twelve flat years.
- Spotify Family **+47% since 2021** ($14.99 → $21.99).
- Expected rebuttal: prices fell in real terms since 2011. Answer it on the methodology page, not
  by omission: flat while capturing the market, then +30% in 30 months, while the bundle
  reclassification cut songwriter mechanicals.

## Payout facts

| Fact | Value | Quality |
|---|---|---|
| Apple per-play average (individual paid plans, 2020) | ~$0.01 incl. label + publisher | **First-party** (Apr 2021 letter), dated |
| Apple label headline rate | 52% of net revenue to recording rightsholders; publishing on top | First-party (same letter) |
| Spotify per-stream | $0.003–0.005 | Third-party consensus; Spotify publishes none |
| Apple per-stream (2026) | $0.007–0.01 | Third-party |
| Spotify 2025 payout to music rights holders | $11B (≈ $70B lifetime) | First-party (Loud & Clear 2026) |
| Spotify 2025 revenue | ≈ €17.2B total, ≈ €15.35B Premium | Secondary; check the Q4 2025 filing |
| Payout as share of revenue | ≈ 55–60% by naive division vs Spotify's usual "two-thirds" | Derived; denominator includes audiobooks, podcasts, ads, FX |
| Streaming split | ~30% platform, ~56% recording, ~14% publishing | MIDIA 2024 |
| 1,000-stream rule | Track needs ≥ 1,000 streams in prior 12 months for recording royalties; plus an unpublished unique-listener minimum; publishing unaffected | First-party (Spotify support), in force since Apr 2024 |
| Bundle reclassification | Premium counted as an audiobook bundle, lowering US mechanicals; ~$150M/yr (Billboard est.); MLC suit dismissed with prejudice Jan 2025 | Court record + trade press; appeal status unknown |
| Artist share of the recording side | ~15–25% (major deal) to ~80–100% (DIY distributor) | Industry ranges; needs sourcing |

## Model

**Price table row** (C8, C18, C21): `service, plan, country, currency, price, effectiveFrom,
taxInclusive, source, retrieved`. One effective date per change (C21). The receipt sums months
× price over the subscription span.

**Shared plans** (C20): `yourShare = price ÷ members` by default; "I paid the whole bill" shows
the full price in *what you paid*. Payout math always uses `yourShare`.

**Tax:** US list prices exclude sales tax, so *what you paid* shows list price, labelled
pre-tax. VAT-inclusive countries (manual entry) strip VAT before the payout lenses, because
royalties are computed on net revenue.

**Waterfall** (C19), per artist, user-centric lens:

```
yourShare (net of tax)
  × rightsholder share            → what the music side got
    → recording share | publishing share
      × artist cut (range, major … DIY) → what the artist plausibly got
  × (your plays of artist ÷ your total plays)
```

Pro-rata lens: `plays × per-stream range`, then the same label/artist steps. The gap between the
lenses is the story (C4).

## Verification (P0 exit criteria)

- [ ] Every price row: Spotify newsroom / support or Apple newsroom, or archived pricing page
      (Wayback) on both sides of each change.
- [ ] Spotify 2011 tiers and Unlimited retirement date.
- [ ] Spotify Basic tier existence and price history.
- [ ] Apple Student 2022 date; annual plan history; Apple One position.
- [ ] Spotify Q4 2025 filing: total, Premium and ad revenue; Loud & Clear 2026 primary text.
- [ ] MIDIA split: primary report, and whether a 2025/2026 update exists.
- [ ] Artist-cut ranges from a citable source (not distributor marketing).
- [ ] MLC appeal status.

## Sources

- Billboard — [Spotify price increase details](https://www.billboard.com/pro/spotify-price-increase-premium-plans-details/), [Spotify raises Premium price](https://www.billboard.com/pro/spotify-raises-prices-premium-plan)
- [PriceTimeline — Spotify Premium](https://pricetimeline.com/data/price/spotify-premium)
- [Yahoo Tech — second US hike in 18 months](https://tech.yahoo.com/streaming/articles/spotify-hikes-prices-us-users-154012409.html)
- [SoundGuys — Spotify US hike](https://www.soundguys.com/spotify-confirms-us-subscription-price-hike-151412/)
- [AppleInsider — Apple Music first US hike in four years (Jul 2026)](https://appleinsider.com/articles/26/07/17/apple-music-gets-first-us-price-hike-in-four-years)
- [MBW — Apple Music hikes citing licensing costs](https://www.musicbusinessworldwide.com/apple-music-hikes-subscription-prices-as-a-result-of-rising-licensing-costs/)
- [Wikipedia — Apple Music](https://en.wikipedia.org/wiki/Apple_Music)
- [9to5Mac — Apple's full letter to artists (2021)](https://9to5mac.com/2021/04/16/apples-full-letter-to-artists-on-apple-music-streaming-payouts/)
- [MBW — examining Apple's payout claims](https://musicbusinessworldwide.com/apple-music-just-made-a-lot-of-claims-about-how-it-pays-artists-lets-take-a-closer-look-at-them/)
- [Hypebot — Loud & Clear 2026, $11B](https://www.hypebot.com/spotify-loud-clear-report-2026-11b-paid-as-global-musical-middle-class-expands/)
- [Music Ally — 80 artists over $10M](https://musically.com/2026/03/11/80-artists-are-generating-10m-plus-of-spotify-payouts-a-year/)
- [MBW — Spotify 2025 results](https://www.musicbusinessworldwide.com/spotify-subscriber-base-hits-290m-in-q4-as-streaming-giant-posts-2-5bn-annual-operating-profit-for-2025)
- [Spotify — Track monetization eligibility](https://support.spotify.com/artists/article/track-monetization-eligibility)
- [MBW — MLC bundling suit dismissed](https://www.musicbusinessworldwide.com/spotify-wins-audiobook-bundling-lawsuit-as-court-dismisses-legal-action-brought-by-the-mlc)
- [Ditto — Apple Music per stream](https://dittomusic.com/en/blog/how-much-does-apple-music-pay-per-stream)
