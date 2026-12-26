import { describe, expect, it } from 'vitest'
import { libraryTrackId } from '../../../src/renderer/panels/tunedeck/libraryTrack'

describe('libraryTrackId', () => {
  it('knows an episode from a track', () => {
    expect(libraryTrackId({ id: 7 })).toBe(7)
    expect(libraryTrackId({ id: -7 })).toBeNull()
    expect(libraryTrackId(null)).toBeNull()
  })
})
