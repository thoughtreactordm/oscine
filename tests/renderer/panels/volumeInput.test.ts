import { describe, expect, it } from 'vitest'
import {
  parseVolumeEntry,
  toPoints,
  wheelVolumeStep,
  WHEEL_NOTCH_PX
} from '../../../src/renderer/panels/transport/volumeInput'

const notch = (
  deltaY: number,
  deltaMode = 0
): { deltaY: number; deltaX: number; deltaMode: number } => ({
  deltaY,
  deltaX: 0,
  deltaMode
})

describe('wheelVolumeStep', () => {
  it('moves exactly one point per mouse-wheel notch, up to raise', () => {
    expect(wheelVolumeStep(0.5, notch(-120), 0)).toEqual({ volume: 0.51, carry: 0 })
    expect(wheelVolumeStep(0.5, notch(120), 0)).toEqual({ volume: 0.49, carry: 0 })
    expect(wheelVolumeStep(0.5, notch(3, 1), 0)).toEqual({ volume: 0.49, carry: 0 })
  })

  it('snaps an off-grid volume to whole points', () => {
    expect(wheelVolumeStep(0.333, notch(-100), 0).volume).toBe(0.34)
  })

  it('clamps at both ends', () => {
    expect(wheelVolumeStep(1, notch(-120), 0).volume).toBe(1)
    expect(wheelVolumeStep(0, notch(120), 0).volume).toBe(0)
  })

  it('accumulates trackpad slivers into one notch', () => {
    let step = wheelVolumeStep(0.5, notch(-20), 0)
    expect(step.volume).toBeNull()
    step = wheelVolumeStep(0.5, notch(-20), step.carry)
    expect(step.volume).toBeNull()
    step = wheelVolumeStep(0.5, notch(-20), step.carry)
    expect(step.volume).toBe(0.51)
    expect(step.carry).toBe(-60 + WHEEL_NOTCH_PX)
  })

  it('drops built-up movement when the gesture reverses', () => {
    const step = wheelVolumeStep(0.5, notch(10), -40)
    expect(step).toEqual({ volume: null, carry: 10 })
  })

  it('falls back to the horizontal axis', () => {
    expect(wheelVolumeStep(0.5, { deltaY: 0, deltaX: -120, deltaMode: 0 }, 0).volume).toBe(0.51)
  })
})

describe('parseVolumeEntry', () => {
  it('reads whole points as a position', () => {
    expect(parseVolumeEntry('42')).toBe(0.42)
    expect(parseVolumeEntry(' 7 ')).toBe(0.07)
    expect(parseVolumeEntry('33.6')).toBe(0.34)
  })

  it('clamps out-of-range entries', () => {
    expect(parseVolumeEntry('150')).toBe(1)
    expect(parseVolumeEntry('-5')).toBe(0)
  })

  it('refuses text that is not a number', () => {
    expect(parseVolumeEntry('')).toBeNull()
    expect(parseVolumeEntry('loud')).toBeNull()
  })
})

describe('toPoints', () => {
  it('rounds a position to the readout', () => {
    expect(toPoints(0.505)).toBe(51)
    expect(toPoints(1)).toBe(100)
  })
})
