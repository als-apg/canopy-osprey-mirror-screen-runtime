// The Phoebus look of a strip chart: the value axes start on their configured
// range until a trace has a value, and the legend sits bottom left.
import { describe, expect, it, vi } from 'vitest';
import { buildStripOption } from './StripChart.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: () => ({ connected: false, value: undefined }),
}));

type Obj = Record<string, unknown>;

const NOW = 1_700_000_000_000;

function strip(extra: Obj = {}): Obj {
  return {
    showLegend: true,
    timeRange: 60,
    traces: [{ pv: 'DEV:CUR', name: 'DEV:CUR', axis: 0 }],
    yAxes: [{ title: 'Y', autoscale: true, minimum: 0, maximum: 100, visible: true }],
    ...extra,
  };
}

describe('buildStripOption with the Phoebus look', () => {
  it('shows an autoscaled axis on its configured range while no trace has a value', () => {
    const o = buildStripOption(strip(), {}, NOW, undefined, true) as unknown as Obj;
    expect((o.yAxis as Obj[])[0]).toMatchObject({ min: 0, max: 100, nameLocation: 'middle' });
  });

  it('lets an autoscaled axis autoscale once a trace on it has a value', () => {
    const samples = { 0: [[NOW - 1000, 42] as [number, number]] };
    const o = buildStripOption(strip(), samples, NOW, undefined, true) as unknown as Obj;
    expect((o.yAxis as Obj[])[0]).not.toHaveProperty('min');
    expect((o.yAxis as Obj[])[0]).not.toHaveProperty('max');
  });

  it('puts the legend bottom left', () => {
    const o = buildStripOption(strip(), {}, NOW, undefined, true) as unknown as Obj;
    expect(o.legend).toMatchObject({ left: 0, bottom: 0 });
  });

  it('keeps the autoscaled axis empty and the legend centred without the Phoebus look', () => {
    const o = buildStripOption(strip(), {}, NOW) as unknown as Obj;
    expect((o.yAxis as Obj[])[0]).not.toHaveProperty('min');
    expect((o.yAxis as Obj[])[0]).not.toHaveProperty('nameLocation');
    expect((o.legend as Obj).left).toBeUndefined();
  });
});
