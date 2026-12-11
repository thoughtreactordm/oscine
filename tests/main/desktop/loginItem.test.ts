import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  applyOpenAtLogin,
  autostartEntry,
  isLoginLaunch,
  quoteExecArg,
  type LoginItemHost
} from '../../../src/main/desktop/loginItem'
import { LOGIN_LAUNCH_ARG } from '@shared/settings'

function host(overrides: Partial<LoginItemHost> = {}): LoginItemHost {
  return {
    platform: 'linux',
    isPackaged: true,
    execPath: '/opt/Oscine/oscine',
    appImage: undefined,
    configHome: '/home/op/.config',
    setLoginItemSettings: vi.fn(),
    mkdir: vi.fn(async () => {}),
    writeFile: vi.fn(async () => {}),
    removeFile: vi.fn(async () => {}),
    ...overrides
  }
}

describe('applyOpenAtLogin', () => {
  it('registers nothing from a development build', async () => {
    const h = host({ isPackaged: false })
    await applyOpenAtLogin(true, h)
    expect(h.writeFile).not.toHaveBeenCalled()
    expect(h.setLoginItemSettings).not.toHaveBeenCalled()
  })

  it('uses the login-item API on Windows, with the login-launch argument', async () => {
    const h = host({ platform: 'win32', execPath: 'C:\\Program Files\\Oscine\\Oscine.exe' })
    await applyOpenAtLogin(true, h)
    expect(h.setLoginItemSettings).toHaveBeenCalledWith({
      openAtLogin: true,
      args: [LOGIN_LAUNCH_ARG]
    })
    await applyOpenAtLogin(false, h)
    expect(h.setLoginItemSettings).toHaveBeenLastCalledWith({
      openAtLogin: false,
      args: [LOGIN_LAUNCH_ARG]
    })
    expect(h.writeFile).not.toHaveBeenCalled()
  })

  it('writes an XDG autostart entry on Linux, pointing at the AppImage when there is one', async () => {
    const h = host({ appImage: '/home/op/Apps/Oscine 1.2.AppImage' })
    await applyOpenAtLogin(true, h)
    expect(h.mkdir).toHaveBeenCalledWith(join('/home/op/.config', 'autostart'))
    const [path, contents] = vi.mocked(h.writeFile).mock.calls[0] ?? []
    expect(path).toBe(join('/home/op/.config', 'autostart', 'oscine.desktop'))
    expect(contents).toContain(`Exec="/home/op/Apps/Oscine 1.2.AppImage" ${LOGIN_LAUNCH_ARG}\n`)
  })

  it('removes the autostart entry when switched off', async () => {
    const h = host()
    await applyOpenAtLogin(false, h)
    expect(h.removeFile).toHaveBeenCalledWith(
      join('/home/op/.config', 'autostart', 'oscine.desktop')
    )
    expect(h.writeFile).not.toHaveBeenCalled()
  })
})

describe('autostart entry', () => {
  it('leaves a plain path bare and quotes and escapes a reserved one', () => {
    expect(quoteExecArg('/opt/Oscine/oscine')).toBe('/opt/Oscine/oscine')
    expect(quoteExecArg('/a b/$x"y')).toBe('"/a b/\\$x\\"y"')
    expect(autostartEntry('/opt/Oscine/oscine')).toMatch(/^\[Desktop Entry\]\nType=Application\n/)
  })

  it('recognises a login launch by its argument', () => {
    expect(isLoginLaunch(['/opt/Oscine/oscine', LOGIN_LAUNCH_ARG])).toBe(true)
    expect(isLoginLaunch(['/opt/Oscine/oscine'])).toBe(false)
  })
})
