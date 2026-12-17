/**
 * Reads one version's section out of CHANGELOG.md (Keep a Changelog format).
 *
 * CHANGELOG.md is the single source of release notes: the release gate in
 * ci.yml publishes the section for the version being cut as the GitHub release
 * body, and the website renders the release body. So a missing, undated or empty
 * section is an error rather than something to paper over with generated notes,
 * which is how the early releases ended up as lists of PR titles.
 *
 * Integration-branch prereleases (`1.2.2-alpha.1`) keep landing under
 * `## [Unreleased]` until a real cut renames that heading. The release gate
 * (`changelogSection` / `changelog-section.mjs`) stays strict; the PR-time
 * package-version check uses {@link assertChangelogForPackageVersion} so an
 * alpha bump does not demand a dated heading that Keep a Changelog says to
 * write only at release.
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * SemVer prerelease: any version whose string form contains `-`
 * (`1.2.2-alpha.1`, `1.0.0-rc.1`). Stable releases have none.
 *
 * @param {string} version
 */
export function isPrereleaseVersion(version) {
  return version.includes('-')
}

/**
 * The body under a `## […]` heading, trimmed, stopping at the next section or
 * a link-reference definition. Shared by dated sections and Unreleased.
 *
 * @param {string[]} lines
 * @param {number} start index of the heading line
 */
function sectionBody(lines, start) {
  const bodyLines = []
  for (const line of lines.slice(start + 1)) {
    if (/^## /.test(line) || /^\[[^\]]+\]:\s/.test(line)) break
    bodyLines.push(line)
  }
  return bodyLines.join('\n').trim()
}

function requireEntries(body, label) {
  if (!/^\s*[-*] \S/m.test(body)) {
    throw new Error(`CHANGELOG.md section for ${label} has no entries.`)
  }
}

/**
 * Returns `{ date, body }` for `version`, or throws with a message that says
 * what to fix. `body` is the markdown under the heading, trimmed, without the
 * heading itself or the trailing link-reference definitions.
 *
 * Strict: a dated heading with at least one entry. The release gate and any
 * stable package version use this; do not soften it for prereleases.
 *
 * @param {string} changelog full text of CHANGELOG.md
 * @param {string} version   e.g. "1.2.1" (no leading "v")
 */
export function changelogSection(changelog, version) {
  const lines = changelog.split(/\r?\n/)
  const heading = new RegExp(`^## \\[${escapeRegExp(version)}\\](.*)$`)
  const start = lines.findIndex((line) => heading.test(line))
  if (start === -1) {
    throw new Error(
      `CHANGELOG.md has no "## [${version}] - YYYY-MM-DD" section. ` +
        `Rename "## [Unreleased]" to it (or add one) before bumping the version.`
    )
  }

  const rest = heading.exec(lines[start])[1].trim()
  const date = rest.replace(/^-\s*/, '')
  if (!DATE.test(date)) {
    throw new Error(
      `CHANGELOG.md section for ${version} needs a release date: "## [${version}] - YYYY-MM-DD".`
    )
  }

  const body = sectionBody(lines, start)
  requireEntries(body, version)

  return { date, body }
}

/**
 * Returns `{ body }` for `## [Unreleased]`, or throws when the heading is
 * missing or has no bullet entries.
 *
 * @param {string} changelog
 */
export function unreleasedSection(changelog) {
  const lines = changelog.split(/\r?\n/)
  const start = lines.findIndex((line) => /^## \[Unreleased\]\s*$/.test(line))
  if (start === -1) {
    throw new Error('CHANGELOG.md has no "## [Unreleased]" section.')
  }
  const body = sectionBody(lines, start)
  requireEntries(body, 'Unreleased')
  return { body }
}

/**
 * What a pull-request check demands of CHANGELOG.md for the version in
 * package.json.
 *
 * - Stable (`1.2.2`): the same dated section the release gate requires.
 * - Prerelease (`1.2.2-alpha.1`): either that dated section (if someone already
 *   cut notes for the exact prerelease tag) or a non-empty `## [Unreleased]`,
 *   which is where Keep a Changelog says in-flight work lands.
 *
 * @param {string} changelog
 * @param {string} version
 * @returns {{ kind: 'released', date: string, body: string } | { kind: 'unreleased', body: string }}
 */
export function assertChangelogForPackageVersion(changelog, version) {
  if (!isPrereleaseVersion(version)) {
    const section = changelogSection(changelog, version)
    return { kind: 'released', date: section.date, body: section.body }
  }

  const lines = changelog.split(/\r?\n/)
  const heading = new RegExp(`^## \\[${escapeRegExp(version)}\\]`)
  if (lines.some((line) => heading.test(line))) {
    const section = changelogSection(changelog, version)
    return { kind: 'released', date: section.date, body: section.body }
  }

  const section = unreleasedSection(changelog)
  return { kind: 'unreleased', body: section.body }
}
