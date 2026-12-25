// A table whose writes are blocked carries the read-only frame, and its
// cell grid is laid out inside the frame: the renderer passes the frame's
// width, the table's scroll viewport starts inside it, so no row or bar is
// drawn under the frame, the columns stretch to the viewport's width, as
// caWaveTable's do (cawavetable.cpp:93-95), so none runs past it, and the
// header row gives up the height the frame takes, so the rows below it show
// as they do unframed (multisoftpv w-014, whose fifth row shows by half). An
// unframed table keeps the whole box.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { FRAMED_INSET_PROP } from '../shared/framedLabel.js';
import { QT_SCROLL_BAR } from '../shared/QtScrollViewport.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (name?: string) => ({
    address: name ?? '',
    put: () => {},
    connected: true,
    value: [0.02, 0.03, 1, 0.04, 0.05, 0.06],
    severity: AlarmSeverity.NO_ALARM,
  }),
}));

const { WaveformTable } = await import('./WaveformTable.js');
const Table = WaveformTable as React.FC<WidgetRendererProps>;

afterEach(cleanup);

function viewport(
  extra: Record<string, unknown>,
  { width, height }: { width: number; height: number } = { width: 174, height: 113 }
): HTMLElement {
  const { container } = render(
    <Table
      id="t"
      type={'waveform-table' as WidgetRendererProps['type']}
      layout={{ x: 0, y: 0, width, height } as WidgetRendererProps['layout']}
      props={{ pv: 'DEV:WF', ...extra } as WidgetRendererProps['props']}
      isSelected={false}
      isEditing={false}
    />
  );
  return container.querySelector<HTMLElement>('[data-scroll-viewport]')!;
}

const px = (v: string) => parseFloat(v);

/** The grid's columns, the row header's first, in px. */
const columnWidths = (vp: HTMLElement) =>
  [...vp.querySelectorAll('col')].map((c) => px(c.style.width));
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
/** The grid's height past the viewport's, in px: what a table scrolls down. */
const past = (vp: HTMLElement) =>
  sum([...vp.querySelectorAll('tr')].map((r) => px(r.style.height))) - px(vp.style.height);

describe('a waveform table under the read-only frame', () => {
  it('keeps its cell grid inside the frame', () => {
    const vp = viewport({ [FRAMED_INSET_PROP]: 2 });
    expect(vp.style.left).toBe('2px');
    expect(vp.style.top).toBe('2px');
    expect(px(vp.style.height)).toBeLessThanOrEqual(113 - 4);
    expect(px(vp.style.width)).toBeLessThanOrEqual(174 - 4);
  });

  it('unframed, fills its box', () => {
    const vp = viewport({});
    expect(vp.style.left).toBe('0px');
    expect(vp.style.top).toBe('0px');
  });

  // Each: the box, the grid's rows and columns (six elements), and whether it
  // is taller than its box, so a vertical bar takes its room.
  const boxes = [
    { width: 174, height: 113, rows: 6, columns: 1, bar: true },
    { width: 291, height: 101, rows: 2, columns: 3, bar: false },
    { width: 414, height: 75, rows: 1, columns: 6, bar: false },
    // The header and the row fill the box to the pixel.
    { width: 414, height: 40, rows: 1, columns: 6, bar: false },
  ];
  for (const { width, height, rows, columns, bar } of boxes) {
    for (const inset of [0, 2]) {
      it(`${width}x${height}, ${rows}x${columns}, inset ${inset}: the columns share the viewport's width, none past it`, () => {
        const framed = inset > 0 ? { [FRAMED_INSET_PROP]: inset } : {};
        const vp = viewport({ rows, columns, ...framed }, { width, height });
        const widths = columnWidths(vp);
        expect(widths).toHaveLength(columns + 1);
        expect(sum(widths)).toBe(width - 2 * inset - (bar ? QT_SCROLL_BAR : 0));
      });
    }

    it(`${width}x${height}, ${rows}x${columns}: framed, the grid scrolls down as far as unframed`, () => {
      const plain = past(viewport({ rows, columns }, { width, height }));
      const framed = past(viewport({ rows, columns, [FRAMED_INSET_PROP]: 2 }, { width, height }));
      expect(plain > 0).toBe(bar);
      expect(framed).toBe(plain);
    });
  }

  it('framed, every row keeps its height; the header row gives up what the frame takes', () => {
    const heights = (vp: HTMLElement) =>
      [...vp.querySelectorAll('tr')].map((r) => px(r.style.height));
    const plain = heights(viewport({ rows: 6, columns: 1 }));
    const framed = heights(viewport({ rows: 6, columns: 1, [FRAMED_INSET_PROP]: 2 }));
    expect(framed.slice(1)).toEqual(plain.slice(1));
    expect(framed[0]).toBe(plain[0]! - 4);
  });

  // Qt draws an item's text in the column's width less the grid line, 3 px in
  // from each side (qcommonstyle.cpp, viewItemDrawText).
  for (const inset of [0, 2]) {
    it(`inset ${inset}: a cell's text has the column's width less the line and 3 px a side`, () => {
      const framed = inset > 0 ? { [FRAMED_INSET_PROP]: inset } : {};
      const vp = viewport({ rows: 1, columns: 6, ...framed }, { width: 291, height: 101 });
      const widths = columnWidths(vp);
      for (const row of vp.querySelectorAll('tr'))
        [...row.children].forEach((cell, c) => {
          const s = (cell as HTMLElement).style;
          const taken = px(s.borderRightWidth) + px(s.paddingLeft) + px(s.paddingRight);
          expect(widths[c]! - taken, `column ${c}`).toBe(widths[c]! - 1 - 2 * 3);
        });
    });
  }

  // QHeaderView::Stretch (qheaderview.cpp, resizeSections): the width over the
  // column count, and the pixels left over one each to the first columns.
  for (const inset of [0, 2]) {
    it(`inset ${inset}: 1 to 12 columns fill the viewport to the pixel, the first ones a pixel wider`, () => {
      for (const width of [173, 174, 291, 411, 414, 661, 826, 827])
        for (let columns = 1; columns <= 12; columns++) {
          cleanup();
          const framed = inset > 0 ? { [FRAMED_INSET_PROP]: inset } : {};
          const vp = viewport({ rows: 1, columns, ...framed }, { width, height: 200 });
          const [rowHeader, ...cells] = columnWidths(vp);
          const what = `${width} px, ${columns} columns`;
          const room = width - 2 * inset;
          expect(rowHeader! + sum(cells), what).toBe(room);
          expect(px(vp.querySelector('table')!.style.width), what).toBe(room);
          const each = Math.floor((room - rowHeader!) / columns);
          const over = (room - rowHeader!) % columns;
          expect(cells, what).toEqual(cells.map((_, c) => (c < over ? each + 1 : each)));
        }
    });
  }
});
