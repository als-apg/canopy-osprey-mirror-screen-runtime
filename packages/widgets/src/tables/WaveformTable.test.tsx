// waveform-table, read side: caQtDM's caWaveTable.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { createTableMenuHandle } from './tableMenuBridge.js';

interface Channel {
  connected: boolean;
  value: unknown;
  precision?: number;
  severity: AlarmSeverity;
  charArray?: boolean;
}

let pvs: Record<string, Channel> = {};
const asked: (string | undefined)[] = [];

const LOST: Channel = { connected: false, value: undefined, severity: AlarmSeverity.DISCONNECTED };

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (name?: string) => {
    asked.push(name);
    return { address: name ?? '', put: () => {}, ...(pvs[name ?? ''] ?? LOST) };
  },
}));

const { WaveformTable } = await import('./WaveformTable.js');
const Table = WaveformTable as React.FC<WidgetRendererProps>;

function wave(value: unknown, extra: Partial<Channel> = {}): Channel {
  return { connected: true, value, precision: 0, severity: AlarmSeverity.NO_ALARM, ...extra };
}

function draw(props: Record<string, unknown>, size = { width: 300, height: 200 }) {
  return render(
    <Table
      id="t"
      type={'waveform-table' as WidgetRendererProps['type']}
      layout={{ x: 0, y: 0, ...size } as WidgetRendererProps['layout']}
      props={props as WidgetRendererProps['props']}
      isSelected={false}
      isEditing={false}
    />
  );
}

function cells(container: HTMLElement): string[] {
  return [...container.querySelectorAll<HTMLElement>('td[data-cell]')].map(
    (c) => c.textContent ?? ''
  );
}

function cell(container: HTMLElement, i: number): HTMLElement {
  const el = container.querySelector<HTMLElement>(`td[data-cell="${i}"]`);
  if (!el) throw new Error(`no cell ${i}`);
  return el;
}

beforeEach(() => {
  pvs = {};
  asked.length = 0;
});
afterEach(cleanup);

describe('waveform-table grid', () => {
  it('draws element i at row * columns + col, with numbered headers counted from 1', () => {
    pvs['ca://W'] = wave([1, 2, 3, 4, 5, 6]);
    const { container } = draw({ pv: 'ca://W', rows: 2, columns: 3 });
    expect(asked).toContain('ca://W');
    const rows = container.querySelectorAll('tbody tr[data-row]');
    expect(rows).toHaveLength(2);
    expect([...rows[1].querySelectorAll('td')].map((c) => c.textContent)).toEqual(['4', '5', '6']);
    expect(
      [...container.querySelectorAll('th[data-col-header]')].map((h) => h.textContent)
    ).toEqual(['1', '2', '3']);
    expect(
      [...container.querySelectorAll('th[data-row-header]')].map((h) => h.textContent)
    ).toEqual(['1', '2']);
    expect((rows[0] as HTMLElement).style.height).toBe('20px');
  });

  it('columns 0 adapts the grid to the array', () => {
    pvs['ca://W'] = wave([1, 2, 3, 4, 5, 6]);
    const { container } = draw({ pv: 'ca://W', rows: 2, columns: 0 });
    expect(container.querySelectorAll('tbody tr[data-row]')).toHaveLength(2);
    expect(container.querySelectorAll('th[data-col-header]')).toHaveLength(3);
  });

  it('labels replace the numbers; a row or column without one keeps its number', () => {
    pvs['ca://W'] = wave([1, 2, 3, 4]);
    const { container } = draw({
      pv: 'ca://W',
      rows: 2,
      columns: 2,
      rowLabels: ['first'],
      columnLabels: ['x', 'y'],
    });
    expect(
      [...container.querySelectorAll('th[data-col-header]')].map((h) => h.textContent)
    ).toEqual(['x', 'y']);
    expect(
      [...container.querySelectorAll('th[data-row-header]')].map((h) => h.textContent)
    ).toEqual(['first', '2']);
  });

  it('writes each format as caQtDM does', () => {
    pvs['ca://W'] = wave([10, -1]);
    const hex = draw({ pv: 'ca://W', rows: 1, columns: 2, format: 'hex' });
    expect(cells(hex.container)).toEqual(['0xa', '0xffffffff']);
    cleanup();
    pvs['ca://D'] = wave([2.5, 12345.678], { precision: 3 });
    const compact = draw({ pv: 'ca://D', rows: 1, columns: 2, format: 'compact' });
    expect(cells(compact.container)).toEqual(['2.500', '1.235e+04']);
  });

  it('string format: characters on a charArray readback, %d without', () => {
    pvs['ca://C'] = wave([79, 75], { charArray: true });
    const chars = draw({ pv: 'ca://C', rows: 1, columns: 2, format: 'string' });
    expect(cells(chars.container)).toEqual(['O', 'K']);
    cleanup();
    pvs['ca://C'] = wave([79, 75]);
    const numbers = draw({ pv: 'ca://C', rows: 1, columns: 2, format: 'string' });
    expect(cells(numbers.container)).toEqual(['79', '75']);
  });

  it('aligns the cell text left by default, else as `alignment` says', () => {
    pvs['ca://W'] = wave([1]);
    const left = draw({ pv: 'ca://W', rows: 1, columns: 1 });
    expect(cell(left.container, 0).style.textAlign).toBe('left');
    cleanup();
    const right = draw({ pv: 'ca://W', rows: 1, columns: 1, alignment: 'right' });
    expect(cell(right.container, 0).style.textAlign).toBe('right');
    cleanup();
    const centre = draw({ pv: 'ca://W', rows: 1, columns: 1, alignment: 'center' });
    expect(cell(centre.container, 0).style.textAlign).toBe('center');
  });

  it('stretches the columns over the box; columnWidth does not change the drawn width', () => {
    // caWaveTable's header is QHeaderView::Stretch (cawavetable.cpp:95), so
    // columnSize, the default section size (cawavetable.cpp:621-627), is not
    // the width the columns are drawn at.
    pvs['ca://W'] = wave([1, 2]);
    const widths = (props: Record<string, unknown>) => {
      const { container } = draw(props, { width: 224, height: 100 });
      const cols = [...container.querySelectorAll<HTMLElement>('col')].map((c) => c.style.width);
      const table = container.querySelector<HTMLElement>('table')?.style.width;
      cleanup();
      return { cols, table };
    };
    const want = { cols: ['24px', '100px', '100px'], table: '224px' };
    expect(widths({ pv: 'ca://W', rows: 1, columns: 2 })).toEqual(want);
    expect(widths({ pv: 'ca://W', rows: 1, columns: 2, columnWidth: 150 })).toEqual(want);
    expect(widths({ pv: 'ca://W', rows: 1, columns: 2, columnWidth: 10 })).toEqual(want);
  });

  it('a one-row table fits its designed box: no column is wider than the box', () => {
    // MAIN w-369: rows 1, columns 1, columnWidth 80, a 721 x 46 box. Header
    // and row are 40 px, so caQtDM shows no scroll bar and the value reads.
    pvs['ca://W'] = wave([1]);
    const { container } = draw(
      { pv: 'ca://W', rows: 1, columns: 1, columnWidth: 80 },
      { width: 721, height: 46 }
    );
    const cols = [...container.querySelectorAll<HTMLElement>('col')].map((c) => c.style.width);
    expect(cols).toEqual(['24px', '697px']);
    expect(container.querySelector<HTMLElement>('table')?.style.width).toBe('721px');
  });

  it('a table taller than its box leaves the vertical bar its room', () => {
    // tests.ui w-418: one string column in a 291 x 101 box, more rows than fit.
    pvs['ca://W'] = wave(Array.from({ length: 6 }, (_, i) => i));
    const { container } = draw(
      { pv: 'ca://W', rows: 0, columns: 0, columnWidth: 10 },
      { width: 291, height: 101 }
    );
    const cols = [...container.querySelectorAll<HTMLElement>('col')].map((c) => c.style.width);
    expect(cols).toEqual(['24px', '252px']);
    expect(container.querySelector<HTMLElement>('table')?.style.width).toBe('276px');
  });

  it('draws its cell borders inside the table, so the table is no wider than its columns', () => {
    // Collapsed borders put half the outer border outside the table: a table
    // as wide as the viewport then overflows it by a pixel, which shows the
    // horizontal bar, which in a short box brings the vertical one and covers
    // the row (Chromium: scrollWidth 722 for a 721 px collapsed table).
    pvs['ca://W'] = wave([1]);
    const { container } = draw({ pv: 'ca://W', rows: 1, columns: 1 }, { width: 721, height: 46 });
    const table = container.querySelector<HTMLElement>('table');
    expect(table?.style.borderCollapse).toBe('separate');
    expect(table?.style.borderSpacing).toBe('0px');
  });

  it('scrolls a grid larger than its box, as Qt does', () => {
    pvs['ca://W'] = wave(Array.from({ length: 40 }, (_, i) => i));
    const { container } = draw({ pv: 'ca://W', rows: 20, columns: 2 }, { width: 200, height: 100 });
    expect(container.querySelector('[data-scroll-viewport]')).not.toBeNull();
    expect(container.querySelectorAll('tbody tr[data-row]')).toHaveLength(20);
  });
});

describe('alarm colouring', () => {
  it('without alarmSensitive the text keeps its colour', () => {
    pvs['ca://W'] = wave([1], { severity: AlarmSeverity.MAJOR });
    const { container } = draw({ pv: 'ca://W', rows: 1, columns: 1 });
    expect(cell(container, 0).style.color).toBe('');
    expect(cell(container, 0).dataset.alarm).toBeUndefined();
  });
  it('with alarmSensitive the cells take the channel severity', () => {
    pvs['ca://W'] = wave([1, 2], { severity: AlarmSeverity.MINOR });
    const { container } = draw({ pv: 'ca://W', rows: 1, columns: 2, alarmSensitive: true });
    expect(cell(container, 0).dataset.alarm).toBe('MINOR');
    expect(cell(container, 1).style.color).not.toBe('');
  });
  it('NC keeps the normal text colour', () => {
    const { container } = draw({ pv: 'ca://LOST', rows: 1, columns: 1, alarmSensitive: true });
    expect(cell(container, 0).dataset.alarm).toBe('DISCONNECTED');
    expect(cell(container, 0).style.color).toBe('');
  });
});

describe('disconnected and no data', () => {
  it('a channel that never connects draws its grid, labels and NC in every cell', () => {
    const { container } = draw({ pv: 'modbus://X', rows: 2, columns: 2, columnLabels: ['a', 'b'] });
    expect(cells(container)).toEqual(['NC', 'NC', 'NC', 'NC']);
    expect(
      [...container.querySelectorAll('th[data-col-header]')].map((h) => h.textContent)
    ).toEqual(['a', 'b']);
    expect(
      container.querySelector('[data-widget="waveform-table"]')?.getAttribute('data-state')
    ).toBe('not-connected');
  });
  it('a connected channel with no data draws ????', () => {
    pvs['ca://E'] = wave([]);
    const { container } = draw({ pv: 'ca://E', rows: 1, columns: 3 });
    expect(cells(container)).toEqual(['????', '????', '????']);
  });
});

describe('Copy Data as CSV', () => {
  it('fills the menu handle it is given with copyCsv', () => {
    pvs['ca://W'] = wave([1, 2, 3, 4]);
    const handle = createTableMenuHandle();
    draw({ pv: 'ca://W', rows: 2, columns: 2, menuHandle: handle });
    expect(handle.copyCsv()).toBe('1,2\n3,4');
    expect(handle.paste).toBeNull();
  });

  it('two tables fill their own handles', () => {
    pvs['ca://A'] = wave([1, 2]);
    pvs['ca://B'] = wave([7, 8]);
    const a = createTableMenuHandle();
    const b = createTableMenuHandle();
    draw({ pv: 'ca://A', rows: 1, columns: 2, menuHandle: a });
    draw({ pv: 'ca://B', rows: 1, columns: 2, menuHandle: b });
    expect(a.copyCsv()).toBe('1,2');
    expect(b.copyCsv()).toBe('7,8');
  });

  it('copyCsv follows the latest readback; unmounting empties it', () => {
    pvs['ca://W'] = wave([1, 2]);
    const handle = createTableMenuHandle();
    const { rerender, unmount } = draw({ pv: 'ca://W', rows: 1, columns: 2, menuHandle: handle });
    pvs['ca://W'] = wave([5, 6]);
    rerender(
      <Table
        id="t"
        type={'waveform-table' as WidgetRendererProps['type']}
        layout={{ x: 0, y: 0, width: 300, height: 200 } as WidgetRendererProps['layout']}
        props={
          { pv: 'ca://W', rows: 1, columns: 2, menuHandle: handle } as WidgetRendererProps['props']
        }
        isSelected={false}
        isEditing={false}
      />
    );
    expect(handle.copyCsv()).toBe('5,6');
    unmount();
    expect(handle.copyCsv()).toBe('');
  });

  it('a loc:// table offers Copy in its own context menu and copies the CSV', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    pvs['loc://T'] = wave([1, 2, 3, 4]);
    const { container, getByRole, queryByRole } = draw({ pv: 'loc://T', rows: 2, columns: 2 });
    const box = container.querySelector<HTMLElement>('[data-widget="waveform-table"]');
    if (!box) throw new Error('no table');
    fireEvent.contextMenu(box, { clientX: 10, clientY: 10 });
    const items = [...getByRole('menu').querySelectorAll('[role="menuitem"]')].map(
      (i) => i.textContent
    );
    expect(items).toEqual(['Copy Data as CSV']);
    await act(async () => {
      fireEvent.click(getByRole('menuitem'));
    });
    expect(writeText).toHaveBeenCalledWith('1,2\n3,4');
    expect(queryByRole('menu')).toBeNull();
  });

  it('the own menu closes on Escape', () => {
    pvs['loc://T'] = wave([1]);
    const { container, queryByRole } = draw({ pv: 'loc://T', rows: 1, columns: 1 });
    const box = container.querySelector<HTMLElement>('[data-widget="waveform-table"]');
    if (!box) throw new Error('no table');
    fireEvent.contextMenu(box);
    expect(queryByRole('menu')).not.toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(queryByRole('menu')).toBeNull();
  });

  it('a machine-channel table leaves the context menu to the PV menu', () => {
    pvs['ca://W'] = wave([1]);
    const { container, queryByRole } = draw({ pv: 'ca://W', rows: 1, columns: 1 });
    const box = container.querySelector<HTMLElement>('[data-widget="waveform-table"]');
    if (!box) throw new Error('no table');
    const notPrevented = fireEvent.contextMenu(box);
    expect(notPrevented).toBe(true);
    expect(queryByRole('menu')).toBeNull();
  });
});
