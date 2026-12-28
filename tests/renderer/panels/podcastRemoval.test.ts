import { describe, expect, it } from 'vitest'
import { podcastRemovalPrompt } from '../../../src/renderer/panels/podcastRemoval'

const show = (downloaded: number, played: number) => ({
  title: 'Show',
  episodeCount: 10,
  undownloadedCount: 10 - downloaded,
  unplayedCount: 10 - played
})

describe('podcastRemovalPrompt', () => {
  it('names how many downloads go and that played marks do too', () => {
    expect(podcastRemovalPrompt(show(3, 2), 'subscription')?.message).toBe(
      '3 downloaded episodes will be deleted from disk. Its played marks go with it.'
    )
    expect(podcastRemovalPrompt(show(1, 0), 'subscription')?.message).toBe(
      '1 downloaded episode will be deleted from disk.'
    )
  })

  it('says removing downloads keeps the show', () => {
    expect(podcastRemovalPrompt(show(3, 2), 'downloads')?.message).toBe(
      '3 downloaded episodes will be deleted from disk. The show stays in your subscriptions, with its played marks.'
    )
  })

  it('asks nothing when nothing would be lost', () => {
    expect(podcastRemovalPrompt(show(0, 0), 'subscription')).toBeNull()
    expect(podcastRemovalPrompt(show(0, 4), 'downloads')).toBeNull()
  })
})
