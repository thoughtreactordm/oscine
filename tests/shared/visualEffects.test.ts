import { describe, expect, it } from 'vitest'
import {
  gpuCapabilityFromFeatureStatus,
  gpuHardwareAccelerated,
  resolveVisualEffectsMode
} from '@shared/visualEffects'

describe('gpuHardwareAccelerated', () => {
  it('accepts hardware compositing and WebGL', () => {
    expect(
      gpuHardwareAccelerated({
        gpuCompositing: 'enabled',
        webgl: 'enabled',
        webgl2: 'enabled'
      })
    ).toBe(true)
    expect(
      gpuHardwareAccelerated({
        gpuCompositing: 'enabled_readback',
        webgl: 'force_enabled',
        webgl2: 'enabled'
      })
    ).toBe(true)
  })

  it('rejects software compositing even when WebGL looks fine', () => {
    expect(
      gpuHardwareAccelerated({
        gpuCompositing: 'disabled_software',
        webgl: 'enabled',
        webgl2: 'enabled'
      })
    ).toBe(false)
  })

  it('rejects software or missing WebGL', () => {
    expect(
      gpuHardwareAccelerated({
        gpuCompositing: 'enabled',
        webgl: 'unavailable_software',
        webgl2: 'unavailable_software'
      })
    ).toBe(false)
    expect(
      gpuHardwareAccelerated({
        gpuCompositing: 'enabled',
        webgl: '',
        webgl2: ''
      })
    ).toBe(false)
  })
})

describe('gpuCapabilityFromFeatureStatus', () => {
  it('maps Chromium keys and fills missing ones as empty', () => {
    const capability = gpuCapabilityFromFeatureStatus({
      gpu_compositing: 'disabled_software',
      webgl: 'unavailable_software',
      webgl2: 'unavailable_software'
    })
    expect(capability).toEqual({
      gpuCompositing: 'disabled_software',
      webgl: 'unavailable_software',
      webgl2: 'unavailable_software',
      hardwareAccelerated: false
    })

    expect(gpuCapabilityFromFeatureStatus({}).hardwareAccelerated).toBe(false)
  })
})

describe('resolveVisualEffectsMode', () => {
  it('honours an explicit Reduced or Full preference', () => {
    expect(
      resolveVisualEffectsMode({
        preference: 'reduced',
        hardwareAccelerated: true,
        prefersReducedMotion: false
      })
    ).toBe('reduced')
    expect(
      resolveVisualEffectsMode({
        preference: 'full',
        hardwareAccelerated: false,
        prefersReducedMotion: true
      })
    ).toBe('full')
  })

  it('under Auto, degrades when the GPU is software-only', () => {
    expect(
      resolveVisualEffectsMode({
        preference: 'auto',
        hardwareAccelerated: false,
        prefersReducedMotion: false
      })
    ).toBe('reduced')
  })

  it('under Auto, degrades when the system asks for reduced motion', () => {
    expect(
      resolveVisualEffectsMode({
        preference: 'auto',
        hardwareAccelerated: true,
        prefersReducedMotion: true
      })
    ).toBe('reduced')
  })

  it('under Auto, keeps Full on an accelerated machine without reduced motion', () => {
    expect(
      resolveVisualEffectsMode({
        preference: 'auto',
        hardwareAccelerated: true,
        prefersReducedMotion: false
      })
    ).toBe('full')
  })
})
