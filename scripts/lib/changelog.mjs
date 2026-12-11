/**
 * Reads one version's section out of CHANGELOG.md (Keep a Changelog format).
 *
 * CHANGELOG.md is the single source of release notes: the release gate in
 * ci.yml publishes the section for the version being cut as the GitHub release
 * body, and the website renders the release body. So a missing, undated or empty
 * section is an error rather than something to paper over with generated notes,
 * which is how the early releases ended up as lists of PR titles.
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Returns `{ date, body }` for `version`, or throws with a message that says
 * what to fix. `body` is the markdown under the heading, trimmed, without the
 * heading itself or the trailing link-reference definitions.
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

  const bodyLines = []
  for (const line of lines.slice(start + 1)) {
    if (/^## /.test(line) || /^\[[^\]]+\]:\s/.test(line)) break
    bodyLines.push(line)
  }
  const body = bodyLines.join('\n').trim()
  if (!/^\s*[-*] \S/m.test(body)) {
    throw new Error(`CHANGELOG.md section for ${version} has no entries.`)
  }

  return { date, body }
}
