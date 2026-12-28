import type { Podcast } from '@shared/podcasts'

/**
 * What the show pane asks before it removes something a refresh cannot bring
 * back. A subscription with no download and nothing played has neither, so it
 * goes without a prompt, the way an empty playlist does.
 */

export type PodcastRemoval = 'downloads' | 'subscription'

export interface PodcastRemovalPrompt {
  title: string
  message: string
  confirmLabel: string
}

export function podcastRemovalPrompt(
  podcast: Pick<Podcast, 'title' | 'episodeCount' | 'undownloadedCount' | 'unplayedCount'>,
  removal: PodcastRemoval
): PodcastRemovalPrompt | null {
  const downloaded = podcast.episodeCount - podcast.undownloadedCount
  const played = podcast.episodeCount - podcast.unplayedCount

  if (removal === 'downloads') {
    if (downloaded === 0) return null
    return {
      title: `Remove the downloads of “${podcast.title}”?`,
      message: `${episodes(downloaded)} will be deleted from disk. The show stays in your subscriptions, with its played marks.`,
      confirmLabel: 'Remove downloads'
    }
  }

  const sentences: string[] = []
  if (downloaded > 0) sentences.push(`${episodes(downloaded)} will be deleted from disk.`)
  if (played > 0) sentences.push('Its played marks go with it.')
  if (sentences.length === 0) return null
  return {
    title: `Unsubscribe from “${podcast.title}”?`,
    message: sentences.join(' '),
    confirmLabel: 'Unsubscribe'
  }
}

function episodes(count: number): string {
  return count === 1 ? '1 downloaded episode' : `${count.toLocaleString()} downloaded episodes`
}
