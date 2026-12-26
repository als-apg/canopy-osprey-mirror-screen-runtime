// caQtDM's colour-map tables, spot-checked entry by entry against the maps of
// `colormaps.h` sampled as `colormaps.cpp:45-130` samples them.
import { describe, expect, it } from 'vitest';
import {
  COLOR_MAP_SIZE,
  colorMapTable,
  customEntryColor,
  tableColor,
  type Rgb,
} from './colorMaps.js';

const at = (
  name: Parameters<typeof colorMapTable>[0],
  i: number,
  custom?: Parameters<typeof colorMapTable>[1]
): Rgb => tableColor(colorMapTable(name, custom), i);

/** CameraExpert.ui's discrete custom map. */
const CORPUS_CUSTOM = '2;15;9;17;11;16;10;14;8;13;7;18;12;3'.split(';');

describe('colorMapTable', () => {
  it('has 256 RGB entries per map', () => {
    for (const name of ['grey', 'wavelength', 'hot', 'heat', 'jet'] as const) {
      expect(colorMapTable(name)).toHaveLength(COLOR_MAP_SIZE * 3);
    }
  });

  it('grey is the identity ramp; as-is shares it', () => {
    expect(at('grey', 0)).toEqual([0, 0, 0]);
    expect(at('grey', 100)).toEqual([100, 100, 100]);
    expect(at('grey', 255)).toEqual([255, 255, 255]);
    expect(colorMapTable('as-is')).toBe(colorMapTable('grey'));
  });

  it('wavelength: index 0 is the constructor colour (80, 80, 0), then the spectrum', () => {
    expect(at('wavelength', 0)).toEqual([80, 80, 0]);
    expect(at('wavelength', 128)).toEqual([255, 252, 0]); // 580.8 nm
    expect(at('wavelength', 255)).toEqual([97, 0, 0]); // 780 nm, 0.3 intensity
  });

  it('hot: four entries per step of its 64-entry ramps', () => {
    expect(at('hot', 0)).toEqual([0, 0, 0]);
    expect(at('hot', 100)).toEqual([252, 0, 0]);
    expect(at('hot', 128)).toEqual([255, 68, 0]);
    expect(at('hot', 230)).toEqual([255, 255, 133]);
    expect(at('hot', 255)).toEqual([255, 255, 255]);
  });

  it('heat: index 0 is the constructor black, then blue through red to yellow', () => {
    expect(at('heat', 0)).toEqual([0, 0, 0]);
    expect(at('heat', 1)).toEqual([0, 251, 255]);
    expect(at('heat', 128)).toEqual([255, 0, 253]);
    expect(at('heat', 255)).toEqual([255, 255, 0]);
  });

  it('jet: blends between its stops, with none at 11/13', () => {
    expect(at('jet', 0)).toEqual([0, 0, 189]);
    expect(at('jet', 10)).toEqual([0, 0, 223]);
    expect(at('jet', 128)).toEqual([101, 255, 159]);
    expect(at('jet', 230)).toEqual([255, 83, 0]); // from 10/13 straight to 12/13
    expect(at('jet', 255)).toEqual([189, 0, 0]);
  });

  it('custom discrete: fixed bands of Qt global colours at i / n', () => {
    const custom = { colors: CORPUS_CUSTOM, discrete: true };
    expect(at('custom', 0, custom)).toEqual([0, 0, 0]); // black
    expect(at('custom', 18, custom)).toEqual([0, 0, 0]); // below 1/14
    expect(at('custom', 20, custom)).toEqual([0, 0, 128]); // darkBlue from 1/14
    expect(at('custom', 128, custom)).toEqual([0, 128, 0]); // darkGreen from 7/14
    expect(at('custom', 255, custom)).toEqual([255, 255, 255]); // white
  });

  it('custom continuous: blends between the same stops', () => {
    const custom = { colors: CORPUS_CUSTOM };
    expect(at('custom', 18, custom)).toEqual([0, 0, 126]);
    expect(at('custom', 128, custom)).toEqual([0, 131, 0]);
  });

  it('custom with two entries or fewer falls back to wavelength', () => {
    expect(colorMapTable('custom', { colors: ['7', '9'] })).toBe(colorMapTable('wavelength'));
    expect(colorMapTable('custom')).toBe(colorMapTable('wavelength'));
  });
});

describe('customEntryColor', () => {
  it('reads Qt::GlobalColor indices, numbers or numeric strings', () => {
    expect(customEntryColor(7)).toEqual([255, 0, 0]);
    expect(customEntryColor('18')).toEqual([128, 128, 0]);
    expect(customEntryColor(' 9 ')).toEqual([0, 0, 255]);
  });

  it('draws anything else black, as caQtDM does', () => {
    expect(customEntryColor('red')).toEqual([0, 0, 0]);
    expect(customEntryColor(99)).toEqual([0, 0, 0]);
    expect(customEntryColor(2.5)).toEqual([0, 0, 0]);
  });

  it('takes a #rrggbb string as that colour', () => {
    expect(customEntryColor('#10a0ff')).toEqual([16, 160, 255]);
  });
});
