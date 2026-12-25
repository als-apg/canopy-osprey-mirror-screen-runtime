// The scan-mode model of `live-image`: caQtDM's caScan2D rules
// (`cascan2d.cpp:593-622, 790-808`).
import { describe, expect, it } from 'vitest';
import { ScanModel } from './scanModel.js';
import { colorMapTable, scanIndices, tableColor } from './core/index.js';

function model(width = 4, height = 3): ScanModel {
  const m = new ScanModel();
  m.setWidth(width);
  m.setHeight(height);
  return m;
}

const rowOf = (m: ScanModel, r: number) => [...m.data.subarray(r * m.width, (r + 1) * m.width)];

describe('rows placed at the row index (cascan2d.cpp:790-808)', () => {
  it('places an array at the row the row index names', () => {
    const m = model();
    m.setRow(1);
    expect(m.applyRow([1, 2, 3, 4])).toBe(true);
    expect(rowOf(m, 0)).toEqual([0, 0, 0, 0]);
    expect(rowOf(m, 1)).toEqual([1, 2, 3, 4]);
    expect(m.shown).toBe(true);
  });

  it('caps an array at the width and fills a short one from the left', () => {
    const m = model();
    m.setRow(0);
    m.applyRow([1, 2, 3, 4, 5, 6]);
    m.setRow(1);
    m.applyRow([7, 8]);
    expect(rowOf(m, 0)).toEqual([1, 2, 3, 4]);
    expect(rowOf(m, 1)).toEqual([7, 8, 0, 0]);
    expect(rowOf(m, 2)).toEqual([0, 0, 0, 0]);
  });

  it('keeps a filled row: a repeated index places nothing', () => {
    const m = model();
    m.setRow(2);
    m.applyRow([1, 1, 1, 1]);
    expect(m.applyRow([9, 9, 9, 9])).toBe(false);
    expect(rowOf(m, 2)).toEqual([1, 1, 1, 1]);
    expect(m.rowSeqs()).toBe('2:1');
  });

  it('places nothing out of range or before width, height and index are known', () => {
    const none = new ScanModel();
    none.setRow(0);
    expect(none.applyRow([1])).toBe(false);
    const noRow = model();
    expect(noRow.applyRow([1, 2, 3, 4])).toBe(false);
    const m = model();
    m.setRow(3);
    expect(m.applyRow([1, 2, 3, 4])).toBe(false);
    m.setRow(-1);
    expect(m.applyRow([1, 2, 3, 4])).toBe(false);
    expect(m.rowsFilled()).toBe(0);
    expect(m.shown).toBe(false);
  });

  it('cuts channel values to integers, as (int) rvalue', () => {
    const m = new ScanModel();
    m.setWidth(2.9);
    m.setHeight('3');
    m.setRow(1.7);
    m.applyRow([5, 6]);
    expect(m.width).toBe(2);
    expect(m.height).toBe(3);
    expect(rowOf(m, 1)).toEqual([5, 6]);
  });
});

describe('newScanChannel (cascan2d.cpp:607-625)', () => {
  function filled(): ScanModel {
    const m = model(2, 2);
    m.setNewScan(1);
    m.setRow(0);
    m.applyRow([1, 2]);
    m.setRow(1);
    m.applyRow([3, 4]);
    return m;
  }

  it('going to 0 clears the data and the filled rows', () => {
    const m = filled();
    expect(m.setNewScan(0)).toBe(true);
    expect([...m.data]).toEqual([0, 0, 0, 0]);
    expect(m.rowsFilled()).toBe(0);
    expect(m.rowSeqs()).toBe('');
    m.setRow(0);
    expect(m.applyRow([7, 8])).toBe(true);
    expect(rowOf(m, 0)).toEqual([7, 8]);
  });

  it('a repeated 0 is ignored', () => {
    const m = filled();
    m.setNewScan(0);
    m.setRow(0);
    m.applyRow([7, 8]);
    expect(m.setNewScan(0)).toBe(false);
    expect(rowOf(m, 0)).toEqual([7, 8]);
    expect(m.rowsFilled()).toBe(1);
  });

  it('a non-zero value does nothing', () => {
    const m = filled();
    expect(m.setNewScan(2)).toBe(false);
    expect([...m.data]).toEqual([1, 2, 3, 4]);
    expect(m.rowsFilled()).toBe(2);
  });
});

describe('the drawn-frame hooks', () => {
  it('count every array received and record its raw element 0, placed or not', () => {
    const m = model(2, 2);
    m.setRow(0);
    m.applyRow([10, 0]);
    m.applyRow([11, 0]);
    m.setRow(1);
    m.applyRow([12, 0]);
    expect(m.applied).toBe(3);
    expect(m.latestSeq).toBe(12);
    expect(m.rowsFilled()).toBe(2);
    expect(m.rowSeqs()).toBe('0:10,1:12');
  });

  it('row-seqs list index:seq pairs by index', () => {
    const m = model(1, 4);
    for (const [row, seq] of [
      [3, 30],
      [0, 31],
      [2, 32],
    ]) {
      m.setRow(row);
      m.applyRow([seq!]);
    }
    expect(m.rowSeqs()).toBe('0:31,2:32,3:30');
  });

  it('an empty array is not counted', () => {
    const m = model();
    m.setRow(0);
    expect(m.applyRow([])).toBe(false);
    expect(m.applyRow(null)).toBe(false);
    expect(m.applied).toBe(0);
  });
});

describe('the held image normalised to its min..max (cascan2d.cpp:814-845)', () => {
  it('a 0..65535-ranged fixed level does not draw a small-valued scan black', () => {
    const m = model(2, 1);
    m.setRow(0);
    m.applyRow([100, 200]);
    const idx = scanIndices(m.data, { mode: 'fixed', min: 0, max: 65535 });
    expect(idx[0]).toBe(0);
    expect(idx[1]).toBeGreaterThanOrEqual(254);
  });
});

describe('size changes', () => {
  it('keep the held samples in the flat buffer and drop rows that no longer fit', () => {
    const m = model(2, 2);
    m.setRow(1);
    m.applyRow([3, 4]);
    expect(m.setHeight(1)).toBe(true);
    expect(m.rowsFilled()).toBe(0);
    expect(m.data.length).toBe(2);
    expect(m.setWidth(2)).toBe(false);
  });
});

// Rows of a scan that have no data yet. caQtDM zeroes the held
// image (`cascan2d.cpp:623`) and maps it through the 256-entry table built from
// ColorMap_Wavelength (`colormaps.cpp:52`), whose entry 0 is olive (80, 80, 0)
// (`colormaps.h:106`).
describe('unfilled and below-minimum rows draw caQtDM colour (cascan2d.cpp:623, colormaps.h:106)', () => {
  const table = colorMapTable('wavelength');

  it('an unfilled row under the corpus levels (fixed 0..65535) is olive', () => {
    const m = model(2, 2);
    m.setRow(0);
    m.applyRow([10, 20]);
    const idx = scanIndices(m.data, { mode: 'fixed', min: 0, max: 65535 });
    expect(tableColor(table, idx[2]!)).toEqual([80, 80, 0]);
    expect(tableColor(table, idx[3]!)).toEqual([80, 80, 0]);
  });

  it('an unfilled row under auto levels is olive', () => {
    const m = model(2, 2);
    m.setRow(1);
    m.applyRow([10, 20]);
    const idx = scanIndices(m.data, { mode: 'auto' });
    expect(tableColor(table, idx[0]!)).toEqual([80, 80, 0]);
  });

  it('a row below a fixed minimum takes the top entry, as caQtDM wraps its uint index (cascan2d.cpp:813, 817, 856-857)', () => {
    const m = model(2, 2);
    m.setRow(0);
    m.applyRow([10, 20]);
    const idx = scanIndices(m.data, { mode: 'fixed', min: 100, max: 1000 });
    expect(idx[2]).toBe(255);
    expect(tableColor(table, idx[2]!)).toEqual(tableColor(table, 255));
  });
});
