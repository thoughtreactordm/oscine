/** Types for `changelog.mjs`, the CHANGELOG.md section reader the release gate uses. */

export function changelogSection(
  changelog: string,
  version: string
): { readonly date: string; readonly body: string }
