import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  assertChangelogForPackageVersion,
  changelogSection,
  isPrereleaseVersion,
  unreleasedSection
} from '../../scripts/lib/changelog.mjs'

const SAMPLE = [
  '# Changelog',
  '',
  '## [Unreleased]',
  '',
  '### Added',
  '- In flight',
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
    expect(() => changelogSection(SAMPLE, '1.2')).toThrow(/no "## \[1\.2\]/)
  })

  it('rejects a missing section', () => {
    expect(() => changelogSection(SAMPLE, '1.3.0')).toThrow(/no "## \[1\.3\.0\]/)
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
})

describe('isPrereleaseVersion', () => {
  it('treats a SemVer prerelease suffix as prerelease', () => {
    expect(isPrereleaseVersion('1.2.2-alpha.1')).toBe(true)
    expect(isPrereleaseVersion('1.0.0-rc.1')).toBe(true)
  })

  it('treats a version without a hyphen as stable', () => {
    expect(isPrereleaseVersion('1.2.2')).toBe(false)
    expect(isPrereleaseVersion('1.2.1')).toBe(false)
  })
})

describe('unreleasedSection', () => {
  it('returns the Unreleased body', () => {
    expect(unreleasedSection(SAMPLE).body).toBe('### Added\n- In flight')
  })

  it('rejects a missing Unreleased heading', () => {
    expect(() => unreleasedSection('## [1.2.1] - 2026-12-10\n\n- Thing\n')).toThrow(
      /no "## \[Unreleased\]"/
    )
  })

  it('rejects an empty Unreleased section', () => {
    expect(() => unreleasedSection('## [Unreleased]\n\n## [1.2.1] - 2026-12-10\n\n- X\n')).toThrow(
      /no entries/
    )
  })
})

describe('assertChangelogForPackageVersion', () => {
  it('requires a dated section for a stable version', () => {
    expect(assertChangelogForPackageVersion(SAMPLE, '1.2.1')).toEqual({
      kind: 'released',
      date: '2026-12-10',
      body: '### Fixed\n- One thing'
    })
    expect(() => assertChangelogForPackageVersion(SAMPLE, '1.3.0')).toThrow(/no "## \[1\.3\.0\]/)
  })

  it('accepts a non-empty Unreleased section for a prerelease with no dated heading', () => {
    expect(assertChangelogForPackageVersion(SAMPLE, '1.2.2-alpha.1')).toEqual({
      kind: 'unreleased',
      body: '### Added\n- In flight'
    })
  })

  it('prefers a dated prerelease section when one exists', () => {
    const withPrerelease = [
      '# Changelog',
      '',
      '## [Unreleased]',
      '',
      '### Added',
      '- Still cooking',
      '',
      '## [1.2.2-alpha.1] - 2026-12-17',
      '',
      '### Added',
      '- Alpha notes',
      ''
    ].join('\n')
    expect(assertChangelogForPackageVersion(withPrerelease, '1.2.2-alpha.1')).toEqual({
      kind: 'released',
      date: '2026-12-17',
      body: '### Added\n- Alpha notes'
    })
  })

  it('rejects a prerelease when Unreleased is empty and no dated section exists', () => {
    const emptyUnreleased = '## [Unreleased]\n\n## [1.2.1] - 2026-12-10\n\n- Thing\n'
    expect(() => assertChangelogForPackageVersion(emptyUnreleased, '1.2.2-alpha.1')).toThrow(
      /no entries/
    )
  })

  // PR gate: package.json's version must have release notes appropriate to
  // whether it is a stable cut or an integration-branch prerelease. The release
  // workflow still calls changelogSection via changelog-section.mjs and stays
  // strict.
  it('accepts the current package.json version against CHANGELOG.md', () => {
    const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
    expect(() =>
      assertChangelogForPackageVersion(readFileSync('CHANGELOG.md', 'utf8'), version)
    ).not.toThrow()
  })
})
