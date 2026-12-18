/**
 * Visual effects preference and GPU-capability resolution — Wave 1.
 *
 * Oscine's cover bleed, waveform ribbon and stage wash look best with a real
 * GPU: live CSS blur + saturate, and a drifting transform, are cheap when the
 * compositor caches a layer and ruinous under SwiftShader / `--disable-gpu`.
 * This module is the pure half of that gate. Main reads
 * `app.getGPUFeatureStatus()`, the renderer combines it with the durable
 * preference and `prefers-reduced-motion`, and every surface that paints
 * atmosphere asks for the resolved mode rather than inventing its own heuristic.
 *
 * Mirrors `@shared/windowControls`: detection is a heuristic, the operator
 * always has the last word (Full / Reduced), and Auto is the default that
 * degrades when the machine cannot afford the full look.
 */

/** What the operator asked for in Settings. */
export type VisualEffectsPreference = 'auto' | 'full' | 'reduced'

/** What surfaces actually paint. */
export type VisualEffectsMode = 'full' | 'reduced'

/**
 * The subset of Chromium's GPU feature status Oscine cares about.
 *
 * Values are Chromium tokens (`enabled`, `disabled_software`,
 * `unavailable_software`, `force_enabled`, …). Kept as plain strings so a
 * future Chromium rename is a runtime miss rather than a type break, and so
 * unit tests can hand in a fixture without importing Electron.
 */
export interface GpuFeatureSnapshot {
  readonly gpuCompositing: string
  readonly webgl: string
  readonly webgl2: string
}

/**
 * What main hands the renderer over IPC: the snapshot plus the boolean the
 * surfaces actually branch on.
 */
export interface GpuCapability extends GpuFeatureSnapshot {
  readonly hardwareAccelerated: boolean
}

/**
 * Chromium marks a feature as hardware-backed with these statuses. Anything
 * else — software fallback, forced off, unavailable — is treated as unaccelerated.
 */
function isHardwareStatus(value: string): boolean {
  return value === 'enabled' || value === 'enabled_readback' || value === 'force_enabled'
}

/**
 * Whether this machine can afford Oscine's full visual look.
 *
 * Compositing and WebGL must both be hardware-backed. Software compositing is
 * what makes a 40px CSS blur burn a core; software WebGL is what makes the
 * stage visualizer's WebGL tier a liability even when the probe would otherwise
 * hand out a SwiftShader context.
 */
export function gpuHardwareAccelerated(status: GpuFeatureSnapshot): boolean {
  return isHardwareStatus(status.gpuCompositing) && isHardwareStatus(status.webgl)
}

/**
 * Build the IPC payload from Chromium's raw feature map.
 *
 * Missing keys are treated as unavailable (not accelerated) rather than as
 * "unknown, assume fine" — a partial status is how a broken GPU path often
 * presents, and the safe default for Auto is Reduced.
 */
export function gpuCapabilityFromFeatureStatus(
  status: Readonly<Record<string, string>>
): GpuCapability {
  const snapshot: GpuFeatureSnapshot = {
    gpuCompositing: status.gpu_compositing ?? '',
    webgl: status.webgl ?? '',
    webgl2: status.webgl2 ?? ''
  }
  return {
    ...snapshot,
    hardwareAccelerated: gpuHardwareAccelerated(snapshot)
  }
}

export interface VisualEffectsResolveInputs {
  readonly preference: VisualEffectsPreference
  readonly hardwareAccelerated: boolean
  /**
   * The system's `prefers-reduced-motion: reduce`. Under Auto it selects
   * Reduced so the expensive live look never starts; Full still wins when the
   * operator has explicitly asked for it (CSS media queries continue to kill
   * the drift animation itself).
   */
  readonly prefersReducedMotion: boolean
}

/**
 * Resolve the preference against the machine and the motion preference.
 *
 * - `reduced` → always Reduced
 * - `full` → always Full (operator override)
 * - `auto` → Reduced when the GPU is software-only or the system asks for
 *   reduced motion; Full otherwise
 */
export function resolveVisualEffectsMode(inputs: VisualEffectsResolveInputs): VisualEffectsMode {
  switch (inputs.preference) {
    case 'reduced':
      return 'reduced'
    case 'full':
      return 'full'
    case 'auto':
      if (!inputs.hardwareAccelerated || inputs.prefersReducedMotion) return 'reduced'
      return 'full'
    default: {
      const _exhaustive: never = inputs.preference
      return _exhaustive
    }
  }
}
