// A pv-label's stated showUnits reaches the display as stated, false included:
// the caQtDM converter states it on every readout (false unless the .ui sets
// unitsEnabled, calineedit.cpp:79), and a dropped false would let the display's
// own default print the units. A label that states nothing gets no key. The
// same holds for pv-text-input, whose showUnits the caQtDM converter states on
// every caTextEntry (a caLineEdit, so false unless the .ui sets unitsEnabled).

import { describe, expect, it } from 'vitest';
import { irMapManifest, mapIRWidget } from './irMap.js';

const SOURCES = [
  'caqtdm-converter',
  undefined,
  'builder',
  'bob-converter',
  'edl-converter',
  'ui-converter',
];

describe('pv-label showUnits', () => {
  for (const source of SOURCES) {
    it(`carries a stated showUnits through for ${String(source)}`, () => {
      expect(mapIRWidget('pv-label', { pv: 'X', showUnits: false }, source)?.props.showUnits).toBe(
        false
      );
      expect(mapIRWidget('pv-label', { pv: 'X', showUnits: true }, source)?.props.showUnits).toBe(
        true
      );
    });

    it(`states no showUnits for ${String(source)} when the node states none`, () => {
      expect(mapIRWidget('pv-label', { pv: 'X' }, source)?.props).not.toHaveProperty('showUnits');
    });
  }
});

describe('pv-text-input showUnits', () => {
  for (const source of SOURCES) {
    it(`carries a stated showUnits through for ${String(source)}`, () => {
      expect(
        mapIRWidget('pv-text-input', { pv: 'X', showUnits: false }, source)?.props.showUnits
      ).toBe(false);
      expect(
        mapIRWidget('pv-text-input', { pv: 'X', showUnits: true }, source)?.props.showUnits
      ).toBe(true);
    });

    it(`states no showUnits for ${String(source)} when the node states none`, () => {
      expect(mapIRWidget('pv-text-input', { pv: 'X' }, source)?.props).not.toHaveProperty(
        'showUnits'
      );
    });
  }

  it('drops a showUnits that is not a boolean, as the spec types it', () => {
    expect(mapIRWidget('pv-text-input', { pv: 'X', showUnits: 'yes' })?.props).not.toHaveProperty(
      'showUnits'
    );
  });

  it('is in what pv-text-input consumes', () => {
    expect(irMapManifest()['pv-text-input'].consumes).toContain('showUnits');
  });
});
