// The Screen IR props that carry caQtDM's remaining looks reach the widget
// under their IR names on every source: pv-meter limitsFromPV,
// pv-multi-state-led gradientStyle, pv-enum-combobox labelItem, pv-radio-group
// itemsReversed, pv-slider scalePosition and its value-text format, pv-label
// arrayText, text-label padding and tabs pageGrid.rowTitles. A node that
// states none of them maps as before. related-display-button showIcon is in
// irMap.test.ts with the other launcher icons.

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

const CASES: { type: string; base: Record<string, unknown>; stated: Record<string, unknown> }[] = [
  { type: 'pv-meter', base: { pv: 'X', min: 0, max: 1000 }, stated: { limitsFromPV: true } },
  { type: 'pv-meter', base: { pv: 'X', min: 0, max: 1000 }, stated: { limitsFromPV: false } },
  {
    type: 'pv-multi-state-led',
    base: { pv: 'X', gradient: true },
    stated: { gradientStyle: 'linear' },
  },
  { type: 'pv-enum-combobox', base: { pv: 'X' }, stated: { labelItem: 'DEMO' } },
  { type: 'pv-enum-combobox', base: { pv: 'X' }, stated: { labelItem: '' } },
  { type: 'pv-radio-group', base: { pv: 'X' }, stated: { itemsReversed: true } },
  {
    type: 'pv-slider',
    base: { pv: 'X', showValue: true },
    stated: {
      scalePosition: 'trailing',
      valueColor: '#000000',
      format: 'decimal',
      precision: 2,
      precisionFromPV: false,
    },
  },
  { type: 'pv-label', base: { pv: 'X' }, stated: { arrayText: 'first' } },
  { type: 'text-label', base: { text: 'Notes' }, stated: { padding: 4 } },
];

describe('caQtDM look props of the Screen IR', () => {
  for (const { type, base, stated } of CASES) {
    it(`${type} passes ${JSON.stringify(stated)} through on every source`, () => {
      for (const source of SOURCES) {
        const props = mapIRWidget(type, { ...base, ...stated }, source)?.props ?? {};
        for (const [key, value] of Object.entries(stated)) {
          expect(props[key], `${type} ${key} from ${String(source)}`).toEqual(value);
        }
      }
    });

    it(`${type} without ${Object.keys(stated).join(', ')} maps none of them`, () => {
      for (const source of SOURCES) {
        const props = mapIRWidget(type, base, source)?.props ?? {};
        for (const key of Object.keys(stated)) {
          if (key in base) continue;
          // A source default may fill format or precision; only the new keys must stay unset.
          if (['format', 'precision', 'precisionFromPV', 'valueColor'].includes(key)) continue;
          expect(props[key], `${type} ${key} from ${String(source)}`).toBeUndefined();
        }
      }
    });
  }

  it('tabs pass pageGrid.rowTitles through inside pageGrid', () => {
    const pageGrid = { columns: 2, rowBar: true, rowTitles: ['Row A', 'Row B'] };
    for (const source of SOURCES) {
      const props = mapIRWidget('tabs', { tabs: ['a', 'b', 'c', 'd'], pageGrid }, source)?.props;
      expect(props?.pageGrid).toEqual(pageGrid);
    }
  });
});
