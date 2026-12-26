// screen-record.schema.json accepts a hand-written version 1 record and
// rejects a record that breaks any one rule of the format: unknown top-level
// keys, a missing format or version, widget keys, values on a channel that is
// not connected or holds a waveform or image, non-finite numbers that are not
// the strings NaN / Infinity / -Infinity, and the shapes of writes, view and
// the truncation marker.

import { describe, expect, it } from 'vitest';
import type { ScreenRecord } from './types.js';
import { validateRecord } from '../../test/recordSchema.js';

const VALID: ScreenRecord = {
  format: 'canopy-screen-record',
  version: 1,
  origin: 'window',
  status: 'drawn',
  valueSource: 'live',
  target: { label: 'Production', binding: 'prod' },
  screen: {
    category: 'library',
    id: 'sr/rf-overview',
    rev: '3f2a9c1',
    title: 'RF overview',
    macros: { SECTOR: '01' },
    source: { type: 'bob-converter', sourceFile: 'sr/rf_overview.bob' },
  },
  openedAt: '2026-12-21T16:00:00.000Z',
  capturedAt: '2026-12-21T16:05:12.345Z',
  view: { tabs: { '#tabs': 1 } },
  widgets: [
    { key: '#tabs', nodeId: 'tabs', type: 'pv-tabs', parent: null, channels: [] },
    {
      key: '#freq',
      nodeId: 'freq',
      type: 'pv-text-input',
      parent: '#tabs',
      rules: [{ prop: 'visible', arm: null }],
      channels: [
        {
          prop: 'pv',
          name: 'SR01:RF:FREQ:SP',
          local: false,
          write: 'setpoint',
          connected: true,
          kind: 'scalar',
          raw: 499.642,
          display: '499.642 MHz',
          opened: 499.64,
          units: 'MHz',
          severity: 'NO_ALARM',
          limits: { low: 499, high: 500 },
        },
      ],
    },
    {
      key: '#mode',
      nodeId: 'mode',
      type: 'pv-enum-combobox',
      parent: '#tabs',
      channels: [
        {
          prop: 'pv',
          name: 'SR01:RF:MODE',
          local: false,
          write: 'setpoint',
          connected: true,
          kind: 'enum',
          raw: 2,
          display: 'Tracking',
          opened: 1,
        },
      ],
    },
    {
      key: '#trip',
      nodeId: 'trip',
      type: 'pv-button',
      parent: null,
      channels: [
        {
          prop: 'pv',
          name: 'SR01:RF:STAT',
          local: false,
          write: 'command',
          bit: 3,
          connected: true,
          kind: 'scalar',
          raw: 'NaN',
          display: 'NaN',
          opened: 'Infinity',
        },
      ],
    },
    {
      key: '#note',
      nodeId: 'note',
      type: 'pv-label',
      parent: null,
      channels: [
        {
          prop: 'pv',
          name: 'loc://note',
          local: true,
          write: null,
          connected: true,
          kind: 'string',
          raw: 'conditioning',
          display: 'conditioning',
          opened: '',
        },
      ],
    },
    {
      key: '#cav',
      nodeId: 'cav',
      type: 'embedded-screen',
      parent: null,
      screenRef: 'sr/rf-cavity',
      channels: [],
    },
    {
      key: '/5:cav#volts',
      nodeId: 'volts',
      type: 'pv-waveform-plot',
      parent: '#cav',
      channels: [
        {
          prop: 'pv',
          name: 'SR01:RF:CAV1:WF',
          local: false,
          write: null,
          connected: true,
          kind: 'waveform',
          shape: [1024],
        },
        {
          prop: 'xPv',
          name: 'SR01:RF:CAV1:IMG',
          local: false,
          write: null,
          connected: true,
          kind: 'image',
          shape: [480, 640],
        },
        {
          prop: 'statusPv',
          name: 'SR01:RF:CAV1:OFF',
          local: false,
          write: null,
          connected: false,
          kind: 'scalar',
        },
        {
          prop: 'labelPv',
          name: 'SR01:RF:CAV1:NEW',
          local: false,
          write: null,
          connected: null,
          kind: null,
        },
      ],
    },
  ],
  writes: [
    {
      at: '2026-12-21T16:02:00.000Z',
      channel: 'SR01:RF:FREQ:SP',
      old: 499.64,
      new: 499.642,
      outcome: 'confirmed',
    },
    {
      at: '2026-12-21T16:03:00Z',
      channel: 'SR01:RF:STAT',
      old: null,
      new: 8,
      outcome: 'unconfirmed',
      via: 'restore:entry-42',
    },
    {
      at: '2026-12-21T16:04:00Z',
      channel: 'SR01:RF:TABLE',
      array: {
        length: 500,
        changed: [
          { index: 3, old: 1.5, new: 2.5 },
          { index: 4, old: 'NaN', new: 0 },
          { index: 5, old: null, new: 7 },
        ],
        more: 12,
      },
      outcome: 'confirmed',
    },
  ],
  truncated: null,
};

function errors(record: unknown): unknown[] {
  return validateRecord(record) ? [] : (validateRecord.errors ?? ['invalid']);
}

/** Marks a field the broken record leaves out. */
const DROP = Symbol('drop');

type Path = Array<string | number>;
type Container = Record<string | number, unknown>;

/** A deep copy of the valid record with the field at `path` set to `value`, or dropped. */
function broken(path: Path, value: unknown): unknown {
  const copy = structuredClone(VALID) as unknown as Container;
  let at = copy;
  for (const step of path.slice(0, -1)) at = at[step] as Container;
  const last = path[path.length - 1];
  if (value === DROP) delete at[last];
  else at[last] = value;
  return copy;
}

const FREQ: Path = ['widgets', 1, 'channels', 0];
const MODE: Path = ['widgets', 2, 'channels', 0];
const NOTE: Path = ['widgets', 4, 'channels', 0];
const WAVE: Path = ['widgets', 6, 'channels', 0];
const IMAGE: Path = ['widgets', 6, 'channels', 1];
const OFFLINE: Path = ['widgets', 6, 'channels', 2];
const SILENT: Path = ['widgets', 6, 'channels', 3];
const CELLS: Path = ['writes', 2, 'array'];
const CELL = { index: 0, old: 1, new: 2 };

describe('screen-record.schema.json', () => {
  it('accepts the hand-written version 1 record', () => {
    expect(errors(VALID)).toEqual([]);
  });

  it('accepts a cut record with an emptied view, macros and source', () => {
    const cut: ScreenRecord = {
      ...VALID,
      screen: { ...VALID.screen, macros: {}, source: null },
      view: { tabs: {} },
      widgets: [],
      writes: [],
      truncated: {
        maxBytes: 16384,
        stages: [1, 2, 3, 4, 5, 6, 7],
        droppedWidgets: 7,
        droppedWrites: 2,
      },
    };
    expect(errors(cut)).toEqual([]);
  });

  it('accepts a headless record without a target', () => {
    const headless: ScreenRecord = {
      ...VALID,
      origin: 'headless',
      valueSource: 'fixture',
      target: null,
      writes: [],
    };
    expect(errors(headless)).toEqual([]);
  });

  it.each([
    '/hover:cav#volts',
    '/-:cav#volts',
    '/0:row/hover:cav#volts',
    '/hover:cav/-:row#volts',
    // A node id may hold a slash.
    '/0:rack/left#volts',
  ])('accepts the widget key %s', (key) => {
    expect(errors(broken(['widgets', 6, 'key'], key))).toEqual([]);
  });

  const marker = (stages: number[]) => ({
    maxBytes: 1,
    stages,
    droppedWidgets: 0,
    droppedWrites: 0,
  });

  const rejected: Array<[string, Path, unknown]> = [
    ['an unknown top-level key', ['extra'], true],
    ['a missing format', ['format'], DROP],
    ['a missing version', ['version'], DROP],
    ['another format', ['format'], 'canopy-screen'],
    ['another version', ['version'], 2],
    ['an unknown origin', ['origin'], 'agent'],
    ['an unknown status', ['status'], 'loading'],
    ['an unknown value source', ['valueSource'], 'archive'],
    ['a target without a binding', ['target', 'binding'], DROP],
    ['an empty category', ['screen', 'category'], ''],
    ['a non-string macro value', ['screen', 'macros', 'SECTOR'], 1],
    ['a capture time that is not UTC', ['capturedAt'], '2026-12-21T09:05:12-07:00'],
    ['a widget key without #', ['widgets', 1, 'key'], 'freq'],
    ['a widget key with a malformed instance', ['widgets', 6, 'key'], '5:cav#volts'],
    ['a widget key with an unknown slot word', ['widgets', 6, 'key'], '/popup:cav#volts'],
    ['an unknown slot word in a later level', ['widgets', 6, 'key'], '/0:row/popup:cav#volts'],
    ['a widget key with an empty slot', ['widgets', 6, 'key'], '/:cav#volts'],
    [
      'a widget key whose slot only starts with a known one',
      ['widgets', 6, 'key'],
      '/-1:cav#volts',
    ],
    ['a parent that is not a widget key', ['widgets', 1, 'parent'], 'tabs'],
    ['a view keyed by something else than a widget key', ['view', 'tabs'], { tabs: 0 }],
    ['a negative tab page', ['view', 'tabs', '#tabs'], -1],
    ['an unknown widget field', ['widgets', 0, 'value'], 1],
    ['a rule without an arm', ['widgets', 1, 'rules'], [{ prop: 'visible' }]],
    ['an unknown write kind', [...FREQ, 'write'], 'set'],
    ['a bit outside 0..31', [...FREQ, 'bit'], 32],
    ['an unknown value kind', [...FREQ, 'kind'], 'table'],
    ['a disconnected channel with a raw value', [...OFFLINE, 'raw'], 0],
    ['a disconnected channel with a display', [...OFFLINE, 'display'], '0'],
    ['a disconnected channel with an opened value', [...OFFLINE, 'opened'], 0],
    ['a channel that has not answered with a raw value', [...SILENT, 'raw'], 0],
    ['a waveform with a raw value', [...WAVE, 'raw'], 1],
    ['a waveform with a display', [...WAVE, 'display'], '[1, 2]'],
    ['a waveform with an opened value', [...WAVE, 'opened'], 1],
    ['an image with a raw value', [...IMAGE, 'raw'], 1],
    ['a connected waveform without a shape', [...WAVE, 'shape'], DROP],
    ['a scalar with a shape', [...FREQ, 'shape'], [1]],
    ['a connected scalar without an opened value', [...FREQ, 'opened'], DROP],
    ['a connected scalar without a display', [...FREQ, 'display'], DROP],
    ['a non-finite number not written as NaN', [...FREQ, 'raw'], 'nan'],
    ['a non-finite number written as null', [...FREQ, 'raw'], null],
    ['a scalar opened as free text', [...FREQ, 'opened'], 'high'],
    ['a non-finite limit not written as Infinity', [...FREQ, 'limits', 'high'], 'inf'],
    ['an enum value that is not an index', [...MODE, 'raw'], 'Tracking'],
    ['a string channel with a number', [...NOTE, 'raw'], 1],
    ['an unknown severity', [...FREQ, 'severity'], 'DISCONNECTED'],
    ['a write without an outcome', ['writes', 0, 'outcome'], DROP],
    ['a write with an unknown outcome', ['writes', 0, 'outcome'], 'declined'],
    ['a write without the value sent', ['writes', 0, 'new'], DROP],
    ['a write with an empty via', ['writes', 1, 'via'], ''],
    ['a write with an array sent', ['writes', 0, 'new'], [1, 2]],
    ['a write with an array replaced', ['writes', 0, 'old'], [1, 2]],
    ['a write without the value replaced', ['writes', 0, 'old'], DROP],
    ['a scalar write with cells', ['writes', 0, 'array'], { length: 1, changed: [CELL], more: 0 }],
    ['an array write with a value sent', ['writes', 2, 'new'], 1],
    ['an array write with a value replaced', ['writes', 2, 'old'], null],
    ['a write without a value or cells', ['writes', 2, 'array'], DROP],
    ['an array write without its length', [...CELLS, 'length'], DROP],
    ['an array write without its cells', [...CELLS, 'changed'], DROP],
    ['an array write without the count of the rest', [...CELLS, 'more'], DROP],
    ['an array write listing 17 cells', [...CELLS, 'changed'], new Array(17).fill(CELL)],
    ['a cell without an index', [...CELLS, 'changed', 0, 'index'], DROP],
    ['a cell without the value replaced', [...CELLS, 'changed', 0, 'old'], DROP],
    ['a cell with an array', [...CELLS, 'changed', 0, 'new'], [1]],
    ['a cell with another field', [...CELLS, 'changed', 0, 'name'], 'A'],
    ['a truncation without stages', ['truncated'], marker([])],
    ['a truncation naming stage 8', ['truncated'], marker([8])],
    ['a truncation without dropped counts', ['truncated'], { maxBytes: 1, stages: [1] }],
  ];

  it.each(rejected)('rejects %s', (_name, path, value) => {
    expect(errors(broken(path, value))).not.toEqual([]);
  });
});
