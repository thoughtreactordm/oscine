/** Types for `changelog.mjs`, the CHANGELOG.md section reader the release gate uses. */

export function isPrereleaseVersion(version: string): boolean

export function changelogSection(
  changelog: string,
  version: string
): { readonly date: string; readonly body: string }

export function unreleasedSection(changelog: string): { readonly body: string }

export function assertChangelogForPackageVersion(
  changelog: string,
  version: string
):
  | { readonly kind: 'released'; readonly date: string; readonly body: string }
  | { readonly kind: 'unreleased'; readonly body: string }
