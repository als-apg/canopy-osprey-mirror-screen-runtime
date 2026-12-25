// pv-slider's showValue reaches the slider (as showValueLabel) only as the node states it. The
// Screen IR's default is false, and nothing fills it: Phoebus (scaledslider) states no
// showValue, PyDM and EDM state only `false`, and their sliders drew no value
// text before the slider read the prop, so an unstated one still draws none.
// caQtDM states it on every caSlider.

import { describe, expect, it } from 'vitest';
import { mapIRWidget } from './irMap.js';

const SOURCES = [
  undefined,
  'builder',
  'bob-converter',
  'edl-converter',
  'ui-converter',
  'caqtdm-converter',
];

describe('pv-slider showValue', () => {
  it('an unstated showValue stays unstated on every source (the slider draws no value text)', () => {
    for (const source of SOURCES) {
      expect(mapIRWidget('pv-slider', { pv: 'X' }, source)?.props.showValueLabel).toBeUndefined();
    }
  });

  it('a stated showValue passes through as stated', () => {
    for (const source of SOURCES) {
      expect(
        mapIRWidget('pv-slider', { pv: 'X', showValue: true }, source)?.props.showValueLabel
      ).toBe(true);
      expect(
        mapIRWidget('pv-slider', { pv: 'X', showValue: false }, source)?.props.showValueLabel
      ).toBe(false);
    }
  });
});
