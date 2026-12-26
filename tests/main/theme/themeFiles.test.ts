import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SettingsService } from '../../../src/main/settings/service'
import { FsThemeFileService } from '../../../src/main/theme/service'
import { THEME_MODE_KEY, THEME_NAME_KEY, THEME_OVERRIDES_KEY } from '../../../src/shared/settings'
import { buildThemeFile } from '../../../src/shared/theme'

vi.mock('electron', () => ({ shell: { openPath: async () => '' } }))

/**
 * Keeping the operator's own token overrides when something is about to replace
 * them: what is saved, and when there is nothing to save.
 */
describe('FsThemeFileService.keepCurrent', () => {
  let dir: string
  let values: Record<string, unknown>
  let themes: FsThemeFileService

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'oscine-themes-'))
    values = {
      [THEME_NAME_KEY]: 'oscine',
      [THEME_MODE_KEY]: 'dark',
      [THEME_OVERRIDES_KEY]: { 'font.body': 'Inter' }
    }
    themes = new FsThemeFileService({
      settings: { get: (key: string) => values[key] } as unknown as SettingsService,
      themesDir: dir
    })
  })

  afterEach(() => rm(dir, { recursive: true, force: true }))

  it('saves overrides no file holds as a theme the picker lists', async () => {
    const kept = await themes.keepCurrent()

    expect(kept?.name).toBe('Oscine (edited)')
    expect(await themes.listInstalled()).toEqual([
      { ...kept, base: 'oscine', mode: 'dark', overrides: { 'font.body': 'Inter' } }
    ])
  })

  it('saves nothing when there are no overrides, or a file already holds them', async () => {
    await themes.keepCurrent()
    expect(await themes.keepCurrent()).toBeNull()
    expect(await readdir(dir)).toHaveLength(1)

    values[THEME_OVERRIDES_KEY] = {}
    expect(await themes.keepCurrent()).toBeNull()
  })

  it('never replaces a theme that is already there', async () => {
    await themes.keepCurrent()
    values[THEME_OVERRIDES_KEY] = { 'font.body': 'Sora' }
    expect((await themes.keepCurrent())?.name).toBe('Oscine (edited 2)')

    // A file under the next name on disk that carries another inside.
    const other = buildThemeFile({ name: 'Other', base: 'oscine', mode: 'dark', overrides: {} })
    await writeFile(join(dir, 'oscine-edited-3.osctheme'), JSON.stringify(other))
    values[THEME_OVERRIDES_KEY] = { 'font.body': 'Roboto' }
    expect((await themes.keepCurrent())?.id).toBe('oscine-edited-3-2')
    expect(new Set((await themes.listInstalled()).map((theme) => theme.name))).toEqual(
      new Set(['Oscine (edited)', 'Oscine (edited 2)', 'Oscine (edited 3)', 'Other'])
    )
  })
})
