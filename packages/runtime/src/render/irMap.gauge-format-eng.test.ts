// The gauges' `gaugeFormat` (caQtDM's `valueFormat`) reaches the PVTank and
// PVMeter widgets through mapIRWidget as stated, on every source, beside an
// unchanged `formatTemplate`; absent, it stays absent.

import { describe, expect, it } from 'vitest';
import { mapIRWidget } from './irMap.js';

const SOURCES = [undefined, 'caqtdm-converter', 'builder', 'bob-converter', 'ui-converter'];

describe('gaugeFormat through mapIRWidget', () => {
  for (const [type, widget] of [
    ['pv-tank', 'PVTank'],
    ['pv-meter', 'PVMeter'],
  ] as const) {
    for (const source of SOURCES) {
      it(`passes ${type}'s gaugeFormat to ${widget} (source ${source ?? 'none'})`, () => {
        for (const gaugeFormat of ['%.2eng', '%6.1eng', 'abc', '%.1f']) {
          const m = mapIRWidget(type, { pv: 'DEV:G', gaugeFormat, formatTemplate: '%.3f' }, source);
          expect(m?.type).toBe(widget);
          expect(m?.props).toMatchObject({ pvName: 'DEV:G', gaugeFormat, formatTemplate: '%.3f' });
        }
      });

      it(`leaves ${type}'s gaugeFormat absent when the node has none (source ${source ?? 'none'})`, () => {
        const m = mapIRWidget(type, { pv: 'DEV:G' }, source);
        expect(m?.props).not.toHaveProperty('gaugeFormat');
      });
    }
  }
});
