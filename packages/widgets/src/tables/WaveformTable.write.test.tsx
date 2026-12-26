// waveform-table, write side: what a cell edit and a CSV paste write,
// and when they write nothing. "Nothing" means no gate run and no put.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type {
  WriteGateService,
  WriteRequest,
  WriteRunResult,
  WritesState,
} from '../writeGate/types.js';
import { valueToSend } from '../writeGate/types.js';
import { createTableMenuHandle, type TableMenuHandle } from './tableMenuBridge.js';
import {
  MAX_CELL_TEXT,
  cellValue,
  pasteWrites,
  readbackFacts,
  type PasteTarget,
  type TableReadback,
} from './waveformTablePaste.js';
import type { TableFormat } from './waveformTableText.js';

interface Channel {
  connected: boolean;
  value: unknown;
  precision?: number;
  severity: AlarmSeverity;
  valueKind?: string;
  charArray?: boolean;
  error?: string | null;
  writable?: boolean | null;
}

let pvs: Record<string, Channel> = {};
const listeners = new Set<() => void>();
const puts: unknown[] = [];

const LOST: Channel = { connected: false, value: undefined, severity: AlarmSeverity.DISCONNECTED };

vi.mock('@slaclab/canopy-react', async () => {
  const { useSyncExternalStore } = await import('react');
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  };
  return {
    usePV: (name?: string) => {
      const ch = useSyncExternalStore(subscribe, () => pvs[name ?? ''] ?? LOST);
      return { address: name ?? '', put: (v: unknown) => puts.push(v), ...ch };
    },
  };
});

const { WaveformTable } = await import('./WaveformTable.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const { NOT_WRITABLE_ATTR, WRITES_INERT_PROP } = await import('../writeGate/inert.js');
const { NOT_WRITABLE_REASON } = await import('../writeGate/useGatedWrite.js');
const Table = WaveformTable as React.FC<WidgetRendererProps>;

/** Sets a channel and tells the mounted tables. */
function setPV(name: string, ch: Channel) {
  act(() => {
    pvs = { ...pvs, [name]: ch };
    for (const l of listeners) l();
  });
}

function wave(value: unknown, extra: Partial<Channel> = {}): Channel {
  return {
    connected: true,
    value,
    precision: 0,
    severity: AlarmSeverity.NO_ALARM,
    valueKind: 'waveform',
    ...extra,
  };
}

// --- the gate -----------------------------------------------------------

interface Run {
  writes: WriteRequest[];
  /** The array the gate sends, built from the readback when the run starts (as the viewer gate). */
  sent: unknown[];
  settle: () => void;
}

let runs: Run[] = [];
let writesState: WritesState = { disabled: false, reason: null };
/** Whether a run settles at once, or waits for `settle()`. */
let holdRuns = false;

const CONFIRMED = {
  outcome: 'confirmed' as const,
  row: 'confirmed' as const,
  code: null,
  status: null,
  detail: '',
  coalesced: false,
};

const gate: WriteGateService = {
  confirmWrites: () => false,
  writes: () => writesState,
  subscribeWrites: () => () => {},
  refused: () => {},
  run: (writes) =>
    new Promise<WriteRunResult>((resolve) => {
      const sent = writes.map((w) => {
        const ch = pvs[w.pv] ?? LOST;
        return valueToSend(w, ch.value, { valueKind: ch.valueKind, error: ch.error });
      });
      const settle = () => resolve(writes.map(() => CONFIRMED));
      runs.push({ writes: [...writes], sent, settle });
      if (!holdRuns) settle();
    }),
};

const flush = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  });

function draw(props: Record<string, unknown>) {
  return render(
    <WriteGate.Provider value={gate}>
      <Table
        id="t"
        type={'waveform-table' as WidgetRendererProps['type']}
        layout={{ x: 0, y: 0, width: 300, height: 200 } as WidgetRendererProps['layout']}
        props={props as WidgetRendererProps['props']}
        isSelected={false}
        isEditing={false}
      />
    </WriteGate.Provider>
  );
}

function cell(container: HTMLElement, i: number): HTMLElement {
  const el = container.querySelector<HTMLElement>(`td[data-cell="${i}"]`);
  if (!el) throw new Error(`no cell ${i}`);
  return el;
}

function editor(container: HTMLElement): HTMLInputElement | null {
  return container.querySelector<HTMLInputElement>('input[data-cell-editor]');
}

/** Double-clicks cell `i`, types `text` and presses Enter. */
async function type(container: HTMLElement, i: number, text: string) {
  fireEvent.doubleClick(cell(container, i));
  const input = editor(container);
  if (!input) throw new Error(`cell ${i} opened no editor`);
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await flush();
}

function root(container: HTMLElement): HTMLElement {
  return container.querySelector<HTMLElement>('[data-widget="waveform-table"]')!;
}

const PV = 'ca://W';
const EDIT = { pv: PV, rows: 2, columns: 2, editable: true };

beforeEach(() => {
  pvs = {};
  runs = [];
  puts.length = 0;
  writesState = { disabled: false, reason: null };
  holdRuns = false;
});
afterEach(cleanup);

// --- What typed text reads --------------------------------------------------

describe('cell text read in the table base', () => {
  const cases: [string, TableFormat, boolean, number | null][] = [
    // the table's base; decimal takes no exponent on integers, none past 2^31
    ['20', 'hex', false, 32],
    ['1e3', 'decimal', false, null],
    ['1.5', 'decimal', true, 1.5],
    ['3000000000', 'decimal', false, null],
    ['3000000000', 'decimal', true, null],
    ['17', 'octal', false, 15],
    ['0x10', 'octal', false, null],
    // past the range of the element type
    ['0x80000000', 'decimal', false, null],
    ['1e400', 'decimal', true, null],
    // hex and octal take no sign, point or `O` prefix; `1e3` is hex digits
    ['-20', 'hex', false, null],
    ['-20', 'octal', false, null],
    ['1.5', 'hex', false, null],
    ['1.5', 'octal', true, null],
    ['O17', 'hex', false, null],
    ['O17', 'octal', false, null],
    ['1e3', 'hex', false, 483],
    // `0x` is hex in every base but octal; no blanks, no `+`
    ['0x11', 'hex', false, 17],
    ['0x10', 'decimal', false, 16],
    ['0X1f', 'exponential', false, 31],
    [' 20', 'decimal', false, null],
    ['+20', 'decimal', false, null],
    ['20 ', 'decimal', false, null],
    ['20\r', 'decimal', false, null],
    // integers in base 10, and what else is nothing
    ['-20', 'decimal', false, -20],
    ['2147483647', 'decimal', false, 2147483647],
    ['-2147483648', 'decimal', false, null],
    ['7fffffff', 'hex', false, 2147483647],
    ['80000000', 'hex', false, null],
    ['1.5', 'decimal', false, null],
    ['1e3', 'compact', true, 1000],
    ['.5', 'decimal', true, 0.5],
    ['+1.5', 'decimal', true, null],
    ['inf', 'decimal', true, null],
    ['nan', 'decimal', true, null],
    ['0b11', 'decimal', false, null],
    ['0o17', 'decimal', false, null],
    ['0x', 'decimal', false, null],
    ['', 'decimal', false, null],
    ['abc', 'decimal', true, null],
    ['8', 'octal', false, null],
  ];
  for (const [text, format, fractional, expected] of cases) {
    it(`${JSON.stringify(text)} in a ${format} table${fractional ? ' (non-integer readback)' : ''} → ${expected ?? 'nothing'}`, () => {
      expect(cellValue(text, format, fractional)).toBe(expected);
    });
  }

  it('a 255-character text writes nothing; 254 characters is read', () => {
    expect(MAX_CELL_TEXT).toBe(254);
    expect(cellValue('1'.padStart(255, '0'), 'decimal', false)).toBeNull();
    expect(cellValue('1'.padStart(254, '0'), 'decimal', false)).toBe(1);
  });
});

// --- What a paste writes ---------------------------------------------

function target(
  readback: Partial<TableReadback>,
  extra: Partial<Omit<PasteTarget, 'facts'>> = {}
): PasteTarget {
  return {
    format: 'decimal',
    rows: 2,
    columns: 2,
    header: '',
    facts: readbackFacts({ value: [1, 2, 3, 4], valueKind: 'waveform', ...readback }),
    ...extra,
  };
}

const INTS = { value: [1, 2, 3, 4] };
const REALS = { value: [1.25, 2, 3, 4] };
const CHARS = { value: [65, 66, 67, 68], charArray: true };

describe('Paste Data as CSV', () => {
  it('"10,20\\n30,40" on a non-CHAR integer readback writes four elements', () => {
    expect(pasteWrites('10,20\n30,40', target(INTS))).toEqual([
      { index: 0, value: 10 },
      { index: 1, value: 20 },
      { index: 2, value: 30 },
      { index: 3, value: 40 },
    ]);
  });

  it('"10,20\\n30,40" on a non-integer readback writes four elements', () => {
    expect(pasteWrites('10,20\n30,40', target(REALS))).toHaveLength(4);
  });

  it('"10,20\\n30,40" on a CHAR readback drops the header row (characters rule)', () => {
    expect(pasteWrites('10,20\n30,40', target(CHARS))).toEqual([
      { index: 0, value: 30 },
      { index: 1, value: 40 },
    ]);
  });

  it('a "0x10" first line on an integer decimal readback: doubles drop it, longs keep it → nothing', () => {
    expect(pasteWrites('0x10,20\n30,40', target(INTS))).toBeNull();
  });

  it('a "0x10" first line on a non-integer readback is a header (doubles alone)', () => {
    expect(pasteWrites('0x10,20\n30,40', target(REALS))).toEqual([
      { index: 0, value: 30 },
      { index: 1, value: 40 },
    ]);
  });

  it('a "0x10" first line in a hex table is data under both types', () => {
    expect(pasteWrites('0x10,20\n30,40', target(INTS, { format: 'hex' }))).toEqual([
      { index: 0, value: 16 },
      { index: 1, value: 32 },
      { index: 2, value: 48 },
      { index: 3, value: 64 },
    ]);
  });

  it('a "0x10" first line on a CHAR readback is a header', () => {
    expect(pasteWrites('0x10,20\n30,40', target(CHARS))).toEqual([
      { index: 0, value: 30 },
      { index: 1, value: 40 },
    ]);
  });

  it('a "1.5" first line on an integer readback: doubles keep it, longs drop it → nothing', () => {
    expect(pasteWrites('1.5,20\n30,40', target(INTS))).toBeNull();
  });

  it('a "1.5" first line on a non-integer readback is data', () => {
    expect(pasteWrites('1.5,20\n30,40', target(REALS))).toEqual([
      { index: 0, value: 1.5 },
      { index: 1, value: 20 },
      { index: 2, value: 30 },
      { index: 3, value: 40 },
    ]);
  });

  it('a "1.5" first line on a CHAR readback is a header', () => {
    expect(pasteWrites('1.5,20\n30,40', target(CHARS))).toEqual([
      { index: 0, value: 30 },
      { index: 1, value: 40 },
    ]);
  });

  it('a first line equal to the header CSV is dropped', () => {
    const t = target(INTS, { header: '"A","B"' });
    expect(pasteWrites('"A","B"\n5,6', t)).toEqual([
      { index: 0, value: 5 },
      { index: 1, value: 6 },
    ]);
  });

  it('a paste with a blank first line keeps it: the first cell is empty and stays', () => {
    expect(pasteWrites('\n10,20\n30', target(INTS))).toEqual([
      { index: 1, value: 10 },
      { index: 2, value: 20 },
      { index: 3, value: 30 },
    ]);
  });

  it('blank lines go with a dropped header', () => {
    expect(pasteWrites('A,B\n\n5,6', target(INTS))).toEqual([
      { index: 0, value: 5 },
      { index: 1, value: 6 },
    ]);
  });

  it('a trailing newline gives an empty last field, which leaves its element', () => {
    expect(pasteWrites('5,6\n', target(INTS))).toEqual([
      { index: 0, value: 5 },
      { index: 1, value: 6 },
    ]);
  });

  it('fields are not trimmed: " 6" leaves its element', () => {
    expect(pasteWrites('5, 6,7', target(INTS))).toEqual([
      { index: 0, value: 5 },
      { index: 2, value: 7 },
    ]);
  });

  it('a paste without the separator writes nothing, even one value', () => {
    expect(pasteWrites('5', target(INTS))).toBeNull();
    expect(pasteWrites('5\n6', target(INTS))).toBeNull();
  });

  it('only cells inside the drawn grid are filled', () => {
    expect(
      pasteWrites('1,2,3,4,5,6', target({ value: [0, 0, 0, 0, 0, 0] }, { rows: 1, columns: 2 }))
    ).toEqual([
      { index: 0, value: 1 },
      { index: 1, value: 2 },
    ]);
  });

  it('cells past the readback length leave nothing', () => {
    expect(pasteWrites('1,2,3', target({ value: [0, 0] }))).toEqual([
      { index: 0, value: 1 },
      { index: 1, value: 2 },
    ]);
  });

  it('empty and invalid cells leave their element; no valid cell → nothing', () => {
    expect(pasteWrites(',x,3', target(INTS))).toEqual([{ index: 2, value: 3 }]);
    expect(pasteWrites(',x,1.5', target(INTS))).toBeNull();
  });

  it('an empty paste, an empty grid or a string readback writes nothing', () => {
    expect(pasteWrites('', target(INTS))).toBeNull();
    expect(pasteWrites('1,2', target(INTS, { rows: 0 }))).toBeNull();
    expect(pasteWrites('1,2', target({ value: ['a', 'b'] }))).toBeNull();
  });

  it('"\\r\\n" line ends leave the CR-ended cells', () => {
    expect(pasteWrites('1,2\r\n3,4', target(INTS))).toEqual([
      { index: 0, value: 1 },
      { index: 2, value: 3 },
      { index: 3, value: 4 },
    ]);
  });
});

// --- the widget: cell edit ---------------------------------------------------

describe('a cell edit writes one element', () => {
  it('double-click, type, Enter → one {element} run, built from the readback', async () => {
    setPV(PV, wave([1, 2, 3, 4]));
    const { container } = draw(EDIT);
    await type(container, 2, '7');
    expect(runs).toHaveLength(1);
    expect(runs[0]!.writes).toEqual([{ pv: PV, element: { index: 2, value: 7 } }]);
    expect(runs[0]!.sent).toEqual([[1, 2, 7, 4]]);
    expect(puts).toEqual([]);
  });

  it('leaving the cell commits the text', async () => {
    setPV(PV, wave([1, 2, 3, 4]));
    const { container } = draw(EDIT);
    fireEvent.doubleClick(cell(container, 0));
    const input = editor(container)!;
    fireEvent.change(input, { target: { value: '9' } });
    fireEvent.blur(input);
    await flush();
    expect(runs.map((r) => r.writes)).toEqual([[{ pv: PV, element: { index: 0, value: 9 } }]]);
  });

  it('Escape ends the edit and writes nothing', async () => {
    setPV(PV, wave([1, 2, 3, 4]));
    const { container } = draw(EDIT);
    fireEvent.doubleClick(cell(container, 0));
    const input = editor(container)!;
    fireEvent.change(input, { target: { value: '9' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    await flush();
    expect(editor(container)).toBeNull();
    expect(runs).toEqual([]);
  });

  it('"20" in a hex table sends 32', async () => {
    setPV(PV, wave([1, 2, 3, 4]));
    const { container } = draw({ ...EDIT, format: 'hex' });
    await type(container, 0, '20');
    expect(runs[0]!.writes[0]).toEqual({ pv: PV, element: { index: 0, value: 32 } });
  });

  it('"1.5" on a readback holding a non-integer element sends 1.5', async () => {
    setPV(PV, wave([1.25, 2, 3, 4], { precision: 2 }));
    const { container } = draw(EDIT);
    await type(container, 1, '1.5');
    expect(runs[0]!.sent).toEqual([[1.25, 1.5, 3, 4]]);
  });

  it('"1e3" in a decimal table on an all-integer readback → nothing', async () => {
    setPV(PV, wave([1, 2, 3, 4]));
    const { container } = draw(EDIT);
    await type(container, 0, '1e3');
    expect(runs).toEqual([]);
  });

  it('invalid text → nothing', async () => {
    setPV(PV, wave([1, 2, 3, 4]));
    const { container } = draw(EDIT);
    await type(container, 0, ' 20');
    await type(container, 0, 'x');
    expect(runs).toEqual([]);
  });

  it("committing the cell's shown text writes nothing", async () => {
    setPV(PV, wave([1, 20, 3, 4]));
    const { container } = draw({ ...EDIT, format: 'hex' });
    fireEvent.doubleClick(cell(container, 1));
    expect(editor(container)!.value).toBe('0x14');
    fireEvent.keyDown(editor(container)!, { key: 'Enter' });
    await flush();
    expect(runs).toEqual([]);
  });

  it("a hex cell's own text typed back in another form is read (0x11 → 17)", async () => {
    setPV(PV, wave([1, 20, 3, 4]));
    const { container } = draw({ ...EDIT, format: 'hex' });
    await type(container, 1, '0x11');
    expect(runs[0]!.writes[0]).toEqual({ pv: PV, element: { index: 1, value: 17 } });
  });
});

describe('readbacks that take no write', () => {
  it('a readback with a server error → nothing', async () => {
    setPV(PV, wave([1, 2, 3, 4], { error: 'cut at max_array_elements' }));
    const { container } = draw(EDIT);
    await type(container, 0, '9');
    expect(runs).toEqual([]);
  });

  it('a one-element array arrives as scalar: no edit', async () => {
    setPV(PV, wave(5, { valueKind: 'scalar' }));
    const { container } = draw(EDIT);
    fireEvent.doubleClick(cell(container, 0));
    expect(editor(container)).toBeNull();
    expect(runs).toEqual([]);
  });

  it('a cell past the readback opens no edit', async () => {
    setPV(PV, wave([1, 2, 3]));
    const { container } = draw(EDIT);
    fireEvent.doubleClick(cell(container, 3));
    expect(editor(container)).toBeNull();
  });

  it('an edit whose element is gone from the readback at commit → nothing', async () => {
    setPV(PV, wave([1, 2, 3, 4]));
    const { container } = draw(EDIT);
    fireEvent.doubleClick(cell(container, 3));
    fireEvent.change(editor(container)!, { target: { value: '9' } });
    setPV(PV, wave([1, 2]));
    fireEvent.keyDown(editor(container)!, { key: 'Enter' });
    await flush();
    expect(runs).toEqual([]);
  });

  it('a string array is never editable and offers no paste', async () => {
    setPV(PV, wave(['a', 'b', 'c', 'd']));
    const handle = createTableMenuHandle();
    const { container } = draw({ ...EDIT, menuHandle: handle });
    fireEvent.doubleClick(cell(container, 0));
    expect(editor(container)).toBeNull();
    expect(handle.paste).toBeNull();
  });

  it('an enum array is never editable', async () => {
    setPV(PV, wave([0, 1, 0, 1], { valueKind: 'enum' }));
    const handle = createTableMenuHandle();
    const { container } = draw({ ...EDIT, menuHandle: handle });
    fireEvent.doubleClick(cell(container, 0));
    expect(editor(container)).toBeNull();
    expect(handle.paste).toBeNull();
  });
});

describe('two quick edits', () => {
  it('the second waits for the first, and is built from the readback at send', async () => {
    holdRuns = true;
    setPV(PV, wave([1, 2, 3, 4]));
    const { container } = draw(EDIT);
    await type(container, 0, '10');
    await type(container, 1, '20');
    // Queued, not dropped, and not sent beside the first.
    expect(runs).toHaveLength(1);
    expect(runs[0]!.sent).toEqual([[10, 2, 3, 4]]);
    // The readback moves before the first settles (the IOC took the first write, and more).
    setPV(PV, wave([10, 2, 30, 4]));
    await act(async () => runs[0]!.settle());
    await flush();
    expect(runs).toHaveLength(2);
    expect(runs[1]!.writes).toEqual([{ pv: PV, element: { index: 1, value: 20 } }]);
    expect(runs[1]!.sent).toEqual([[10, 20, 30, 4]]);
    await act(async () => runs[1]!.settle());
  });

  it('the queued write is dropped when the readback at send no longer holds its element', async () => {
    holdRuns = true;
    setPV(PV, wave([1, 2, 3, 4]));
    const { container } = draw(EDIT);
    await type(container, 0, '10');
    await type(container, 3, '40');
    setPV(PV, wave([10, 2]));
    await act(async () => runs[0]!.settle());
    await flush();
    expect(runs).toHaveLength(1);
  });

  it('the queued write is dropped when the table turned inert', async () => {
    holdRuns = true;
    setPV(PV, wave([1, 2, 3, 4]));
    const { container } = draw(EDIT);
    await type(container, 0, '10');
    await type(container, 1, '20');
    setPV(PV, wave([10, 2, 3, 4], { writable: false }));
    await act(async () => runs[0]!.settle());
    await flush();
    expect(runs).toHaveLength(1);
  });
});

// --- read-only and inert ------------------------------------------------------

describe('read-only and inert tables', () => {
  it('without `editable` the table is read-only: no edit, no paste, no inert cue', async () => {
    setPV(PV, wave([1, 2, 3, 4]));
    const handle = createTableMenuHandle();
    const { container } = draw({ pv: PV, rows: 2, columns: 2, menuHandle: handle });
    fireEvent.doubleClick(cell(container, 0));
    expect(editor(container)).toBeNull();
    expect(handle.paste).toBeNull();
    expect(root(container).hasAttribute('aria-disabled')).toBe(false);
    expect(runs).toEqual([]);
  });

  it('a channel served writable: false: no edit, no paste item, the not-allowed cue', async () => {
    setPV(PV, wave([1, 2, 3, 4], { writable: false }));
    const handle = createTableMenuHandle();
    const { container } = draw({ ...EDIT, menuHandle: handle });
    fireEvent.doubleClick(cell(container, 0));
    expect(editor(container)).toBeNull();
    expect(handle.paste).toBeNull();
    const el = root(container);
    expect(el.getAttribute('aria-disabled')).toBe('true');
    expect(el.getAttribute('title')).toBe(NOT_WRITABLE_REASON);
    expect(el.getAttribute(NOT_WRITABLE_ATTR)).toBe('true');
    expect(runs).toEqual([]);
    expect(puts).toEqual([]);
  });

  it('an edit open when the channel turns writable: false writes nothing', async () => {
    setPV(PV, wave([1, 2, 3, 4]));
    const { container } = draw(EDIT);
    fireEvent.doubleClick(cell(container, 0));
    fireEvent.change(editor(container)!, { target: { value: '9' } });
    setPV(PV, wave([1, 2, 3, 4], { writable: false }));
    expect(editor(container)).toBeNull();
    await flush();
    expect(runs).toEqual([]);
  });

  it.each([
    ['a CHAR array', wave([72, 105, 33, 33], { charArray: true })],
    ['a numeric array', wave([1, 2, 3, 4])],
  ])('format "string" on %s: a typed or pasted 5 writes nothing', async (_, readback) => {
    setPV(PV, readback);
    const handle = createTableMenuHandle();
    const { container } = draw({ ...EDIT, format: 'string', menuHandle: handle });
    fireEvent.doubleClick(cell(container, 0));
    const input = editor(container);
    if (input !== null) {
      fireEvent.change(input, { target: { value: '5' } });
      fireEvent.keyDown(input, { key: 'Enter' });
    }
    act(() => handle.paste?.(',5\n,5'));
    await flush();
    expect(runs.map((run) => run.sent)).toEqual([]);
    expect(input).toBeNull();
    expect(handle.paste).toBeNull();
    expect(root(container).getAttribute('aria-disabled')).toBe('true');
    expect(root(container).getAttribute('title')).toBe(
      'Writes nothing: a table of characters is read-only'
    );
  });

  it('a gate with writes off: inert with its reason, no edit, no paste', async () => {
    writesState = { disabled: true, reason: 'Writes are off' };
    setPV(PV, wave([1, 2, 3, 4]));
    const handle = createTableMenuHandle();
    const { container } = draw({ ...EDIT, menuHandle: handle });
    fireEvent.doubleClick(cell(container, 0));
    expect(editor(container)).toBeNull();
    expect(handle.paste).toBeNull();
    expect(root(container).getAttribute('title')).toBe('Writes are off');
    expect(root(container).hasAttribute(NOT_WRITABLE_ATTR)).toBe(false);
  });

  it('a guard via writesBlockedReason: inert with the reason, drawn unfaded, no edit or paste', async () => {
    setPV(PV, wave([1, 2, 3, 4]));
    const handle = createTableMenuHandle();
    const reason = 'caQtDM writes nothing on a soft table';
    const { container } = draw({
      pv: PV,
      rows: 2,
      columns: 2,
      writesBlockedReason: reason,
      menuHandle: handle,
    });
    const el = root(container);
    expect(el.getAttribute('aria-disabled')).toBe('true');
    expect(el.getAttribute('title')).toBe(reason);
    expect(el.style.opacity).toBe('');
    expect(cell(container, 0).textContent).toBe('1');
    fireEvent.doubleClick(cell(container, 0));
    expect(editor(container)).toBeNull();
    expect(handle.paste).toBeNull();
  });

  it('writesBlockedReason beside editable: true still writes nothing', async () => {
    setPV(PV, wave([1, 2, 3, 4]));
    const { container } = draw({ ...EDIT, writesBlockedReason: 'Blocked' });
    fireEvent.doubleClick(cell(container, 0));
    expect(editor(container)).toBeNull();
    expect(runs).toEqual([]);
  });

  it('writesInert: inert with the host reason, no edit, no paste', async () => {
    setPV(PV, wave([1, 2, 3, 4]));
    const handle = createTableMenuHandle();
    const { container } = draw({ ...EDIT, [WRITES_INERT_PROP]: 'Hidden', menuHandle: handle });
    expect(root(container).getAttribute('title')).toBe('Hidden');
    fireEvent.doubleClick(cell(container, 0));
    expect(editor(container)).toBeNull();
    expect(handle.paste).toBeNull();
  });

  it('enabled: false: inert, no edit, no paste', async () => {
    setPV(PV, wave([1, 2, 3, 4]));
    const handle = createTableMenuHandle();
    const { container } = draw({ ...EDIT, enabled: false, menuHandle: handle });
    expect(root(container).getAttribute('aria-disabled')).toBe('true');
    fireEvent.doubleClick(cell(container, 0));
    expect(editor(container)).toBeNull();
    expect(handle.paste).toBeNull();
  });
});

// --- the widget: paste ------------------------------------------------------

describe('paste through the menu handle', () => {
  function pasteOf(handle: TableMenuHandle): (text: string) => void {
    if (!handle.paste) throw new Error('no paste');
    return handle.paste;
  }

  it('paste is set while writable and writes one {elements} run', async () => {
    setPV(PV, wave([1, 2, 3, 4]));
    const handle = createTableMenuHandle();
    draw({ ...EDIT, menuHandle: handle });
    act(() => pasteOf(handle)('10,20\n30,40'));
    await flush();
    expect(runs).toHaveLength(1);
    expect(runs[0]!.writes[0]!.elements).toHaveLength(4);
    expect(runs[0]!.sent).toEqual([[10, 20, 30, 40]]);
  });

  it('paste turns null when the table stops being writable, and back', async () => {
    setPV(PV, wave([1, 2, 3, 4]));
    const handle = createTableMenuHandle();
    draw({ ...EDIT, menuHandle: handle });
    expect(handle.paste).not.toBeNull();
    setPV(PV, wave([1, 2, 3, 4], { writable: false }));
    expect(handle.paste).toBeNull();
    setPV(PV, wave([1, 2, 3, 4]));
    expect(handle.paste).not.toBeNull();
  });

  it('a paste whose verdicts disagree writes nothing', async () => {
    setPV(PV, wave([1, 2, 3, 4]));
    const handle = createTableMenuHandle();
    draw({ ...EDIT, menuHandle: handle });
    act(() => pasteOf(handle)('1.5,20\n30,40'));
    await flush();
    expect(runs).toEqual([]);
  });

  it('"10,20\\n30,40" on a CHAR readback writes the second row only', async () => {
    setPV(PV, wave([65, 66, 67, 68], { charArray: true }));
    const handle = createTableMenuHandle();
    draw({ ...EDIT, menuHandle: handle });
    act(() => pasteOf(handle)('10,20\n30,40'));
    await flush();
    expect(runs[0]!.sent).toEqual([[30, 40, 67, 68]]);
  });

  it('Copy then Paste on a hex table writes nothing new', async () => {
    setPV(PV, wave([10, 20, 255, 4096]));
    const handle = createTableMenuHandle();
    draw({ ...EDIT, format: 'hex', columnLabels: ['A', 'B'], menuHandle: handle });
    const copied = handle.copyCsv();
    expect(copied).toBe('"A","B"\n0xa,0x14\n0xff,0x1000');
    act(() => pasteOf(handle)(copied));
    await flush();
    for (const run of runs) expect(run.sent).toEqual([[10, 20, 255, 4096]]);
  });

  it('a paste while an edit is unsettled waits, and is built at send', async () => {
    holdRuns = true;
    setPV(PV, wave([1, 2, 3, 4]));
    const handle = createTableMenuHandle();
    const { container } = draw({ ...EDIT, menuHandle: handle });
    await type(container, 0, '9');
    act(() => pasteOf(handle)(',,7'));
    await flush();
    expect(runs).toHaveLength(1);
    setPV(PV, wave([9, 2, 3, 4]));
    await act(async () => runs[0]!.settle());
    await flush();
    expect(runs[1]!.sent).toEqual([[9, 2, 7, 4]]);
    await act(async () => runs[1]!.settle());
  });
});
