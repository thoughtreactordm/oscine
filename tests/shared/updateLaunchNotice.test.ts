import { describe, expect, it } from 'vitest'
import { launchUpdateNotice, type UpdateStatus } from '@shared/update'

const base: UpdateStatus = {
  kind: 'up-to-date',
  channel: 'appimage',
  currentVersion: '1.2.1',
  availableVersion: null,
  progress: null,
  error: null,
  errorDetail: null,
  releasesUrl: 'https://example.invalid/releases'
}

describe('launch update notice', () => {
  it('speaks only for an available release', () => {
    expect(launchUpdateNotice({ ...base, kind: 'available', availableVersion: '1.2.2' })).toEqual({
      kind: 'in-app',
      version: '1.2.2'
    })
    expect(
      launchUpdateNotice({
        ...base,
        channel: 'external',
        kind: 'available-external',
        availableVersion: '1.2.2'
      })
    ).toEqual({ kind: 'external', version: '1.2.2' })
  })

  it('is silent for every other outcome', () => {
    for (const kind of ['idle', 'unsupported', 'checking', 'up-to-date', 'error'] as const) {
      expect(launchUpdateNotice({ ...base, kind })).toBeNull()
    }
    expect(launchUpdateNotice({ ...base, kind: 'available', availableVersion: null })).toBeNull()
  })
})
