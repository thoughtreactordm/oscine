import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SettingsService } from '../../../src/main/settings/service'
import { FsThemeFileService } from '../../../src/main/theme/service'
import { THEME_MODE_KEY, THEME_NAME_KEY, THEME_OVERRIDES_KEY } from '../../../src/shared/settings'

vi.mock('electron', () => ({ shell: { openPath: vi.fn() } }))

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oscine-themes-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function service(picked: string): FsThemeFileService {
  const values: Record<string, unknown> = {
    [THEME_NAME_KEY]: 'oscine',
    [THEME_MODE_KEY]: 'dark',
    [THEME_OVERRIDES_KEY]: {}
  }
  return new FsThemeFileService({
    settings: { get: (key: string) => values[key] } as unknown as SettingsService,
    themesDir: join(dir, 'themes'),
    pickExportFile: async () => picked,
    pickImportFile: async () => picked
  })
}

describe('theme files', () => {
  it('keeps a theme the dialog never asked about replacing', async () => {
    writeFileSync(join(dir, 'mine.osctheme'), 'an older theme')

    const result = await service(join(dir, 'mine')).exportTheme({ name: 'Mine' })

    expect(result).toEqual({ fileName: 'mine (2).osctheme' })
    expect(readFileSync(join(dir, 'mine.osctheme'), 'utf8')).toBe('an older theme')
  })

  it('imports a copy beside a theme that already has its name', async () => {
    const path = join(dir, 'shared.osctheme')
    await service(path).exportTheme({ name: 'Mine' })

    await expect(service(path).importTheme()).resolves.toMatchObject({ id: 'mine' })
    await expect(service(path).importTheme()).resolves.toMatchObject({ id: 'mine-2' })
    expect(readdirSync(join(dir, 'themes')).sort()).toEqual(['mine-2.osctheme', 'mine.osctheme'])
    expect(readFileSync(join(dir, 'themes', 'mine.osctheme'))).toEqual(readFileSync(path))
  })
})
