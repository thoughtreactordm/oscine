import { defineComponent, h, type Component } from 'vue'
import { PLAY_HISTORY_CAP } from '@shared/history'
import { NEIGHBOURHOOD_STRANDS, type RelatedStrand } from '@shared/related'
import type { StatsScopeBy } from '@shared/stats'
import { countArtistFavorites } from './favoriteSongs'
import { countListening } from './listeningStats'
import { countRelatedRows } from './relatedRows'
import AlbumTracksPane from './AlbumTracksPane.vue'
import ArtistCatalogPane from './ArtistCatalogPane.vue'
import ArtistTagsPane from './ArtistTagsPane.vue'
import ArtistIdentityHeader from './ArtistIdentityHeader.vue'
import BiographyPane from './BiographyPane.vue'
import DecodePathPane from './DecodePathPane.vue'
import FavoriteSongsPane from './FavoriteSongsPane.vue'
import FormatPane from './FormatPane.vue'
import ListeningPane from './ListeningPane.vue'
import LoudnessPane from './LoudnessPane.vue'
import NeighbourhoodPane from './NeighbourhoodPane.vue'
import OutboundLinksPane from './OutboundLinksPane.vue'
import RelationsPane from './RelationsPane.vue'
import TagsPane from './TagsPane.vue'
import TrackIdentityHeader from './TrackIdentityHeader.vue'
import TrailPane from './TrailPane.vue'
import UpNextPane from './UpNextPane.vue'
import { countLinks } from './artistLinks'
import { countOwnedRelations } from './relationRows'
import { countUserTags } from './userTags'
import { createTunedeckRegistry } from './tunedeckPanes'
import { useArtistFavoritesStore } from '@renderer/stores/artistFavorites'
import { useArtistLinksStore } from '@renderer/stores/artistLinks'
import { useArtistRelationsStore } from '@renderer/stores/artistRelations'
import { usePlaybackStore } from '@renderer/stores/playback'
import { usePlayHistoryStore } from '@renderer/stores/playHistory'
import { useQueueCommandsStore } from '@renderer/stores/queueCommands'
import { useRelatedStore } from '@renderer/stores/related'
import { useTagsStore } from '@renderer/stores/tags'
import { useTrackStatsStore } from '@renderer/stores/trackStats'

/**
 * The one file a new tab or group touches.
 *
 * Split from `tunedeckPanes.ts` so that the rules — no blank id, no duplicate
 * id, no empty tab, order preserved — can be tested under a Vitest that has no
 * Vue plugin and therefore cannot import a `.vue` file at all. This half exists
 * to name the components; that half exists to check them.
 *
 * A registry rather than side-effecting registration calls, because an import
 * whose only purpose is a side effect is an import a bundler is entitled to
 * drop. A pane that vanished from a production build and not a dev one would be
 * a bad afternoon.
 *
 * ## Why four tabs rather than one stack
 *
 * The deck shipped a pane per card and stacked them, which is an accumulation
 * and not an arrangement: four unrelated questions answered at once down a
 * 380px column, each with its own standing footnote. The split is by *subject*
 * — who made this, what is this file, what else is like it, what is happening —
 * because that is the axis an operator arrives on. D15 names five surfaces and
 * no arrangement for them, so this is filling a gap rather than reopening a
 * decision.
 *
 * A tab's groups are all revealed at once and share its column (see
 * `isGroupOpen`). The accordion under the tabs was strict for a while, on the
 * theory that it had to earn back the tab bar's height; what it actually earned
 * was empty space under whichever group was open, because splitting eight panes
 * across four tabs had already done the work. Collapsing survives as the
 * operator's way of giving one group the column, which is why every group still
 * carries a `badge`: a shut group has to be able to say what is in it.
 *
 * ## Where the helper text went
 *
 * Every `hint` below was a permanent line of grey text under a list. They are
 * statements about a *feature* — what the queue does on quit, what a
 * double-click means, how much to trust a genre match — which is to say they
 * are read once and then re-read on every render forever. On the header, behind
 * a tooltip, they are available where the question is asked and silent
 * otherwise. Empty states did not move: when one of those shows it is the whole
 * of the pane's content, so it is the answer rather than a caption on one.
 *
 * ## Stores at module scope
 *
 * The `badge` and `action` thunks call `use*Store()` inside the arrow rather
 * than beside it.
 * This module is imported while the app is being constructed, which is before
 * Pinia is installed; the thunks run during render, which is after. Hoisting
 * one of these calls out of its closure is an "no active Pinia" crash on boot.
 */

const ARTIST_STRANDS: readonly RelatedStrand[] = ['artist-albums', 'compilations']
const ALBUM_STRANDS: readonly RelatedStrand[] = ['album-tracks']

/** Shared by the three groups that draw relations — one verb, said once each. */
const ENQUEUE_HINT =
  'Double-click adds to the end of the queue. Nothing here interrupts what is playing.'

/**
 * `ListeningPane` bound to the scopes one group asks about.
 *
 * A group carries a `Component` and the deck renders it with no props — which is
 * the registry's own decision and a good one, because a pane that took
 * configuration from here would be a pane whose behaviour is split across two
 * files. Binding it at registration keeps that promise: what arrives in the
 * registry is a component that needs nothing, and the one place a reader looks
 * to find out what a group shows is still the line that registers it.
 *
 * Two wrapper `.vue` files would have done the same thing and put the pane's
 * documentation in three places. This is four lines.
 */
function listening(...scopes: readonly StatsScopeBy[]): Component {
  return defineComponent({
    name: `Listening${scopes.map((scope) => scope[0].toUpperCase() + scope.slice(1)).join('')}`,
    render: () => h(ListeningPane, { scopes })
  })
}

/** Said once, on both Listening groups: the threshold, and what it excludes. */
const LISTENING_HINT =
  'A play is counted once you have heard half the track or four minutes of it, whichever comes first. Paused and seeked-over time does not count. Totals are for as long as you have had Oscine, and follow the tags as they were when each play was recorded.'

export const tunedeckRegistry = createTunedeckRegistry([
  // First, because it is the widest question and the one the deck grows into:
  // M7's biography, relations, images and links all land as further groups
  // here, above a catalog half that already works offline.
  {
    id: 'artist',
    title: 'Artist',
    icon: 'i-tabler-microphone-2',
    // R5's correction affordance, and the tab naming its subject. A wrong
    // identity has to be visible and correctable while the panes below it are
    // asserting things about the wrong artist — which is a statement about
    // *position*, not about which group is open.
    header: ArtistIdentityHeader,
    // The one tab the deck's photograph is *of*. Everywhere else it recesses to
    // a tint, because decoration that competes with a sample rate has misjudged
    // which of the two the tab was opened for. See `DeckBackdrop`.
    backdrop: 'subject',
    groups: [
      // First, at the top of the column: it is the one that
      // answers "who is this" in words. The catalog below it answers the same
      // question in track listings and is the half that works with lookups
      // declined, which is why it is the one that keeps working rather than the
      // one that comes first.
      {
        id: 'artist-biography',
        title: 'Biography',
        icon: 'i-tabler-book',
        hint: 'From Wikipedia, by way of the artist’s MusicBrainz identity. Fetched only while the deck is open, and only with online lookups turned on.',
        component: BiographyPane
      },
      // Second, and above the catalog for the same reason the biography is: it
      // is the half that answers "who is this" with something the library alone
      // could not say. The badge counts what you *own* rather than what
      // MusicBrainz knows, which is the only number worth putting on a shut
      // group here — see `countOwnedRelations`.
      //
      // "Members" rather than "Connections", which is what it was called first.
      // The generic word was accurate and told an operator nothing: the group
      // leads with a line-up, the sections under it are all bands by another
      // name, and the id stays `artist-relations` because that is still what the
      // data is. A heading names what you are about to read, not the shape of
      // the query behind it.
      {
        id: 'artist-relations',
        title: 'Members',
        icon: 'i-tabler-users',
        hint: 'Line-ups, bands, side projects and collaborations from MusicBrainz, matched against your library. Double-click an artist you own to open them. A match made on the name alone is marked, because two artists can share one.',
        badge: () => countOwnedRelations(useArtistRelationsStore().result),
        component: RelationsPane
      },
      // Third, and the last of the three groups that answer "who is this" with
      // something the library alone could not: the biography and the members are
      // claims about the world, and so is this — where the artist is off-library,
      // from MusicBrainz's own url-rels. It reads after the members because a
      // homepage is a colder trail than a bandmate you already own, and before
      // the catalog because everything below is about these files rather than
      // about the artist out in the world. Every link opens in the system
      // browser; nothing here is ever shown in-app. See `OutboundLinksPane`.
      {
        id: 'artist-links',
        title: 'On the web',
        icon: 'i-tabler-world',
        hint: 'The artist’s own homepage, Bandcamp, purchase links and socials, from MusicBrainz. Each one opens in your browser — Oscine never shows another site inside itself.',
        badge: () => countLinks(useArtistLinksStore().result),
        component: OutboundLinksPane
      },
      {
        id: 'artist-catalog',
        title: 'In your library',
        icon: 'i-tabler-library',
        hint: ENQUEUE_HINT,
        badge: () => countRelatedRows(useRelatedStore().result, ARTIST_STRANDS),
        component: ArtistCatalogPane
      },
      // Last under Artist, and a sibling of the catalog rather than a child of
      // the two above it. The biography and the members are claims about the
      // world; this and the catalog are claims about these files. Of the two,
      // the catalog is what the library holds and this is what the operator has
      // said about it, which is why it reads after rather than before.
      //
      // Nothing about it is gated on an identity resolving — it is seeded by the
      // playing track and answers from `track_favorites` — so it is the group
      // that still has something to say when every lookup above it is declined.
      // See `FavoriteSongsPane`, and D14's third rule.
      {
        id: 'artist-favorites',
        title: 'Favorite songs',
        icon: 'i-tabler-heart',
        hint: 'The songs by this artist you have hearted, newest first. Local: it works with online lookups off. Double-click does whatever it does in the song list; the playing track cuts in and playback resumes where it was.',
        badge: () => countArtistFavorites(useArtistFavoritesStore().result),
        component: FavoriteSongsPane
      },
      // Last, beside the favorites and for the same reason it reads after the
      // catalog: the biography and the members are claims about the world, the
      // catalog is what the library holds, and these last two are the operator's
      // own record — what they have said about this artist, and what they have
      // actually done. Local, like its neighbour, so the tab still ends with
      // something to read when every lookup above it is declined.
      {
        id: 'artist-listening',
        title: 'Listening',
        icon: 'i-tabler-chart-bar',
        hint: LISTENING_HINT,
        badge: () => countListening('artist', useTrackStatsStore().result),
        component: listening('artist')
      },
      // Last under Artist, the way the Track tab's Tags group reads last: it is
      // the operator's own labelling, and it reads after what they have hearted
      // and what they have played. `i-tabler-tags` — the plural — matching the
      // Track pane. No badge, like Format/ReplayGain/Decode: coverage is resolved
      // from the browse-dimension facet in the pane, not a store a shut group's
      // badge could read, and a count that only becomes true once the group is
      // open is worse than none (see `useDeckData`). Local like its neighbours —
      // seeded by the track, answered from SQLite — so the tab still has an
      // editable surface with every online lookup declined. See `ArtistTagsPane`.
      {
        id: 'artist-tags',
        title: 'Tags',
        icon: 'i-tabler-tags',
        hint: 'Your own labels across everything by this artist, each with how many of the artist’s tracks carry it. Apply one to the whole catalog or lift it off; a tag on every track is one you have made the artist’s own. The files’ genres are not shown here. These labels stay in Oscine: a file changes only if you review and approve its corrections in Tools → Tag write-back, which adds the track’s labels to its genre as well. Local: it works with online lookups off.',
        component: ArtistTagsPane
      }
    ]
  },
  {
    id: 'track',
    title: 'Track',
    icon: 'i-tabler-wave-sine',
    // The subject the three groups below are describing, which until now was
    // named only in the transport bar at the other end of the window. The same
    // strip as the artist tab's, for the same reason it is a strip: it is what
    // the tab is *about*, so it is not something to collapse.
    header: TrackIdentityHeader,
    groups: [
      // First, and the one group under this tab that is not about the file. The
      // three below it describe what was encoded; this describes what was
      // listened to, which is the question the tab's own header — naming the
      // track and the record it came on — has already put in front of you.
      //
      // The album rides along here rather than under Related, and that is a
      // claim about what the deck's tabs are. There is no album tab: Related is
      // a list of *other* music, and an album's own play count is not a
      // relation. `TrackIdentityHeader` names the album, so this tab is already
      // where the album is the subject.
      {
        id: 'track-listening',
        title: 'Listening',
        icon: 'i-tabler-chart-bar',
        hint: LISTENING_HINT,
        badge: () => countListening('track', useTrackStatsStore().result),
        component: listening('track', 'album')
      },
      // In descending order of how often they are looked at.
      {
        id: 'format',
        title: 'Format',
        icon: 'i-tabler-file-music',
        component: FormatPane
      },
      {
        id: 'loudness',
        title: 'ReplayGain',
        icon: 'i-tabler-adjustments-alt',
        hint: 'What is being applied right now, which is not always what is selected. Album mode on a track with only a track gain falls back.',
        component: LoudnessPane
      },
      {
        id: 'decode',
        title: 'Decode path',
        icon: 'i-tabler-cpu',
        hint: 'Whether this track was decoded into memory or streamed past the cap. A streamed track cannot be gapless.',
        component: DecodePathPane
      },
      // Last under this tab, and a sibling of the file-describing three above it
      // rather than one of them. Format, ReplayGain and Decode describe what was
      // encoded; this describes what the operator has said about it — the same
      // operator's-own-record category as the Favorite songs group under Artist,
      // and drawn here for the same reason it is: seeded by the track, answered
      // from SQLite, so it renders and edits with every online lookup declined.
      //
      // `i-tabler-tags` — the plural — because `i-tabler-tag` names the
      // Neighbourhood group two tabs over, which matches on a genre rather than
      // holding the operator's own. The badge counts the user tags only; the
      // file's genres are the file's record and are read-only here, so they are
      // shown but never counted as something the operator put there. See
      // `TagsPane` and `countUserTags`.
      {
        id: 'track-tags',
        title: 'Tags',
        icon: 'i-tabler-tags',
        hint: 'Your own labels on this track, and the genres already written into the file for reference. The file’s genres cannot be changed here. Your labels stay in Oscine: the file changes only if you review and approve its corrections in Tools → Tag write-back, which adds these labels to its genre as well. Adding applies to whatever “Add to” is set to — this track, its album, or everything by its artist; removing a tag only ever touches this track. Local: it works with online lookups off.',
        badge: () =>
          countUserTags(useTagsStore().forTrack(usePlaybackStore().nowPlaying?.id ?? -1)),
        component: TagsPane
      }
    ]
  },
  {
    id: 'related',
    title: 'Related',
    icon: 'i-tabler-affiliate',
    groups: [
      // The catalog strand first and alone: it is derived from identity, and
      // the three below it are derived from coincidence. Two groups rather than
      // one list with a divider in it is the same distinction the divider was
      // making, drawn by the structure instead of by a row of grey text.
      {
        id: 'related-album',
        title: 'On this album',
        icon: 'i-tabler-disc',
        hint: ENQUEUE_HINT,
        badge: () => countRelatedRows(useRelatedStore().result, ALBUM_STRANDS),
        component: AlbumTracksPane
      },
      {
        id: 'related-neighbourhood',
        title: 'Looser connections',
        icon: 'i-tabler-tag',
        hint: `Matched on a shared genre, year or folder rather than on a credit, so any of the three can be a coincidence. ${ENQUEUE_HINT}`,
        badge: () => countRelatedRows(useRelatedStore().result, NEIGHBOURHOOD_STRANDS),
        component: NeighbourhoodPane
      }
    ]
  },
  // Last, and outside the reading of the three above it. Artist, track and
  // related are all about the library; this one is about the session — what
  // will play and what did.
  {
    id: 'playing',
    title: 'Playing',
    icon: 'i-tabler-player-play',
    groups: [
      {
        id: 'up-next',
        title: 'Up next',
        icon: 'i-tabler-playlist',
        hint: 'The queue empties when Oscine quits. Drag a row to reorder it; double-click to jump to it.',
        badge: () => {
          const queued = usePlaybackStore().queuedCount
          return queued === 0 ? null : queued.toLocaleString()
        },
        // Clears the hand-queued rows and not the scope. The session tier is
        // not the operator's to lose — it comes back on the next click, so a
        // Clear that wiped it would be a button that undoes nothing it did.
        // Which is also why this is gated on `queuedUserCount` while the badge
        // above counts both tiers.
        action: {
          label: 'Clear the queue',
          icon: 'i-tabler-eraser',
          available: () => usePlaybackStore().queuedUserCount > 0,
          run: () => useQueueCommandsStore().clearUser()
        },
        component: UpNextPane
      },
      {
        id: 'trail',
        title: 'Trail',
        icon: 'i-tabler-history',
        hint: `Double-click to play a track again. It cuts in, then playback resumes where it was. The last ${PLAY_HISTORY_CAP.toLocaleString()} plays are kept.`,
        badge: () => {
          const played = usePlayHistoryStore().entries.length
          return played === 0 ? null : played.toLocaleString()
        },
        // A record of what someone listened to is theirs to drop. Nothing else
        // in the app reads this table, so erasing it costs no other feature
        // anything — which is also the argument for it being out of D11's
        // bundle.
        action: {
          label: 'Clear the trail',
          icon: 'i-tabler-eraser',
          available: () => usePlayHistoryStore().entries.length > 0,
          run: () => void usePlayHistoryStore().clear()
        },
        component: TrailPane
      }
    ]
  }
])
