// caQtDM's level rules, each against its line in `ctl/cacamera.cpp` / `ctl/cascan2d.cpp`.
import { describe, expect, it } from 'vitest';
import {
  autoLevels,
  cameraLevels,
  colorChannel,
  colorCorrection,
  colorGrey,
  fixedLevels,
  monoGrey,
  monoIndex,
  scanIndices,
  toByte,
} from './levels.js';

describe('camera levels', () => {
  it('auto is the data min/max (cacamera.cpp:2252-2253)', () => {
    expect(autoLevels(12, 4000)).toEqual({ min: 12, max: 4000 });
  });

  it('auto widens equal levels by one either side (cacamera.cpp:2255-2259)', () => {
    expect(autoLevels(10, 10)).toEqual({ min: 9, max: 11 });
  });

  it('auto keeps the minimum at or below 65535 (cacamera.cpp:2011-2012)', () => {
    expect(autoLevels(70000, 80000)).toEqual({ min: 65535, max: 80000 });
  });

  it('fixed levels swap when inverted (cacamera.cpp:2286-2291)', () => {
    expect(fixedLevels(4500, 800)).toEqual({ min: 800, max: 4500 });
  });

  it('fixed equal levels draw with max = min + 1000 (cacamera.cpp:2292)', () => {
    expect(fixedLevels(5, 5)).toEqual({ min: 5, max: 1005 });
  });

  it('fixed levels are integers (getMin/getMax, cacamera.cpp:1070-1081)', () => {
    expect(fixedLevels(800.7, 4500.2)).toEqual({ min: 800, max: 4500 });
  });

  it('cameraLevels picks by setting', () => {
    expect(cameraLevels({ mode: 'auto' }, 3, 9)).toEqual({ min: 3, max: 9 });
    expect(cameraLevels({ mode: 'fixed', min: 800, max: 4500 }, 3, 9)).toEqual({
      min: 800,
      max: 4500,
    });
  });
});

describe('sample scaling', () => {
  it('as-is / grey: value × 255 / (max − min), min not subtracted (cacamera.cpp:1162-1171)', () => {
    expect(monoGrey(100, { min: 50, max: 150 })).toBe(255);
    // single-precision correction, as caQtDM's float: 40 × 2.55f rounds to 102
    expect(monoGrey(40, { min: 50, max: 150 })).toBe(102);
    expect(monoGrey(1000, { min: 50, max: 150 })).toBe(255);
  });

  it('maps: (value − min) × 255 / (max − min), clamped (cacamera.cpp:1177-1187)', () => {
    expect(monoIndex(100, { min: 50, max: 150 })).toBe(127);
    expect(monoIndex(20, { min: 50, max: 150 })).toBe(0);
    expect(monoIndex(500, { min: 50, max: 150 })).toBe(255);
  });

  it('colour frames scale by 255 / max and ignore min (cacamera.cpp:1357)', () => {
    expect(colorCorrection({ min: 100, max: 255 })).toBe(1);
    expect(colorCorrection({ min: 0, max: 0 })).toBe(1);
    expect(colorChannel(100, colorCorrection({ min: 99, max: 510 }))).toBe(50);
  });

  it("colour to grey uses caQtDM's (int) 2.2 = 2 factor (cacamera.cpp:1244)", () => {
    expect(colorGrey(100, 50, 20, 1)).toBe(123);
  });

  it('toByte truncates, clamps and maps NaN to 0', () => {
    expect(toByte(12.9)).toBe(12);
    expect(toByte(-3)).toBe(0);
    expect(toByte(300)).toBe(255);
    expect(toByte(NaN)).toBe(0);
  });
});

describe('scanIndices (cascan2d.cpp:811-880)', () => {
  it("auto: the held image spans the map, in caQtDM's single precision", () => {
    // 100 × 655.35f = 65534.99… truncates to 65534, which maps to 254
    expect([...scanIndices([0, 50, 100], { mode: 'auto' })]).toEqual([0, 127, 254]);
    expect([...scanIndices([0, 65535], { mode: 'auto' })]).toEqual([0, 255]);
  });

  it('corpus fixed 0..65535 equals auto', () => {
    expect([...scanIndices([0, 50, 100], { mode: 'fixed', min: 0, max: 65535 })]).toEqual([
      0, 127, 254,
    ]);
  });

  it('fixed levels apply only when max > min, else auto (cascan2d.cpp:877)', () => {
    expect([...scanIndices([0, 50, 100], { mode: 'fixed', min: 100, max: 50 })]).toEqual([
      0, 127, 254,
    ]);
    expect([...scanIndices([0, 50, 100], { mode: 'fixed', min: 7, max: 7 })]).toEqual([
      0, 127, 254,
    ]);
  });

  it('fixed levels apply to the normalised index 0..(max − min) (cascan2d.cpp:848-857)', () => {
    expect([...scanIndices([0, 50, 100], { mode: 'fixed', min: 0, max: 1000 })]).toEqual([
      0, 127, 255,
    ]);
    // the index is 0, 250, 500: below min = 500 caQtDM's `uint` arithmetic
    // wraps and clamps to the top entry (cascan2d.cpp:813, 817, 856-857)
    expect([...scanIndices([0, 50, 100], { mode: 'fixed', min: 500, max: 1000 })]).toEqual([
      255, 255, 0,
    ]);
  });

  it('a held image of equal samples maps to 0', () => {
    expect([...scanIndices([4, 4, 4], { mode: 'auto' })]).toEqual([0, 0, 0]);
  });
});
