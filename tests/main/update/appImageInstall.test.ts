import { describe, expect, it, vi } from 'vitest'
import {
  RELAUNCH_SCRIPT,
  relaunchArgs,
  replaceAppImageInPlace,
  scheduleAppImageRelaunch,
  type AppImageInstallFs
} from '../../../src/main/update/appImageInstall'

function recordingFs(failOn?: keyof AppImageInstallFs): {
  fs: AppImageInstallFs
  calls: string[]
} {
  const calls: string[] = []
  const step =
    (name: keyof AppImageInstallFs) =>
    (...args: unknown[]): void => {
      calls.push(`${name} ${args.join(' ')}`)
      if (name === failOn) throw new Error(`${name} failed`)
    }
  return {
    calls,
    fs: {
      copyFile: step('copyFile'),
      chmod: step('chmod'),
      rename: step('rename'),
      remove: step('remove')
    }
  }
}

const request = {
  downloadedFile: '/home/op/.cache/oscine-updater/pending/Oscine-1.2.1.AppImage',
  appImagePath: '/home/op/.local/bin/Oscine-1.2.0.AppImage',
  pid: 4242
}

describe('replaceAppImageInPlace', () => {
  it('keeps the launched path even when its name carries the old version', () => {
    const { fs, calls } = recordingFs()
    expect(replaceAppImageInPlace(request, fs)).toBe(request.appImagePath)
    const staging = '/home/op/.local/bin/.Oscine-1.2.0.AppImage.update-4242'
    expect(calls).toEqual([
      `copyFile ${request.downloadedFile} ${staging}`,
      `chmod ${staging} ${0o755}`,
      `rename ${staging} ${request.appImagePath}`,
      `remove ${request.downloadedFile}`
    ])
  })

  it('leaves the original untouched and cleans the staging copy on failure', () => {
    const { fs, calls } = recordingFs('chmod')
    expect(() => replaceAppImageInPlace(request, fs)).toThrow('chmod failed')
    expect(calls.some((call) => call.startsWith('rename'))).toBe(false)
    expect(calls.at(-1)).toBe('remove /home/op/.local/bin/.Oscine-1.2.0.AppImage.update-4242')
  })

  it('rejects a relative APPIMAGE', () => {
    const { fs, calls } = recordingFs()
    expect(() =>
      replaceAppImageInPlace({ ...request, appImagePath: 'Oscine.AppImage' }, fs)
    ).toThrow(/absolute/)
    expect(calls).toEqual([])
  })
})

describe('relaunch', () => {
  it('keeps flags and drops opened files and the argv[0]', () => {
    expect(
      relaunchArgs([
        '/tmp/.mount_x/oscine',
        '--no-sandbox',
        '/music/a.flac',
        '--ozone-platform=wayland'
      ])
    ).toEqual(['--no-sandbox', '--ozone-platform=wayland'])
  })

  it('spawns a detached sh waiter for the old PID with a clean AppImage env', () => {
    const run = vi.fn()
    scheduleAppImageRelaunch(
      {
        appImagePath: request.appImagePath,
        pid: 4242,
        argv: ['/tmp/.mount_x/oscine', '--no-sandbox'],
        env: { HOME: '/home/op', APPIMAGE: request.appImagePath, APPDIR: '/tmp/.mount_x' }
      },
      run
    )
    expect(run).toHaveBeenCalledWith(
      '/bin/sh',
      ['-c', RELAUNCH_SCRIPT, 'oscine-relaunch', '4242', request.appImagePath, '--no-sandbox'],
      { HOME: '/home/op' }
    )
  })
})
