// pv-tank `showValue` (caThermo scaleValueEnabled) and `peakDecayTime`
// (caThermo decayOption/decayTime), and pv-meter `scalePlacement`
// (caCircularGauge externalScale), reach the PVTank and PVMeter widgets through
// mapIRWidget as stated, on every source; absent, they stay absent, so the
// widget draws as without them.

import { describe, expect, it } from 'vitest';
import { mapIRWidget } from './irMap.js';

const SOURCES = [undefined, 'caqtdm-converter', 'builder', 'bob-converter', 'ui-converter'];

describe('pv-tank showValue and peakDecayTime, pv-meter scalePlacement through mapIRWidget', () => {
  for (const source of SOURCES) {
    const on = `(source ${source ?? 'none'})`;

    it(`passes pv-tank's showValue to PVTank ${on}`, () => {
      for (const showValue of [true, false]) {
        const m = mapIRWidget('pv-tank', { pv: 'DEV:T', showValue }, source);
        expect(m?.type).toBe('PVTank');
        expect(m?.props).toMatchObject({ pvName: 'DEV:T', showValue });
      }
    });

    it(`passes pv-tank's peakDecayTime, a number or a macro string, to PVTank ${on}`, () => {
      for (const peakDecayTime of [1, 0.5, 2.25, '$(DECAY)', '${DECAY}']) {
        const m = mapIRWidget(
          'pv-tank',
          { pv: 'DEV:T', orientation: 'vertical', peakDecayTime },
          source
        );
        expect(m?.type).toBe('PVTank');
        expect(m?.props).toMatchObject({ pvName: 'DEV:T', peakDecayTime });
      }
    });

    it(`passes pv-meter's scalePlacement to PVMeter ${on}`, () => {
      for (const scalePlacement of ['inside', 'outside']) {
        const m = mapIRWidget('pv-meter', { pv: 'DEV:M', scalePlacement }, source);
        expect(m?.type).toBe('PVMeter');
        expect(m?.props).toMatchObject({ pvName: 'DEV:M', scalePlacement });
      }
    });

    it(`leaves all three absent when the node states none ${on}`, () => {
      const tank = mapIRWidget('pv-tank', { pv: 'DEV:T' }, source);
      expect(tank?.props).not.toHaveProperty('showValue');
      expect(tank?.props).not.toHaveProperty('peakDecayTime');
      const meter = mapIRWidget('pv-meter', { pv: 'DEV:M' }, source);
      expect(meter?.props).not.toHaveProperty('scalePlacement');
    });
  }
});
