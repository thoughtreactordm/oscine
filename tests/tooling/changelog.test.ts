import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { changelogSection } from '../../scripts/lib/changelog.mjs'

const SAMPLE = [
  '# Changelog',
  '',
  '## [Unreleased]',
  '',
  '## [1.2.1] - 2026-12-10',
  '',
  '### Fixed',
  '- One thing',
  '',
  '## [1.2.0] - 2026-12-03',
  '',
  '### Added',
  '- Another thing',
  '',
  '[1.2.1]: https://example.com/compare/v1.2.0...v1.2.1',
  '[1.2.0]: https://example.com/compare/v1.1.4...v1.2.0',
  ''
].join('\n')

describe('changelogSection', () => {
  it('returns the dated body up to the next section', () => {
    expect(changelogSection(SAMPLE, '1.2.1')).toEqual({
      date: '2026-12-10',
      body: '### Fixed\n- One thing'
    })
  })

  it('stops at the link-reference definitions', () => {
    expect(changelogSection(SAMPLE, '1.2.0').body).toBe('### Added\n- Another thing')
  })

  it('does not match a version that is only a prefix of another', () => {
    expect(() => changelogSection(SAMPLE, '1.2')).toThrow(/no "## \[1.2\]/)
  })

  it('rejects a missing section', () => {
    expect(() => changelogSection(SAMPLE, '1.3.0')).toThrow(/no "## \[1.3.0\]/)
  })

  it('rejects an undated section', () => {
    expect(() => changelogSection('## [1.3.0]\n\n- Thing\n', '1.3.0')).toThrow(/release date/)
  })

  it('rejects a section with no entries', () => {
    expect(() => changelogSection('## [1.3.0] - 2026-12-20\n\n### Added\n', '1.3.0')).toThrow(
      /no entries/
    )
  })

  it('reads CRLF files', () => {
    expect(changelogSection(SAMPLE.replace(/\n/g, '\r\n'), '1.2.1').body).toBe(
      '### Fixed\n- One thing'
    )
  })

  // The same check CI runs on every pull request: the version in package.json
  // must have release notes before it can be merged to main and released.
  it('has a section for the current package.json version', () => {
    const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
    expect(() => changelogSection(readFileSync('CHANGELOG.md', 'utf8'), version)).not.toThrow()
  })
})
