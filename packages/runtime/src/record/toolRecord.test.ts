// The tool shape of screen-record.schema.json, and the rules only
// `toolRecordErrors` checks. The four example records in fixtures/ are valid;
// a record that breaks any one rule is not; a record without `kind` is still
// judged as a screen.

import { describe, expect, it } from 'vitest';
import correlation from './fixtures/correlation.json' with { type: 'json' };
import trace from './fixtures/trace.json' with { type: 'json' };
import waveformFromRecord from './fixtures/waveform-from-record.json' with { type: 'json' };
import waveform from './fixtures/waveform.json' with { type: 'json' };
import { toolRecordErrors } from './types.js';
import type { ScreenRecord, ToolRecord } from './types.js';
import { validateRecord } from '../../test/recordSchema.js';

const EXAMPLES = {
  waveform: waveform as unknown as ToolRecord,
  trace: trace as unknown as ToolRecord,
  correlation: correlation as unknown as ToolRecord,
  'waveform-from-record': waveformFromRecord as unknown as ToolRecord,
};
type Example = keyof typeof EXAMPLES;

const SCREEN: ScreenRecord = {
  format: 'canopy-screen-record',
  version: 1,
  origin: 'window',
  status: 'drawn',
  valueSource: 'live',
  target: null,
  screen: {
    category: 'library',
    id: 'sr/rf-overview',
    rev: null,
    title: null,
    macros: {},
    source: null,
  },
  openedAt: '2026-12-21T16:00:00.000Z',
  capturedAt: '2026-12-21T16:05:12.345Z',
  view: { tabs: {} },
  widgets: [],
  writes: [],
  truncated: null,
};

function errors(record: unknown): unknown[] {
  return validateRecord(record) ? [] : (validateRecord.errors ?? ['invalid']);
}

/** Marks a field the changed record leaves out. */
const DROP = Symbol('drop');

type Path = Array<string | number>;
type Container = Record<string | number, unknown>;

/** A deep copy of `record` with the field at `path` set to `value`, or dropped. */
function changed<T>(record: T, path: Path, value: unknown): T {
  const copy = structuredClone(record);
  let at = copy as unknown as Container;
  for (const step of path.slice(0, -1)) at = at[step] as Container;
  const last = path[path.length - 1];
  if (value === DROP) delete at[last];
  else at[last] = value;
  return copy;
}

/** Every field of the object at `path` of an example, each as a path of its own. */
function fields(example: Example, path: Path): Array<[string, Example, Path]> {
  let at = EXAMPLES[example] as unknown as Container;
  for (const step of path) at = at[step] as Container;
  return Object.keys(at).map((key) => [[...path, key].join('.'), example, [...path, key]]);
}

const EVERY = Object.keys(EXAMPLES) as Example[];
/** In `waveform`: a subtracted curve, its trail, its frozen shot, a curve without data. */
const CURVE: Path = ['curves', 0];
const TRAIL: Path = ['curves', 1];
const EMPTY: Path = ['curves', 3];
/** In `trace`. */
const FORMULA: Path = ['curves', 2];

describe('the tool shape of screen-record.schema.json', () => {
  it.each(EVERY)('accepts the example %s', (example) => {
    expect(errors(EXAMPLES[example])).toEqual([]);
  });

  it('accepts a view without a channel', () => {
    const empty: ToolRecord = {
      ...EXAMPLES.waveform,
      target: null,
      channels: [],
      curves: [],
      columns: {},
      statistics: [],
    };
    expect(errors(empty)).toEqual([]);
    expect(toolRecordErrors(empty)).toEqual([]);
  });

  it('accepts a reference of another length, which has no column', () => {
    const curve = EXAMPLES.waveform.curves[0];
    const record = changed(EXAMPLES.waveform, CURVE, {
      ...curve,
      subtracted: false,
      reference: { ...curve.reference, length: 7 },
      data: { i: 'i', y: 'x.y' },
    });
    expect(errors(record)).toEqual([]);
    expect(toolRecordErrors(record)).toEqual([]);
  });

  it('accepts a shot whose curve is no longer in the view', () => {
    const record = changed(EXAMPLES.waveform, ['curves', 2, 'parent'], null);
    expect(errors(record)).toEqual([]);
    expect(toolRecordErrors(record)).toEqual([]);
  });

  it('judges a record without kind as a screen', () => {
    expect(errors(SCREEN)).toEqual([]);
    expect(errors(changed(EXAMPLES.waveform, ['kind'], DROP))).not.toEqual([]);
  });

  it.each(['tool', 'mode', 'summary', 'channels', 'curves', 'columns', 'statistics', 'fits'])(
    'rejects a screen record with the tool field %s',
    (key) => {
      const value = (EXAMPLES.waveform as unknown as Container)[key];
      expect(errors({ ...SCREEN, [key]: value })).not.toEqual([]);
    }
  );

  it.each(['status', 'screen', 'openedAt', 'view', 'widgets', 'writes'])(
    'rejects a tool record with the screen field %s',
    (key) => {
      const value = (SCREEN as unknown as Container)[key];
      expect(errors({ ...EXAMPLES.waveform, [key]: value })).not.toEqual([]);
    }
  );

  // The data of a curve names only the columns it has.
  it.each([
    ...fields('waveform', []).filter(([name]) => name !== 'kind'),
    ...fields('waveform', ['tool']),
    ...fields('waveform', ['channels', 0]),
    ...fields('waveform', CURVE),
    ...fields('waveform', [...CURVE, 'counts']),
    ...fields('waveform', [...CURVE, 'reference']),
    ...fields('waveform', [...CURVE, 'reference', 'time']),
    ...fields('waveform', [...CURVE, 'time']),
    ...fields('waveform', ['statistics', 0]),
    ...fields('waveform-from-record', [...CURVE, 'recorded']),
    ...fields('correlation', [...CURVE, 'xChannel']),
    ...fields('correlation', ['fits', 0]),
    ...fields('correlation', ['truncated']),
  ])('rejects a record without %s', (_name, example, path) => {
    expect(errors(changed(EXAMPLES[example], path, DROP))).not.toEqual([]);
  });

  it.each<[string, Example, Path]>([
    ['the record', 'waveform', []],
    ['tool', 'waveform', ['tool']],
    ['a channel', 'waveform', ['channels', 0]],
    ['a curve', 'waveform', CURVE],
    ['a curve’s counts', 'waveform', [...CURVE, 'counts']],
    ['a curve’s time', 'waveform', [...CURVE, 'time']],
    ['a curve’s data', 'waveform', [...CURVE, 'data']],
    ['a reference', 'waveform', [...CURVE, 'reference']],
    ['a provenance', 'waveform-from-record', [...CURVE, 'recorded']],
    ['a statistic', 'waveform', ['statistics', 0]],
    ['a fit', 'correlation', ['fits', 0]],
    ['the truncation', 'correlation', ['truncated']],
  ])('rejects an unknown key in %s', (_name, example, path) => {
    // A string is what `data` holds; every other object is closed to any value.
    expect(errors(changed(EXAMPLES[example], [...path, 'extra'], 'y'))).not.toEqual([]);
  });

  it.each([
    ['settings', ['tool', 'settings', 'extra']],
    ['a curve’s look', [...CURVE, 'look', 'extra']],
  ] as Array<[string, Path]>)('leaves %s to the tool', (_name, path) => {
    expect(errors(changed(EXAMPLES.waveform, path, { any: [1, null] }))).toEqual([]);
  });

  const rejected: Array<[string, Example, Path, unknown]> = [
    ['another kind', 'waveform', ['kind'], 'screen'],
    ['another version', 'waveform', ['version'], 2],
    ['a headless origin', 'waveform', ['origin'], 'headless'],
    ['an unknown tool', 'waveform', ['tool', 'id'], 'spectrum'],
    ['an unknown mode', 'waveform', ['mode'], 'frozen'],
    ['an unknown channel role', 'waveform', ['channels', 0, 'role'], 'reader'],
    ['an unknown curve role', 'waveform', [...CURVE, 'role'], 'fit'],
    ['a curve with a parent', 'waveform', [...CURVE, 'parent'], 'y'],
    ['a trail without a parent', 'waveform', [...TRAIL, 'parent'], null],
    ['a negative plot', 'waveform', [...CURVE, 'plot'], -1],
    ['a curve with neither channel nor formula', 'waveform', [...CURVE, 'channel'], null],
    ['a channel curve with an expression', 'waveform', [...CURVE, 'expression'], '{a} * 2'],
    ['a curve of a channel without a name', 'waveform', [...EMPTY, 'channel'], ''],
    ['a channel curve with inputs', 'waveform', [...CURVE, 'inputs'], { a: 'A' }],
    ['a formula curve without its expression', 'trace', [...FORMULA, 'expression'], null],
    ['a formula curve with a channel', 'trace', [...FORMULA, 'channel'], 'SR01:DCCT:CURRENT'],
    ['a formula curve without its inputs', 'trace', [...FORMULA, 'inputs'], null],
    [
      'a time that is both instant and period',
      'trace',
      [...FORMULA, 'time', 'at'],
      '2026-12-21T15:00:00.000Z',
    ],
    [
      'a time that is not UTC',
      'waveform',
      [...CURVE, 'time'],
      { at: '2026-12-21T09:05:12.200-07:00' },
    ],
    ['a curve with data and no time', 'waveform', [...CURVE, 'time'], null],
    [
      'a curve with a time and no data',
      'waveform',
      [...EMPTY, 'time'],
      { at: '2026-12-21T16:05:12.200Z' },
    ],
    ['drawn points without data', 'waveform', [...EMPTY, 'counts', 'drawn'], 12],
    ['kept points without data', 'waveform', [...EMPTY, 'counts', 'kept'], 12],
    [
      'archive data without data',
      'waveform',
      [...EMPTY, 'archivedUntil'],
      '2026-12-21T16:05:12.200Z',
    ],
    ['a subtraction without data', 'waveform', [...EMPTY, 'subtracted'], true],
    ['data without y', 'waveform', [...CURVE, 'data', 'y'], DROP],
    ['data without a position', 'trace', [...FORMULA, 'data', 't'], DROP],
    ['a spread without its reference', 'trace', [...FORMULA, 'data', 'sigma'], 'p1.t'],
    ['a band without its upper edge', 'trace', [...CURVE, 'data', 'hi'], DROP],
    ['a band without its lower edge', 'trace', [...CURVE, 'data', 'lo'], DROP],
    [
      'a subtracted reference without its column',
      'waveform',
      [...CURVE, 'data'],
      { i: 'i', y: 'y' },
    ],
    ['a reference column without a reference', 'waveform', [...CURVE, 'reference'], null],
    ['an unknown reference kind', 'waveform', [...CURVE, 'reference', 'kind'], 'mean'],
    ['a rolling mean without its seconds', 'waveform', [...CURVE, 'reference', 'seconds'], null],
    ['a rolling mean with a channel', 'waveform', [...CURVE, 'reference', 'channel'], 'A'],
    [
      'a channel reference without its channel',
      'waveform',
      [...CURVE, 'reference'],
      { ...EXAMPLES.waveform.curves[0].reference, kind: 'channel', seconds: null },
    ],
    [
      'a channel reference with seconds',
      'waveform',
      [...CURVE, 'reference'],
      { ...EXAMPLES.waveform.curves[0].reference, kind: 'channel', channel: 'A' },
    ],
    [
      'an unknown value source',
      'waveform-from-record',
      [...CURVE, 'recorded', 'valueSource'],
      'old',
    ],
    ['a column with text', 'waveform', ['columns', 'i', 0], 'NaN'],
    ['an empty column', 'waveform', ['columns', 'i'], []],
    ['an unknown basis', 'waveform', ['statistics', 0, 'basis'], 'live'],
    ['a truncation of a screen', 'correlation', ['truncated', 'stages'], [1]],
  ];
  it.each(rejected)('rejects %s', (_name, example, path, value) => {
    expect(errors(changed(EXAMPLES[example], path, value))).not.toEqual([]);
  });
});

describe('toolRecordErrors', () => {
  it.each(EVERY)('finds nothing in the example %s', (example) => {
    expect(toolRecordErrors(EXAMPLES[example])).toEqual([]);
  });

  // Each of these records is valid to the schema.
  it.each<[string, Example, Path, unknown, string[]]>([
    [
      'a column that does not exist',
      'waveform',
      [...CURVE, 'data', 'sigma'],
      'spread',
      ["$.curves[0].data.sigma: there is no column 'spread'"],
    ],
    [
      'a column id every object has',
      'waveform',
      [...CURVE, 'data', 'sigma'],
      'constructor',
      ["$.curves[0].data.sigma: there is no column 'constructor'"],
    ],
    [
      'columns of unequal length',
      'waveform',
      ['columns', 'x.y'],
      [1, 2],
      ["$.curves[0].data.y: column 'x.y' has 2 numbers for 12 points"],
    ],
    [
      'more points kept than drawn',
      'waveform',
      [...CURVE, 'counts', 'drawn'],
      11,
      ['$.curves[0].counts: 12 points kept of 11 drawn'],
    ],
    [
      'two curves with one id',
      'waveform',
      [...EMPTY, 'id'],
      'x',
      [
        "$.curves[3].id: another curve has the id 'x'",
        "$.statistics[2].curve: 'y' is no curve of the record",
        "$.statistics[3].curve: 'y' is no curve of the record",
      ],
    ],
    [
      'a parent that is not in the record',
      'waveform',
      [...TRAIL, 'parent'],
      'z',
      ["$.curves[1].parent: 'z' is no curve of the record"],
    ],
    [
      'a parent that is itself a trail',
      'waveform',
      ['curves', 2, 'parent'],
      'x.trail1',
      ["$.curves[2].parent: 'x.trail1' is no curve of the record"],
    ],
    [
      'a curve of an unlisted channel',
      'waveform',
      [...EMPTY, 'channel'],
      'SR01:OTHER',
      ["$.curves[3].channel: 'SR01:OTHER' is not in channels"],
    ],
    [
      'an unlisted formula input',
      'trace',
      [...FORMULA, 'inputs', 'x2'],
      'SR01:OTHER',
      ["$.curves[2].inputs.x2: 'SR01:OTHER' is not in channels"],
    ],
    [
      'an unlisted X channel',
      'correlation',
      [...CURVE, 'xChannel', 'name'],
      'SR01:OTHER',
      ["$.curves[0].xChannel.name: 'SR01:OTHER' is not in channels"],
    ],
    [
      'an unlisted reference channel',
      'waveform',
      [...CURVE, 'reference'],
      {
        kind: 'channel',
        channel: 'SR01:OTHER',
        seconds: null,
        time: { at: '2026-12-21T16:05:12.200Z' },
        length: 12,
        recorded: null,
      },
      ["$.curves[0].reference.channel: 'SR01:OTHER' is not in channels"],
    ],
    [
      'a statistic of an unknown curve',
      'waveform',
      ['statistics', 0, 'curve'],
      'z',
      ["$.statistics[0].curve: 'z' is no curve of the record"],
    ],
    [
      'a fit of an unknown curve',
      'correlation',
      ['fits', 1, 'curve'],
      'z',
      ["$.fits[1].curve: 'z' is no curve of the record"],
    ],
  ])('names %s', (_name, example, path, value, expected) => {
    const record = changed(EXAMPLES[example], path, value);
    expect(errors(record)).toEqual([]);
    expect(toolRecordErrors(record)).toEqual(expected);
  });
});
