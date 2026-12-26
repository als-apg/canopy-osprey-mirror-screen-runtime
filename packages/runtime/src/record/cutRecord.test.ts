// cutRecord fits a screen record under a byte limit by the cut order of
// docs/screen-record.md: a record that fits is left alone, each stage is
// reached by a record sized for it, setpoints outlive readbacks, and every
// cut record still validates against screen-record.schema.json.

import { describe, expect, it } from 'vitest';
import { arrayWrite } from './arrayWrite.js';
import { cutRecord, recordBytes } from './cutRecord.js';
import type {
  ScreenRecord,
  ScreenRecordChannel,
  ScreenRecordWidget,
  ScreenRecordWrite,
} from './types.js';
import { validateRecord } from '../../test/recordSchema.js';

function expectValid(record: ScreenRecord): void {
  const ok = validateRecord(record);
  expect(validateRecord.errors ?? []).toEqual([]);
  expect(ok).toBe(true);
}

function channel(name: string, write: ScreenRecordChannel['write']): ScreenRecordChannel {
  return {
    prop: 'pv',
    name,
    local: false,
    write,
    connected: true,
    kind: 'scalar',
    raw: 1.5,
    display: '1.5 A',
    opened: 1.25,
    units: 'A',
    severity: 'NO_ALARM',
    limits: { low: 0, high: 10 },
  };
}

function setpoint(i: number): ScreenRecordWidget {
  return {
    key: `#sp${i}`,
    nodeId: `sp${i}`,
    type: 'pv-text-input',
    parent: '#tabs',
    channels: [channel(`SR:SP${i}`, 'setpoint')],
  };
}

function readback(i: number): ScreenRecordWidget {
  return {
    key: `#rb${i}`,
    nodeId: `rb${i}`,
    type: 'pv-text',
    parent: '#tabs',
    channels: [channel(`SR:RB${i}`, null)],
  };
}

function label(i: number): ScreenRecordWidget {
  return { key: `#lbl${i}`, nodeId: `lbl${i}`, type: 'label', parent: '#tabs', channels: [] };
}

function write(i: number): ScreenRecordWrite {
  const s = String(i % 60).padStart(2, '0');
  return {
    at: `2026-12-21T16:00:${s}.000Z`,
    channel: `SR:SP${i % 10}`,
    old: i,
    new: i + 1,
    outcome: 'confirmed',
  };
}

function record(parts: {
  widgets?: ScreenRecordWidget[];
  writes?: ScreenRecordWrite[];
  macros?: Record<string, string>;
  source?: Record<string, unknown> | null;
  tabs?: Record<string, number>;
}): ScreenRecord {
  return {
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
      macros: parts.macros ?? { SECTOR: '01' },
      source: parts.source === undefined ? { type: 'bob-converter' } : parts.source,
    },
    openedAt: '2026-12-21T16:00:00.000Z',
    capturedAt: '2026-12-21T16:05:12.345Z',
    view: { tabs: parts.tabs ?? { '#tabs': 0 } },
    widgets: parts.widgets ?? [
      { key: '#tabs', nodeId: 'tabs', type: 'pv-tabs', parent: null, channels: [] },
      setpoint(0),
      readback(0),
    ],
    writes: parts.writes ?? [write(0)],
    truncated: null,
  };
}

function range<T>(n: number, f: (i: number) => T): T[] {
  return Array.from({ length: n }, (_, i) => f(i));
}

/** The size the record would have after `apply`, with a marker of the final shape. */
function sizeAfter(r: ScreenRecord, apply: (copy: ScreenRecord) => void): number {
  const copy = structuredClone(r);
  apply(copy);
  copy.truncated = {
    maxBytes: 99999999,
    stages: [1, 2, 3, 4, 5, 6, 7],
    droppedWidgets: 99999,
    droppedWrites: 99999,
  };
  return recordBytes(copy);
}

function dropUnitsEtc(r: ScreenRecord): void {
  for (const w of r.widgets) {
    for (const c of w.channels) {
      delete c.units;
      delete c.severity;
      delete c.limits;
    }
  }
}

describe('recordBytes', () => {
  it('is the UTF-8 byte length of the compact JSON', () => {
    const r = record({ macros: { NAME: 'Ångström µA' } });
    expect(recordBytes(r)).toBe(new TextEncoder().encode(JSON.stringify(r)).length);
    expect(recordBytes(r)).toBeGreaterThan(JSON.stringify(r).length);
  });
});

describe('cutRecord', () => {
  it('leaves a record that fits unchanged, with truncated null', () => {
    const r = record({});
    const before = JSON.stringify(r);
    const out = cutRecord(r, 1 << 20);
    expect(JSON.stringify(out)).toBe(before);
    expect(out.truncated).toBeNull();
    expect(JSON.stringify(r)).toBe(before);
  });

  it('a record exactly at the limit is not cut', () => {
    const r = record({});
    expect(cutRecord(r, recordBytes(r)).truncated).toBeNull();
    expect(cutRecord(r, recordBytes(r) - 1).truncated).not.toBeNull();
  });

  it('does not change its input when it cuts', () => {
    const r = record({ widgets: range(50, label), writes: range(500, write) });
    const before = JSON.stringify(r);
    cutRecord(r, 2000);
    expect(JSON.stringify(r)).toBe(before);
  });

  it('stage 1 drops the widgets without channels', () => {
    const widgets = [setpoint(0), ...range(200, label), readback(0)];
    const r = record({ widgets, writes: [] });
    const limit = sizeAfter(r, (c) => {
      c.widgets = c.widgets.filter((w) => w.channels.length > 0);
    });
    const out = cutRecord(r, limit);
    expect(out.truncated).toEqual({
      maxBytes: limit,
      stages: [1],
      droppedWidgets: 200,
      droppedWrites: 0,
    });
    expect(out.widgets.map((w) => w.key)).toEqual(['#sp0', '#rb0']);
    expect(out.widgets[0]!.channels[0]!.units).toBe('A');
    expect(recordBytes(out)).toBeLessThanOrEqual(limit);
    expectValid(out);
  });

  it('stage 2 drops units, severity and limits from every channel', () => {
    const r = record({ widgets: [...range(40, setpoint), ...range(40, readback)], writes: [] });
    const limit = sizeAfter(r, dropUnitsEtc);
    const out = cutRecord(r, limit);
    expect(out.truncated?.stages).toEqual([1, 2]);
    expect(out.truncated?.droppedWidgets).toBe(0);
    expect(out.widgets).toHaveLength(80);
    for (const w of out.widgets) {
      for (const c of w.channels) {
        expect(c).not.toHaveProperty('units');
        expect(c).not.toHaveProperty('severity');
        expect(c).not.toHaveProperty('limits');
        expect(c.raw).toBe(1.5);
      }
    }
    expect(recordBytes(out)).toBeLessThanOrEqual(limit);
    expectValid(out);
  });

  it('stage 3 drops the oldest writes, stopping as soon as the record fits', () => {
    const writes = range(400, write);
    const r = record({ writes });
    // Room for 250 writes once stage 2 has run: stage 3 stops early.
    const limit = sizeAfter(r, (c) => {
      dropUnitsEtc(c);
      c.writes = c.writes.slice(150);
    });
    const out = cutRecord(r, limit);
    expect(out.truncated?.stages).toEqual([1, 2, 3]);
    expect(out.writes.length).toBeGreaterThanOrEqual(250);
    expect(out.writes.length).toBeLessThan(400);
    expect(out.writes.at(-1)).toEqual(writes.at(-1));
    expect(out.writes[0]).toEqual(writes[400 - out.writes.length]);
    expect(out.truncated?.droppedWrites).toBe(400 - out.writes.length);
    expect(recordBytes(out)).toBeLessThanOrEqual(limit);
    expectValid(out);
  });

  it('stage 3 keeps the newest 100 writes', () => {
    const r = record({
      widgets: [setpoint(0), ...range(100, readback)],
      writes: range(400, write),
    });
    const limit = sizeAfter(r, (c) => {
      dropUnitsEtc(c);
      c.writes = c.writes.slice(300);
      c.widgets = c.widgets.slice(0, 60);
    });
    const out = cutRecord(r, limit);
    expect(out.truncated?.stages).toEqual([1, 2, 3, 4]);
    expect(out.writes).toHaveLength(100);
    expect(out.truncated?.droppedWrites).toBe(300);
  });

  it('stage 4 drops widgets without a setpoint channel from the end, setpoints stay', () => {
    const widgets = range(30, (i) => (i % 2 === 0 ? setpoint(i) : readback(i)));
    const r = record({ widgets, writes: range(20, write) });
    // Room for the 15 setpoints and 5 readbacks.
    const limit = sizeAfter(r, (c) => {
      dropUnitsEtc(c);
      let kept = 0;
      c.widgets = c.widgets.filter((w) => w.key.startsWith('#sp') || kept++ < 5);
    });
    const out = cutRecord(r, limit);
    expect(out.truncated?.stages).toEqual([1, 2, 3, 4]);
    expect(out.writes).toHaveLength(20);
    const keys = out.widgets.map((w) => w.key);
    expect(keys.filter((k) => k.startsWith('#sp'))).toHaveLength(15);
    const readbacks = keys.filter((k) => k.startsWith('#rb'));
    expect(readbacks.length).toBeGreaterThanOrEqual(5);
    expect(readbacks.length).toBeLessThan(15);
    // From the end of the list: the first readbacks are the ones kept.
    expect(readbacks).toEqual(range(readbacks.length, (i) => `#rb${2 * i + 1}`));
    expect(out.truncated?.droppedWidgets).toBe(30 - out.widgets.length);
    expect(recordBytes(out)).toBeLessThanOrEqual(limit);
    expectValid(out);
  });

  it('stage 5 drops the remaining writes, oldest first', () => {
    const writes = range(150, write);
    const r = record({ widgets: range(5, setpoint), writes });
    const limit = sizeAfter(r, (c) => {
      dropUnitsEtc(c);
      c.writes = c.writes.slice(110);
    });
    const out = cutRecord(r, limit);
    expect(out.truncated?.stages).toEqual([1, 2, 3, 4, 5]);
    expect(out.writes.length).toBeGreaterThanOrEqual(40);
    expect(out.writes.length).toBeLessThan(100);
    expect(out.writes.at(-1)).toEqual(writes.at(-1));
    expect(out.widgets).toHaveLength(5);
    expect(out.truncated?.droppedWrites).toBe(150 - out.writes.length);
    expectValid(out);
  });

  it('stage 6 drops the remaining widgets from the end', () => {
    const r = record({ widgets: [...range(10, setpoint), readback(0)], writes: range(10, write) });
    const limit = sizeAfter(r, (c) => {
      dropUnitsEtc(c);
      c.writes = [];
      c.widgets = c.widgets.slice(0, 4);
    });
    const out = cutRecord(r, limit);
    expect(out.truncated?.stages).toEqual([1, 2, 3, 4, 5, 6]);
    expect(out.writes).toEqual([]);
    expect(out.widgets.length).toBeGreaterThanOrEqual(4);
    expect(out.widgets.map((w) => w.key)).toEqual(range(out.widgets.length, (i) => `#sp${i}`));
    expect(out.truncated?.droppedWidgets).toBe(11 - out.widgets.length);
    expect(out.truncated?.droppedWrites).toBe(10);
    expectValid(out);
  });

  it('stage 7 empties view, then macros, then source', () => {
    const tabs = Object.fromEntries(range(100, (i) => [`#tabs${i}`, i]));
    const macros = Object.fromEntries(range(100, (i) => [`M${i}`, 'x'.repeat(20)]));
    const r = record({
      widgets: [setpoint(0)],
      writes: [],
      tabs,
      macros,
      source: { note: 'y'.repeat(2000) },
    });

    const afterView = sizeAfter(r, (c) => {
      dropUnitsEtc(c);
      c.widgets = [];
      c.view = { tabs: {} };
    });
    const v = cutRecord(r, afterView);
    expect(v.truncated?.stages).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(v.view).toEqual({ tabs: {} });
    expect(v.screen.macros).toEqual(macros);
    expect(v.screen.source).not.toBeNull();
    expectValid(v);

    const afterMacros = sizeAfter(r, (c) => {
      dropUnitsEtc(c);
      c.widgets = [];
      c.view = { tabs: {} };
      c.screen.macros = {};
    });
    const m = cutRecord(r, afterMacros);
    expect(m.screen.macros).toEqual({});
    expect(m.screen.source).not.toBeNull();

    const s = cutRecord(r, afterMacros - 100);
    expect(s.screen.source).toBeNull();
    expect(recordBytes(s)).toBeLessThanOrEqual(afterMacros - 100);
    expect(s.truncated).toEqual({
      maxBytes: afterMacros - 100,
      stages: [1, 2, 3, 4, 5, 6, 7],
      droppedWidgets: 1,
      droppedWrites: 0,
    });
    expectValid(s);
  });

  it('fits a record with thousands of writes into 16384 bytes', () => {
    const r = record({
      widgets: [setpoint(0), ...range(20, readback)],
      writes: range(5000, write),
    });
    expect(recordBytes(r)).toBeGreaterThan(16384 * 10);
    const out = cutRecord(r, 16384);
    expect(recordBytes(out)).toBeLessThanOrEqual(16384);
    expect(out.truncated?.maxBytes).toBe(16384);
    expect(out.truncated?.droppedWrites).toBe(5000 - out.writes.length);
    expectValid(out);
  });

  it('keeps setpoint channels after the readbacks are gone', () => {
    const widgets = range(240, (i) => (i % 4 === 0 ? setpoint(i) : readback(i)));
    const r = record({ widgets, writes: range(300, write) });
    const out = cutRecord(r, 16384);
    expect(recordBytes(out)).toBeLessThanOrEqual(16384);
    const kinds = out.widgets.map((w) => w.channels.some((c) => c.write === 'setpoint'));
    expect(kinds.filter((k) => k)).toHaveLength(60);
    expect(kinds.some((k) => !k)).toBe(false);
    expect(out.truncated?.stages).toEqual([1, 2, 3, 4, 5]);
    expectValid(out);
  });

  it('a record whose header alone exceeds the limit still fits', () => {
    const macros = Object.fromEntries(range(500, (i) => [`MACRO_${i}`, `value-${i}`.repeat(4)]));
    const tabs = Object.fromEntries(range(300, (i) => [`/0:emb${i}#tabs`, 1]));
    const r = record({
      macros,
      tabs,
      source: { blob: 'z'.repeat(20000) },
      writes: range(50, write),
    });
    const out = cutRecord(r, 4096);
    expect(recordBytes(out)).toBeLessThanOrEqual(4096);
    expect(out.widgets).toEqual([]);
    expect(out.writes).toEqual([]);
    expect(out.screen.id).toBe('sr/rf-overview');
    expect(out.truncated?.stages).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expectValid(out);
  });

  it('fits a record of 2000 scalar widgets into 1 MiB uncut', () => {
    const widgets = range(2000, (i) => (i % 2 === 0 ? setpoint(i) : readback(i)));
    const r = record({ widgets, writes: range(200, write) });
    const out = cutRecord(r, 1 << 20);
    expect(out.truncated).toBeNull();
    expect(out.widgets).toHaveLength(2000);
    expect(recordBytes(out)).toBeLessThanOrEqual(1 << 20);
  });
});

describe('writes of an array', () => {
  const edits = (count: number, length: number, cells: number): ScreenRecordWrite[] =>
    range(count, (i) => {
      const before = range(length, (k) => Math.sin(k / 7) * 3.3);
      const named = range(cells, (k) => (i + k) % length);
      const after = before.map((value, k) => (named.includes(k) ? 9.5 : value));
      return {
        at: '2026-12-21T16:01:00.000Z',
        channel: 'SR:WAVE',
        array: arrayWrite(before, after, named),
        outcome: 'confirmed',
      };
    });
  const small = (i: number): ScreenRecordWidget => {
    const widget = i < 5 ? setpoint(i) : readback(i);
    const [only] = widget.channels;
    return { ...widget, channels: [{ ...only!, severity: undefined, limits: undefined }] };
  };

  it('leave every widget in the inline record: one element of 500 edited', () => {
    const r = JSON.parse(
      JSON.stringify(record({ widgets: range(60, small), writes: edits(1, 500, 1) }))
    ) as ScreenRecord;
    const out = cutRecord(r, 16384);
    expect(out.widgets).toHaveLength(60);
    expect(out.writes).toEqual(r.writes);
    expect(out.writes[0]!.array!.changed).toHaveLength(1);
    expectValid(out);
  });

  it('leave every widget and write in the full record: 30 edits of 1000 elements', () => {
    const r = record({ widgets: range(60, readback), writes: edits(30, 1000, 1) });
    expect(cutRecord(r, 1048576)).toBe(r);
  });

  it('are bounded whatever they change: a pasted array of 4096', () => {
    const [edit] = edits(1, 4096, 4096);
    expect(edit!.array).toMatchObject({ length: 4096, more: 4080 });
    expect(JSON.stringify(edit).length).toBeLessThan(1200);
  });
});
