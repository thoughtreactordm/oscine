import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SETTING_CATEGORIES } from '@shared/settings'

/**
 * The settings rail's icons are named in `src/shared/settings/kernel.ts`, which
 * the Iconify client-bundle scan never reads (it is rooted at the renderer). A
 * name left out of the explicit `clientBundle.icons` list in the Vite config
 * draws as an empty box, with no build warning, unless some component happens
 * to use the same icon. That coincidence hid the gap before, so this checks the
 * list itself rather than whether the icon happens to show up on screen.
 */
describe('settings category icons', () => {
  it('lists every category icon in the Iconify client bundle', () => {
    const config = readFileSync(resolve(__dirname, '../../electron.vite.config.ts'), 'utf8')
    const missing = SETTING_CATEGORIES.map((category) => category.icon).filter(
      (icon) => !config.includes(`'${icon}'`)
    )
    expect(missing).toEqual([])
  })
})
