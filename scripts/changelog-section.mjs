/**
 * Prints (or writes) the CHANGELOG.md section for a version, and fails if it is
 * missing, undated or empty. The version defaults to package.json's.
 *
 * The release gate in ci.yml runs it with `--out` to produce the GitHub release
 * body. It always demands a dated section — including for a prerelease tag —
 * so a cut cannot ship without release notes. Pull requests use the softer
 * `assertChangelogForPackageVersion` check in tests/tooling/changelog.test.ts
 * (Unreleased is enough for an integration-branch alpha). See
 * scripts/lib/changelog.mjs.
 *
 *   node scripts/changelog-section.mjs                    # check current version
 *   node scripts/changelog-section.mjs 1.1.0              # print another version
 *   node scripts/changelog-section.mjs --out notes.md     # write the body to a file
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { changelogSection } from './lib/changelog.mjs'

const args = process.argv.slice(2)
const outFlag = args.indexOf('--out')
const out = outFlag === -1 ? null : args[outFlag + 1]
const positional = args.filter(
  (arg, i) => !arg.startsWith('--') && (outFlag === -1 || i !== outFlag + 1)
)
const version =
  positional[0]?.replace(/^v/, '') ?? JSON.parse(readFileSync('package.json', 'utf8')).version

try {
  const { body } = changelogSection(readFileSync('CHANGELOG.md', 'utf8'), version)
  if (out) {
    writeFileSync(out, `${body}\n`)
    console.log(`Wrote release notes for ${version} to ${out}.`)
  } else {
    console.log(body)
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
