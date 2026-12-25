// waterfall-plot model: caQtDM's caWaterfallPlot (cawaterfallplot.cpp/.h,
// caqtdm_lib.cpp:6419-6475).
import { describe, expect, it } from 'vitest';
import {
  WaterfallModel,
  WaterfallRows,
  averagingRatio,
  channelIntensity,
  colorIndex,
  colorRange,
  columnsFor,
  reduceRow,
  valueArray,
  waterfallSettings,
  type WaterfallSettings,
} from './waterfallModel.js';
import { colorMapTable, tableColor } from './core/index.js';

function settings(props: Record<string, unknown> = {}): WaterfallSettings {
  return waterfallSettings({ pv: 'ca://W', ...props });
}

function wave(value: unknown, limits: { lower?: number; upper?: number } = {}) {
  return { connected: true, value, lowerLimit: limits.lower ?? 0, upperLimit: limits.upper ?? 0 };
}

const LOST = { connected: false, value: undefined, lowerLimit: 0, upperLimit: 0 };

function seqs(model: WaterfallModel): number[] {
  return model.rows.rows.map((r) => r.seq);
}

describe('waterfall-plot absent props (IR contracts)', () => {
  it("take caQtDM's constructor defaults (cawaterfallplot.cpp:44-112, .h:339)", () => {
    expect(waterfallSettings({})).toEqual({
      pv: '',
      countChannel: '',
      count: 0,
      rows: 200,
      updateMode: 'period',
      periodMs: 200,
      colorMap: 'wavelength',
      custom: { colors: [], discrete: false },
      intensityMin: 0,
      intensityMax: 1000,
      intensityFromPV: 'both',
      title: '',
      xTitle: '',
      yTitle: '',
      showGrid: true,
      showXAxis: true,
      showYAxis: true,
    });
  });

  it('reads stated props, and raises a period under 100 ms to 100 (defineTimerUpdate)', () => {
    const s = waterfallSettings({
      updateMode: 'monitor',
      periodMs: 20,
      rows: 5,
      count: 7,
      colorMap: 'jet',
      customColors: ['7', 8],
      discreteCustomColors: true,
      intensityFromPV: 'none',
      showGrid: false,
    });
    expect(s.updateMode).toBe('monitor');
    expect(s.periodMs).toBe(100);
    expect(s.rows).toBe(5);
    expect(s.count).toBe(7);
    expect(s.colorMap).toBe('jet');
    expect(s.custom).toEqual({ colors: ['7'], discrete: true });
    expect(s.intensityFromPV).toBe('none');
    expect(s.showGrid).toBe(false);
  });
});

describe('column averaging (SpectrogramData::getRatio, AverageArray)', () => {
  it('keeps up to 500 columns and averages by floor(N / 500) above', () => {
    expect(averagingRatio(500)).toBe(1);
    expect(averagingRatio(501)).toBe(1);
    expect(averagingRatio(999)).toBe(1);
    expect(averagingRatio(1000)).toBe(2);
    expect(averagingRatio(1499)).toBe(2);
    expect(averagingRatio(1500)).toBe(3);
    expect(columnsFor(256)).toBe(256);
    expect(columnsFor(999)).toBe(999); // 500-999 columns may remain
    expect(columnsFor(1001)).toBe(500);
    expect(columnsFor(1499)).toBe(749);
  });

  it('averages ratio consecutive elements per column', () => {
    const values = Array.from({ length: 1000 }, (_, i) => i);
    const row = reduceRow(values, 1000);
    expect(row.length).toBe(500);
    expect(row[0]).toBe(0.5);
    expect(row[499]).toBe(998.5);
  });

  it('fills elements past the array end with 0, dividing by the ratio still', () => {
    expect([...reduceRow([1, 2], 4)]).toEqual([1, 2, 0, 0]);
    const short = Array.from({ length: 1001 }, () => 4);
    const row = reduceRow(short, 1200); // ratio 2, 600 columns
    expect(row.length).toBe(600);
    expect(row[499]).toBe(4);
    expect(row[500]).toBe(2); // element 1000 only, / 2
    expect(row[501]).toBe(0);
  });

  it('cuts an array longer than the count to the count', () => {
    expect([...reduceRow([1, 2, 3, 4], 2)]).toEqual([1, 2]);
  });
});

describe('intensity range (caqtdm_lib.cpp:6437-6458, setLimits)', () => {
  const current = { min: 0, max: 1000 };

  it('both: takes the display limits when lower < upper, else 0..10', () => {
    expect(channelIntensity('both', current, { lower: -5, upper: 5 })).toEqual({ min: -5, max: 5 });
    expect(channelIntensity('both', current, { lower: 0, upper: 0 })).toEqual({ min: 0, max: 10 });
    expect(channelIntensity('both', current, { lower: 9, upper: 3 })).toEqual({ min: 0, max: 10 });
  });

  it('min or max: takes one end when it stays inside the other', () => {
    expect(channelIntensity('min', current, { lower: 10, upper: 0 })).toEqual({
      min: 10,
      max: 1000,
    });
    expect(channelIntensity('min', current, { lower: 2000, upper: 0 })).toEqual(current);
    expect(channelIntensity('max', current, { lower: 0, upper: 50 })).toEqual({ min: 0, max: 50 });
    expect(channelIntensity('max', current, { lower: 0, upper: -1 })).toEqual(current);
  });

  it('none: keeps the props', () => {
    expect(channelIntensity('none', current, { lower: 1, upper: 2 })).toBe(current);
  });

  it('colours over the range with 0.5 % padding on top', () => {
    expect(colorRange({ min: 0, max: 1000 })).toEqual({ min: 0, max: 1005 });
    expect(colorRange({ min: -10, max: 10 })).toEqual({ min: -10, max: 10.1 });
  });

  it('maps values to colour-map indices, clamped, and empty ranges to transparent', () => {
    const range = { min: 0, max: 255 };
    expect(colorIndex(-3, range)).toBe(0);
    expect(colorIndex(0, range)).toBe(0);
    expect(colorIndex(100, range)).toBe(100);
    expect(colorIndex(300, range)).toBe(255);
    expect(colorIndex(1, { min: 5, max: 5 })).toBe(-1);
    expect(colorIndex(1, { min: 5, max: 1 })).toBe(-1);
    expect(colorIndex(Number.NaN, range)).toBe(-1);
  });
});

describe('rows (SpectrogramData::setData)', () => {
  it('fills from the top and keeps the last rows in order', () => {
    const rows = new WaterfallRows(3);
    for (let s = 1; s <= 5; s++) rows.push({ cells: new Float64Array([s]), seq: s });
    expect(rows.rows.map((r) => r.seq)).toEqual([3, 4, 5]);
    expect(rows.columns).toBe(1);
  });

  it('starts afresh when the row width changes', () => {
    const rows = new WaterfallRows(3);
    rows.push({ cells: new Float64Array(2), seq: 1 });
    rows.push({ cells: new Float64Array(3), seq: 2 });
    expect(rows.rows.map((r) => r.seq)).toEqual([2]);
    expect(rows.columns).toBe(3);
  });
});

describe('waterfall model updates', () => {
  it('monitor: adds a row per update, keeping the last rows (element-0 seqs oldest first)', () => {
    const m = new WaterfallModel(settings({ updateMode: 'monitor', rows: 300 }));
    for (let s = 1; s <= 250; s++) m.applyWave(wave([s, 0, 0]));
    expect(m.rows.rows.length).toBe(250);
    expect(seqs(m)[0]).toBe(1);
    for (let s = 251; s <= 400; s++) m.applyWave(wave([s, 0, 0]));
    expect(seqs(m)).toEqual(Array.from({ length: 300 }, (_, i) => 101 + i));
    expect(m.applied).toBe(400);
  });

  it('a scalar channel adds a one-element row per update (lib:6464-6469)', () => {
    const m = new WaterfallModel(settings({ updateMode: 'monitor' }));
    m.applyWave(wave(3.5));
    m.applyWave(wave(4.5));
    expect(m.rows.columns).toBe(1);
    expect(m.rows.rows.map((r) => [...r.cells])).toEqual([[3.5], [4.5]]);
  });

  it('period: keeps the latest array and adds it once per tick, repeating when nothing new came', () => {
    const m = new WaterfallModel(settings({ updateMode: 'period', rows: 10 }));
    expect(m.tick()).toBe(false); // nothing before the first array
    m.applyWave(wave([1, 1]));
    m.applyWave(wave([2, 2]));
    expect(m.rows.rows.length).toBe(0);
    m.tick();
    m.tick();
    m.applyWave(wave([3, 3]));
    m.tick();
    expect(seqs(m)).toEqual([2, 2, 3]);
  });

  it('draws nothing before a count channel has sent its count', () => {
    const m = new WaterfallModel(settings({ updateMode: 'monitor', countChannel: 'ca://N' }));
    expect(m.applyWave(wave([1, 2, 3, 4]))).toBe(false);
    expect(m.rows.rows.length).toBe(0);
    m.applyCount(true, 2.4);
    expect(m.applyWave(wave([1, 2, 3, 4]))).toBe(true);
    expect(m.rows.columns).toBe(2);
  });

  it('a count channel under 0.5 leaves the count to the array length', () => {
    const m = new WaterfallModel(settings({ updateMode: 'monitor', countChannel: 'ca://N' }));
    m.applyCount(true, 0.2);
    m.applyWave(wave([1, 2, 3]));
    expect(m.rows.columns).toBe(3);
  });

  it('a fixed count is used for every array; count 0 takes the first array length and keeps it', () => {
    const fixed = new WaterfallModel(settings({ updateMode: 'monitor', count: 4 }));
    fixed.applyWave(wave([1, 2]));
    expect([...fixed.rows.rows[0]!.cells]).toEqual([1, 2, 0, 0]);
    const first = new WaterfallModel(settings({ updateMode: 'monitor' }));
    first.applyWave(wave([1, 2, 3]));
    first.applyWave(wave([4, 5, 6, 7, 8]));
    expect(first.rows.rows.map((r) => [...r.cells])).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ]);
  });

  it('sets the intensity from the channel and clears the rows on each (re)connect', () => {
    const m = new WaterfallModel(settings({ updateMode: 'monitor' }));
    m.applyWave(wave([1], { lower: -1, upper: 1 }));
    expect(m.intensity).toEqual({ min: -1, max: 1 });
    m.applyWave(wave([2], { lower: -7, upper: 7 }));
    expect(m.intensity).toEqual({ min: -1, max: 1 }); // only on (re)connect
    m.applyWave(LOST);
    expect(seqs(m)).toEqual([1, 2]); // a disconnect keeps the plot
    m.applyWave(wave([3], { lower: 0, upper: 0 }));
    expect(m.intensity).toEqual({ min: 0, max: 10 });
    expect(seqs(m)).toEqual([3]);
  });

  it('ignores values that are not numbers', () => {
    const m = new WaterfallModel(settings({ updateMode: 'monitor' }));
    expect(m.applyWave(wave('text'))).toBe(false);
    expect(m.applyWave(wave(['a', 'b']))).toBe(false);
    expect(valueArray(new Float32Array([1, 2]))).toEqual(new Float32Array([1, 2]));
  });
});

// A row with no data yet. caQtDM zero-fills the matrix
// (`cawaterfallplot.h:131`, `values.resize`) and colours it through Qwt's
// linear map, which below or at the range's minimum returns the map's first
// stop: ColorMap_Wavelength's constructor colour, olive (80, 80, 0)
// (`colormaps.h:106`). The bar, sampled above the minimum, starts violet.
describe('unfilled and below-minimum rows draw caQtDM colour (cawaterfallplot.h:131, colormaps.h:106)', () => {
  const table = colorMapTable('wavelength');
  const colourOf = (value: number, min: number, max: number) =>
    tableColor(table, colorIndex(value, colorRange({ min, max })));

  it('a zero-filled row over 0..1000 is olive', () => {
    expect(colourOf(0, 0, 1000)).toEqual([80, 80, 0]);
  });

  it('a row below the minimum is olive', () => {
    expect(colourOf(0, 5, 1000)).toEqual([80, 80, 0]);
    expect(colourOf(-3, 0, 1.05)).toEqual([80, 80, 0]);
  });

  it('the first entry above the minimum is violet, not olive', () => {
    const [r, g, b] = tableColor(table, 1);
    expect(r).toBeGreaterThan(g);
    expect(b).toBeGreaterThan(g);
    expect([r, g, b]).not.toEqual([80, 80, 0]);
  });
});
