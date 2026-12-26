import { theme as themeIpc } from '@renderer/ipc'
import { useSettings } from '@renderer/settings'
import { THEME_OVERRIDES_KEY } from '@shared/settings'
import type { ThemeOverrides } from '@shared/theme'
import { useInstalledThemes } from './useInstalledThemes'

/**
 * Saves the operator's own token overrides as a theme before they are replaced.
 *
 * They live in one setting that picking a theme overwrites, and tuning a palette by
 * hand takes long enough that a stray choice in a menu should not end it. Kept
 * rather than asked about: what is saved shows up in that same menu, and picking it
 * puts everything back.
 *
 * Answers false when they could not be saved, which is the caller's cue to leave
 * them where they are.
 */
export function useKeepCurrentTheme(): () => Promise<boolean> {
  const settings = useSettings()
  const { refresh } = useInstalledThemes()
  const toast = useToast()

  return async () => {
    if (Object.keys(settings.get<ThemeOverrides>(THEME_OVERRIDES_KEY)).length === 0) return true
    try {
      // Main reads its own copy, and the last edit may still be in the debounce.
      await settings.flush()
      const kept = await themeIpc.keepCurrent()
      if (!kept) return true
      await refresh()
      toast.add({
        title: `Your changes are kept as “${kept.name}”`,
        description: 'Pick it from the Theme menu to go back to them.',
        icon: 'i-tabler-palette',
        color: 'primary'
      })
      return true
    } catch (error) {
      toast.add({
        title: 'The theme was not changed',
        description: `Your own changes to it could not be saved first. ${(error as Error).message}`,
        icon: 'i-tabler-alert-triangle',
        color: 'error'
      })
      return false
    }
  }
}
