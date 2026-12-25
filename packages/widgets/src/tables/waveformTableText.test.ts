// waveform-table text: caQtDM's caWaveTable (cawavetable.cpp setFormat/setValue,
// RedefineRowColumns, copyDataCSV).
import { describe, expect, it } from 'vitest';
import {
  elementText,
  headerText,
  initialGrid,
  nextGrid,
  redefineGrid,
  tableCsv,
  tableDataKind,
  tableFormat,
  tableView,
  type TableChannel,
} from './waveformTableText.js';
import { rowPrecision } from './PVTable.js';

function texts(
  channel: Partial<TableChannel>,
  props: Record<string, unknown>,
  rows = 0,
  columns = 0
) {
  const view = tableView(
    { connected: true, value: [], ...channel },
    props,
    initialGrid(rows, columns)
  );
  return view.texts;
}

describe('element type', () => {
  it('all integers on precision 0 or absent are longs; otherwise doubles', () => {
    expect(tableDataKind([1, 2, 3], 0, false)).toBe('longs');
    expect(tableDataKind([1, 2, 3], undefined, false)).toBe('longs');
    expect(tableDataKind([1, 2, 3], 2, false)).toBe('doubles');
    expect(tableDataKind([1, 2.5], 0, false)).toBe('doubles');
  });
  it('charArray: true is CHAR, string elements are STRING', () => {
    expect(tableDataKind([72, 105], 0, true)).toBe('characters');
    expect(tableDataKind(['a', 'b'], 0, false)).toBe('strings');
  });
});

describe('longs, as caQtDM writes SHORT/LONG elements', () => {
  const v = [1, -2, 300];
  it('decimal, compact and exponential are %d', () => {
    expect(texts({ value: v }, { format: 'decimal' })).toEqual(['1', '-2', '300']);
    expect(texts({ value: v }, { format: 'compact' })).toEqual(['1', '-2', '300']);
    expect(texts({ value: v }, { format: 'exponential' })).toEqual(['1', '-2', '300']);
  });
  it('hex is 0x%x and octal O%o of a C int', () => {
    expect(texts({ value: v }, { format: 'hex' })).toEqual(['0x1', '0xfffffffe', '0x12c']);
    expect(texts({ value: v }, { format: 'octal' })).toEqual(['O1', 'O37777777776', 'O454']);
  });
  it('string on an all-integer readback is %d', () => {
    expect(texts({ value: v }, { format: 'string' })).toEqual(['1', '-2', '300']);
  });
  it('an absent or unknown format is decimal', () => {
    expect(tableFormat(undefined)).toBe('decimal');
    expect(tableFormat('engineering')).toBe('decimal');
    expect(texts({ value: [7] }, {})).toEqual(['7']);
  });
});

describe('doubles, as caQtDM writes FLOAT/DOUBLE elements', () => {
  it('decimal is %.Nlf at the channel precision', () => {
    expect(texts({ value: [2.5, -1.25], precision: 3 }, { format: 'decimal' })).toEqual([
      '2.500',
      '-1.250',
    ]);
  });
  it('an integer array on a channel of precision 2 is written as doubles', () => {
    expect(texts({ value: [1, 2], precision: 2 }, { format: 'decimal' })).toEqual(['1.00', '2.00']);
  });
  it('a vector caCalc array (elementChannels) is doubles at the table precision', () => {
    // caQtDM stores a vector caCalc's array as caDOUBLE (UpdateSoftPV, mutexKnobData.cpp:323-332)
    // and caWaveTable writes doubles at its precision (cawavetable.cpp:717-741).
    const props = {
      format: 'decimal',
      precision: 3,
      precisionFromPV: false,
      elementChannels: ['a', 'b'],
    };
    expect(texts({ value: [1, 1], precision: 0 }, props)).toEqual(['1.000', '1.000']);
  });
  it('a negative precision writes %.Nle', () => {
    expect(texts({ value: [1234.5678], precision: -2 }, { format: 'decimal' })).toEqual([
      '1.23e+03',
    ]);
  });
  it('exponential is %.Nle', () => {
    expect(texts({ value: [1234.56, 0.5], precision: 3 }, { format: 'exponential' })).toEqual([
      '1.235e+03',
      '5.000e-01',
    ]);
  });
  it('compact is %.Nlf inside 1e-4..1e4 and for 0, else %.Nle', () => {
    expect(
      texts({ value: [12.5, 0, 0.00001, 20000, -3.5], precision: 3 }, { format: 'compact' })
    ).toEqual(['12.500', '0.000', '1.000e-05', '2.000e+04', '-3.500']);
  });
  it('hex and octal write the truncated value', () => {
    expect(texts({ value: [2.7, -1.5], precision: 1 }, { format: 'hex' })).toEqual([
      '0x2',
      '0xffffffff',
    ]);
    expect(texts({ value: [9.5], precision: 1 }, { format: 'octal' })).toEqual(['O11']);
  });
  it('string format on an array with a non-integer element shows %.Nlf', () => {
    expect(texts({ value: [1.5, 2], precision: 2 }, { format: 'string' })).toEqual([
      '1.50',
      '2.00',
    ]);
  });
  it('NaN, a served null and infinities are nan / inf', () => {
    expect(texts({ value: [Number.NaN, null, 1], precision: 2 }, {})).toEqual([
      'nan',
      'nan',
      '1.00',
    ]);
    expect(elementText(Number.POSITIVE_INFINITY, 'doubles', 'decimal', 2)).toBe('inf');
    expect(elementText(Number.NEGATIVE_INFINITY, 'doubles', 'decimal', 2)).toBe('-inf');
  });
});

describe('precision (setActualPrecision)', () => {
  it('channel precision by default; precision when precisionFromPV is false; capped at 17', () => {
    expect(rowPrecision({}, 3)).toBe(3);
    expect(rowPrecision({ precisionFromPV: true, precision: 1 }, 3)).toBe(3);
    expect(rowPrecision({ precisionFromPV: false, precision: 1 }, 3)).toBe(1);
    expect(rowPrecision({}, 20)).toBe(17);
    expect(texts({ value: [2.5], precision: 3 }, { precisionFromPV: false, precision: 1 })).toEqual(
      ['2.5']
    );
  });
});

describe('CHAR arrays', () => {
  it('string format on a readback with charArray: true shows characters; a NUL is empty', () => {
    expect(texts({ value: [72, 105, 0], charArray: true }, { format: 'string' })).toEqual([
      'H',
      'i',
      '',
    ]);
  });
  it('the same bytes without charArray are %d', () => {
    expect(texts({ value: [72, 105, 0] }, { format: 'string' })).toEqual(['72', '105', '0']);
  });
  it('a CHAR element 200 shows 200 (ND-19)', () => {
    expect(texts({ value: [200], charArray: true }, { format: 'decimal' })).toEqual(['200']);
    expect(texts({ value: [200], charArray: true }, { format: 'hex' })).toEqual(['0xc8']);
    expect(texts({ value: [200], charArray: true }, { format: 'octal' })).toEqual(['O310']);
  });
});

describe('string arrays', () => {
  it('show their texts', () => {
    expect(texts({ value: ['a', 'bc'] }, { format: 'hex' })).toEqual(['a', 'bc']);
  });
  it('a scalar readback is one element', () => {
    expect(texts({ value: 5 }, {})).toEqual(['5']);
    expect(texts({ value: 'text' }, {})).toEqual(['text']);
  });
});

describe('grid (RedefineRowColumns)', () => {
  it('both 0: one column of size rows', () => {
    expect(redefineGrid(0, 0, 5, { rows: 0, columns: 0 })).toEqual({ rows: 5, columns: 1 });
  });
  it('columns set: size / columns rows, rounded', () => {
    expect(redefineGrid(0, 3, 10, { rows: 0, columns: 3 })).toEqual({ rows: 3, columns: 3 });
    expect(redefineGrid(0, 4, 10, { rows: 0, columns: 4 })).toEqual({ rows: 3, columns: 4 });
  });
  it('rows set: size / rows columns, rounded', () => {
    expect(redefineGrid(2, 0, 7, { rows: 2, columns: 0 })).toEqual({ rows: 2, columns: 4 });
  });
  it('both set: the grid drawn now', () => {
    expect(redefineGrid(2, 2, 10, { rows: 2, columns: 2 })).toEqual({ rows: 2, columns: 2 });
  });
  it('the grid is redefined only when the element count changes', () => {
    const first = nextGrid(initialGrid(0, 0), 4);
    expect(nextGrid(first, 4)).toBe(first);
    expect(nextGrid(first, 6)).toMatchObject({ rows: 6, columns: 1, size: 6 });
  });
  it('elements past the grid are not drawn; cells past the array are empty', () => {
    const cut = tableView(
      { connected: true, value: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] },
      {},
      initialGrid(0, 3)
    );
    expect(cut.grid).toMatchObject({ rows: 3, columns: 3 });
    expect(cut.filled).toBe(9);
    const short = tableView({ connected: true, value: [1, 2, 3] }, {}, initialGrid(2, 2));
    expect(short.texts).toEqual(['1', '2', '3', '']);
  });
});

describe('disconnected and no data', () => {
  it('a channel that never connects draws NC in every cell of its grid', () => {
    const view = tableView({ connected: false, value: undefined }, {}, initialGrid(2, 3));
    expect(view.state).toBe('not-connected');
    expect(view.grid).toMatchObject({ rows: 2, columns: 3 });
    expect(view.texts).toEqual(Array(6).fill('NC'));
  });
  it('a connected channel with no data draws ????', () => {
    const view = tableView({ connected: true, value: [] }, {}, initialGrid(1, 2));
    expect(view.state).toBe('no-data');
    expect(view.texts).toEqual(['????', '????']);
  });
  it('a lost table keeps the grid its data adapted (max(1, rows) * columns)', () => {
    const live = tableView({ connected: true, value: [1, 2, 3, 4] }, {}, initialGrid(0, 2));
    expect(live.grid).toMatchObject({ rows: 2, columns: 2 });
    const lost = tableView({ connected: false, value: [1, 2, 3, 4] }, {}, live.grid);
    expect(lost.grid).toMatchObject({ rows: 2, columns: 2 });
    expect(lost.texts).toEqual(Array(4).fill('NC'));
  });
});

describe('headers (caWaveTableModel::headerData)', () => {
  it('a label, its number counted from 1 without one, %1 replaced by the number', () => {
    expect(headerText(['X', '', 'Ch %1'], 0)).toBe('X');
    expect(headerText(['X', '', 'Ch %1'], 1)).toBe('2');
    expect(headerText(['X', '', 'Ch %1'], 2)).toBe('Ch 3');
    expect(headerText(['X'], 4)).toBe('5');
    expect(headerText(undefined, 0)).toBe('1');
  });
});

describe('Copy Data as CSV (copyDataCSV)', () => {
  const grid = (
    value: unknown[],
    rows: number,
    columns: number,
    props: Record<string, unknown> = {}
  ) => tableView({ connected: true, value }, props, initialGrid(rows, columns));
  it('cells joined by commas, rows by newlines, as drawn', () => {
    expect(tableCsv(grid([1, 2, 3, 4], 2, 2), undefined)).toBe('1,2\n3,4');
    expect(tableCsv(grid([1, 2, 3, 4], 2, 2, { format: 'hex' }), undefined)).toBe(
      '0x1,0x2\n0x3,0x4'
    );
  });
  it('a partly filled grid stops at the last element; an empty row is an empty line', () => {
    expect(tableCsv(grid([1, 2, 3], 2, 2), undefined)).toBe('1,2\n3');
    expect(tableCsv(grid([1, 2, 3], 3, 2), undefined)).toBe('1,2\n3\n');
  });
  it('column labels add a quoted header, padded to the filled columns', () => {
    expect(tableCsv(grid([1, 2, 3, 4], 2, 2), ['a'])).toBe('"a",\n1,2\n3,4');
    expect(tableCsv(grid([1, 2, 3, 4], 2, 2), ['"a"', 'b'])).toBe('"a","b"\n1,2\n3,4');
  });
  it('nothing to copy without data', () => {
    const lost = tableView({ connected: false, value: undefined }, {}, initialGrid(2, 2));
    expect(tableCsv(lost, undefined)).toBe('');
  });
});
