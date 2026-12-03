---
title: Oscine Receipt — Project Charter
created: '2026-11-19T14:46:16.509Z'
updated: '2026-11-19T15:42:37.444Z'
---
# Oscine Receipt — Project Charter

Status: **chartered, unbuilt** · Repo: `~/Projects/Web Dev/oscine-receipt` (working name) ·
Decisions **C1–C21**, risks **K1–K9** (own numbering; this is a separate product, not an Oscine
workstream, so it does not draw from the D/R sequence). Rates and prices research:
`[[oscine-receipt-rates]]`.

## What this is

A website that prints a streaming subscriber an itemized receipt: what they paid, what the
artists they actually listened to got for it, and what it would cost to own the music they keep
coming back to. It then helps them leave — to ownership, to Oscine, or simply to a service that
pays artists better.

The first visit pays off on its own: an **estimate** built in about a minute from numbers the
visitor already has (C15). The streaming service's data export, which it is legally obliged to
hand over, turns the estimate **exact** (C16).

It is Oscine's first outward push. Oscine has no marketing footprint and no revenue; the goal is
to get people out of the platforms and the money to artists. New Oscine users are a welcome side
effect, not the success metric.

## Non-goals

- Not a Wrapped clone. Oscine already has Field Notes (W22) for that; this reads *their* data,
  not ours. No launch date tied to Wrapped (C12).
- Not a playlist-transfer service. Switching help points at existing transfer tools (C9).
- No accounts, no stored play history, no tracking (C5).
- No affiliate revenue (C7).

## Decisions

| # | Decision | Rationale |
|---|---|---|
| C1 | **Endorsed brand.** Own name and look, clear "by Oscine" credit and one Oscine CTA. | Reads as a public tool rather than an ad, so it gets shared; people still know who built it. |
| C2 | **Launch export adapters: Spotify, Apple Music.** Every export is parsed into one normalised `PlayEvent` stream behind an adapter interface. | The two richest exports. YouTube Music (no play duration), Deezer, Amazon, Tidal follow once real sample exports are in hand. |
| C3 | **Last.fm parked.** | It is a scrobble log, not a streamer: no service or plan attribution, so it cannot produce the cost half of a receipt. Possible later power-user adapter. |
| C4 | **Payout: two lenses, side by side.** (a) Industry per-stream estimate, shown as a sourced range. (b) User-centric: your subscription, minus the platform's cut, split by what you actually played. Full public methodology page. Both tiers (C15, C16) use the same methodology. | Neither number alone is the critique; the *gap* between pro-rata and user-centric is the story. The user-centric lens needs no per-stream rate — only public prices and a rights-holder share — so it is the more defensible of the two. |
| C5 | **Client-side by default.** Parsing and computation run in the browser; the export never leaves the device. | The whole pitch. Verifiable because of C11. |
| C6 | **Opt-in anonymous totals.** A separate, explicit button adds the user's *totals only* (paid, plays, per-stream estimate, user-centric figure) to a public running counter. | Gives an aggregate number for press without compromising C5. No per-artist data is stored. |
| C7 | **Buy list is direct-first via MusicBrainz.** Release/artist URL relations rank Bandcamp and artists' own stores first, store search links as fallback. No affiliate codes. | Artists benefit most when money goes direct. No affiliate means no trust or bookkeeping burden. |
| C8 | **Cost from a sourced price table, user-editable.** Prefilled from service, plan, country and years (estimate) or first-play date and country (export); user corrects. | Exports do not carry billing history. A maintained table beats asking cold. |
| C9 | **Exit kit = leaving guide + switch-service help + Oscine import.** No standalone playlist-file export in v1. | Guide: request data, cancel, where to buy (incl. used CDs), ripping, own-vs-rent. Switch help: better-paying services and existing transfer tools. Import: see Oscine-side work. Import needs an export, so it is C16-only. |
| C10 | **Sharing: image card + summary share link.** The link carries totals in the URL fragment; it opens a read-only receipt with no server storage and no play history. Works for both tiers; an estimate is labelled as one. | Shareable without a backend and without leaking listening history. The viral loop never waits on an export. |
| C11 | **Open source, MIT.** Name and mark reserved via a `TRADEMARK.md`, like oscine-web. | "Don't trust us, read the parser." |
| C12 | **No launch date. Do it right.** | This gets Oscine out the door; quality over a news cycle. |
| C13 | **Stack matches oscine-web.** Astro + Vue + Nuxt UI + Tailwind on Vercel; one serverless function + KV for the C6 counter. Own domain, linking back to oscine.app. | Shared skills and deploy path; own domain fits C1. |
| C14 | **Artist kit.** A page and shareable assets artists can post: "run your receipt, then buy direct." | Recruits artists as distribution, which Oscine does not have. |
| C15 | **The estimate is the front door.** Service, plan, years subscribed; Wrapped / Replay minutes (or a listening slider); top five artists → an estimated receipt in about a minute, with every input visible and editable. | A first screen that says "come back when your data arrives" is a bounce. Wrapped and Replay already put the inputs in the visitor's hands. |
| C16 | **Exports make it exact; no streaming API.** The export is the only source for an exact receipt. | Spotify's Web API caps a Development Mode app at five allowlisted Premium users (Feb 2026), and extended quota requires an organisation with ~250k MAU — closed to a public tool. Neither Spotify's nor Apple's API exposes full history or play counts, so no API can produce a receipt. |
| C17 | **No wait-bridge mechanism.** The service's own "your data is ready" email is the return trigger; the request guide tells people to keep the estimate's share link and come back with the files. No reminders, no dates. | Arrival time is unpredictable — Spotify says up to 30 days and often delivers within a week — so anything keyed to a date is wrong more often than right. |
| C18 | **Price table: US at launch, manual entry everywhere else.** Sourced US history for Spotify and Apple; other countries enter their price. Countries are added as visitors show up from them. | Each country is a researched, maintained price history with its own hike dates. |
| C19 | **The payout chain runs to the artist.** Price → tax → platform → recording / publishing → artist, with the artist step a sourced range (major deal … DIY distribution). | "Rights holders" are not the artist. Stopping at labels hides the most damning step; guessing per-artist deals invents data. |
| C20 | **Shared plans split by default, with a payer toggle.** Your share = price ÷ members; "I paid the whole bill" shows the full price in *what you paid*. Payout math always uses your share. | One listener's plays are worth their share of the plan, whoever paid it. |
| C21 | **One effective date per price change.** The methodology notes that existing subscribers often paid the old price a cycle or two longer. | New-vs-existing dates are rarely documented reliably; the error is a few dollars. |

Deferred: **Apple MusicKit sign-in** (instant real library and buy list for Apple users; $99/yr
developer program plus a token-signing function). Revisit when Apple users are shown to be a
meaningful share of visitors. Not a receipt source either way (C16).

## Voice

Snarky, sourced, artist-first, all three at once. The copy has teeth, every number has a
citation, and the money always points at the artist. Punch up at platforms and their payout
model; never at users for having subscribed, and never at artists for being on a platform.

## Product surface

1. **Estimate** (C15). The landing page *is* the estimate form.
2. **Receipt.** Itemized: total paid, hours, plays, top artists; both payout lenses per artist and
   overall, as a waterfall down to the artist (C19); the gap called out. Estimated or exact,
   clearly labelled.
3. **Buy list.** "Own your top N albums for $X" with direct-first links (C7). Works from the
   estimate's top artists or the export's top albums.
4. **Share.** Image card and fragment link (C10); opt-in counter (C6).
5. **Make it exact.** Per-service guide for requesting the export; drop the files (C16, C17).
6. **Exit kit.** Guide, switch help, Oscine import (C9).
7. **Methodology.** Every rate, price and assumption with its source and date, including the
   real-terms price argument answered head-on.
8. **Artist kit** (C14).

## Network surface (exhaustive)

Anything not on this list is a bug against C5.

- **MusicBrainz lookups** for the buy list. These do reveal top artist and release names to
  MusicBrainz, so they run only after the receipt renders, on an explicit "build my buy list"
  action, with that disclosure stated (see K4).
- **Counter submission**, only on the opt-in button (C6).
- Static assets from our own origin. No third-party analytics. Any first-party, cookieless page
  counting must be decided explicitly before launch.

## Oscine-side work

"Import into Oscine" needs app work and gets its own card on the oscine board:

- A receipt export bundle: normalised play history and playlists, versioned format.
- Oscine ingests it: history into play counts and scrobbles, playlists matched against the local
  library, misses listed alongside the buy list.
- That card owns the bundle format; this site only produces it.

## Risks

| # | Risk | Mitigation |
|---|---|---|
| K1 | **Export formats drift or differ from assumptions.** | Build against the documented schemas (Spotify's "Read Me First" field definitions, public samples) with synthetic fixtures; validate against real exports from volunteers before launch; parsers are tolerant and report unknown fields. |
| K2 | **Export latency** (unpredictable, up to 30 days). | Largely retired by C15: the estimate delivers the payoff without an export. Also accept Spotify's faster Account Data export (≈ last year) as a labelled partial receipt. |
| K3 | **A payout or price claim is wrong.** A snarky tool with a wrong number is finished. | C4 ranges, not point values; every figure sourced and dated on the methodology page; a corrections log. Estimates always show their inputs. Nothing in `[[oscine-receipt-rates]]` ships without a primary source. |
| K4 | **MusicBrainz:** coverage gaps, ~1 req/s rate limit, and the privacy disclosure. | Top-N only, queued with progress, cached per session, store-search fallback, explicit disclosure. |
| K5 | **Counter abuse.** | Plausibility bounds, rate limiting, labelled "self-reported". |
| K6 | **Large exports** (lifetime histories run to many files and tens of MB). | Parse in a Web Worker, stream, stay virtualised in any list. |
| K7 | **Legal and trademark posture.** | Nominative use of service names only (incl. "Wrapped" / "Replay" as references): no logos or trade dress, a "not affiliated" notice, truthful sourced comparisons. No astroturfing, fake reviews or undisclosed paid posts (FTC 2024 rule). |
| K8 | **Price-table upkeep** as hikes keep landing. | Table is data in the repo, PR-able; every row carries source and retrieval date; C18 keeps the sourced set to the US until demand says otherwise. |
| K9 | **Bundled subscriptions** (Apple One; Spotify's own audiobook "bundle" framing) have no stated music price. | Default to the standalone Individual price, labelled as an assumption; user can enter their own attribution. |

## Phases

- **P0 Research.** `[[oscine-receipt-rates]]` verification checklist: primary sources for every
  US price row, payout facts, artist-cut ranges. Export schemas and synthetic fixtures; volunteer
  exports requested (Spotify Account Data *and* Extended history; Apple). Name and domain.
- **P1 Estimate + share.** Estimate form, price table, both lenses and the waterfall, methodology
  page, image card and fragment link. Needs no export fixtures — this is a shippable product on
  its own.
- **P2 Exact receipt.** Adapter interface, Spotify and Apple adapters, worker pipeline.
- **P3 Buy list.** MusicBrainz direct-first ranking and fallback.
- **P4 Counter.** Opt-in totals, abuse bounds.
- **P5 Exit kit + Oscine import.** Guide, switch help, bundle export (paired with the Oscine card).
- **P6 Artist kit + launch.**

## Open questions

- **Name** (pointed or punny direction). Starting candidates: *Royalty Free*, *Paid in Exposure*,
  *Fractions of a Cent*, *Rent Check*. Domain follows the name.
- Do estimates feed the C6 counter, and if so labelled separately from exact receipts?
- Success measures: counter submissions, referred Oscine downloads, artist-kit adoption? Not
  settled.
- Whether the receipt borrows Field Notes' visual language or stands fully apart (C1 leans apart).
- Whether to permit cookieless first-party page counts.
