// pv-table: caQtDM's caTable, a lost row's NC included.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

interface Channel {
  connected: boolean;
  value: unknown;
  displayValue: string;
  units: string;
  precision: number;
  severity: AlarmSeverity;
  enumChoices?: string[];
  valueKind?: string;
}

let pvs: Record<string, Channel> = {};
const asked: (string | undefined)[] = [];

const LOST: Channel = {
  connected: false,
  value: 0,
  displayValue: '',
  units: '',
  precision: 0,
  severity: AlarmSeverity.DISCONNECTED,
};

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (name?: string) => {
    asked.push(name);
    return { address: name ?? '', put: () => {}, ...(pvs[name ?? ''] ?? LOST) };
  },
}));

const { PVTable, rowPrecision } = await import('./PVTable.js');
const Table = PVTable as React.FC<WidgetRendererProps>;

function num(value: number, extra: Partial<Channel> = {}): Channel {
  return {
    connected: true,
    value,
    displayValue: String(value),
    units: 'mA',
    precision: 2,
    severity: AlarmSeverity.NO_ALARM,
    valueKind: 'scalar',
    ...extra,
  };
}

function draw(props: Record<string, unknown>) {
  return render(
    <Table
      id="t"
      type={'pv-table' as WidgetRendererProps['type']}
      layout={{ x: 0, y: 0, width: 300, height: 200 } as WidgetRendererProps['layout']}
      props={props as WidgetRendererProps['props']}
      isSelected={false}
      isEditing={false}
    />
  );
}

/** WCAG 2 contrast ratio of two `rgb(r, g, b)` colours. */
function contrast(a: string, b: string): number {
  const lum = (css: string): number => {
    const [r, g, bl] = (css.match(/\d+/g) ?? []).map((v) => {
      const c = Number(v) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

function cell(container: HTMLElement, row: number, which: 'name' | 'value' | 'units'): HTMLElement {
  const el = container.querySelector<HTMLElement>(`tr[data-row="${row}"] td[data-cell="${which}"]`);
  if (!el) throw new Error(`no ${which} cell in row ${row}`);
  return el;
}

beforeEach(() => {
  pvs = {};
  asked.length = 0;
});
afterEach(cleanup);

describe('pv-table layout', () => {
  it('draws one 20 px row per channel with numbered row and column headers', () => {
    pvs = { 'A:1': num(1.234), 'A:2': num(5) };
    const { container } = draw({ channels: ['A:1', 'A:2'] });
    expect(container.querySelector('[data-widget="pv-table"]')).not.toBeNull();
    const colHeads = [...container.querySelectorAll('thead th[scope="col"]')].map(
      (th) => th.textContent
    );
    expect(colHeads).toEqual(['1', '2', '3']);
    const rows = container.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect([...rows].map((r) => r.querySelector('th')?.textContent)).toEqual(['1', '2']);
    expect((rows[0] as HTMLElement).style.height).toBe('20px');
    // alternating row colours
    expect(cell(container, 0, 'name').style.background).not.toBe(
      cell(container, 1, 'name').style.background
    );
    expect(cell(container, 0, 'value').textContent).toBe('1.23');
    expect(cell(container, 0, 'units').textContent).toBe('mA');
  });

  it('shows a names entry in place of a loc:// channel, else the channel', () => {
    pvs = { 'loc://sv': num(1), 'B:1': num(2) };
    const { container } = draw({ channels: ['loc://sv', 'B:1'], names: ['sv'] });
    expect(cell(container, 0, 'name').textContent).toBe('sv');
    expect(cell(container, 1, 'name').textContent).toBe('B:1');
  });

  it('subscribes once per row channel', () => {
    pvs = { 'A:1': num(1), 'A:2': num(2), 'A:3': num(3) };
    draw({ channels: ['A:1', 'A:2', 'A:3'] });
    expect(new Set(asked)).toEqual(new Set(['A:1', 'A:2', 'A:3']));
  });

  it('aligns the name column left and the value and units columns right (catable.cpp:215-216)', () => {
    pvs = { A: num(1) };
    const { container } = draw({ channels: ['A'] });
    expect(cell(container, 0, 'name').style.textAlign).toBe('left');
    expect(cell(container, 0, 'value').style.textAlign).toBe('right');
    expect(cell(container, 0, 'units').style.textAlign).toBe('right');
  });

  it('keeps its columns at their widths and scrolls inside a narrower box', () => {
    const { container } = draw({ channels: ['A'], columnWidths: [150, 80] });
    const viewport = container.querySelector<HTMLElement>(
      '[data-widget="pv-table"] [data-scroll-viewport]'
    );
    // Qt's as-needed bars, drawn by the runtime (the browser's stay hidden).
    expect(viewport?.style.overflowX).toBe('auto');
    expect(viewport?.style.overflowY).toBe('auto');
    const table = container.querySelector('table');
    // row header 24 + 150 + 80 + 100: wider than the 300 px box, so it scrolls
    expect(table?.style.width).toBe('354px');
    expect(table?.style.minWidth).toBe('354px');
  });

  it('applies columnWidths to the name, value and units columns', () => {
    const { container } = draw({ channels: [], columnWidths: [150, 80] });
    const cols = [...container.querySelectorAll('col')].map((c) => (c as HTMLElement).style.width);
    expect(cols.slice(1)).toEqual(['150px', '80px', '100px']);
  });
});

describe('pv-table precision (catable.cpp:186-201)', () => {
  it('uses the channel precision by default and the User precision with precisionFromPV false', () => {
    pvs = { A: num(3.14159, { precision: 3 }) };
    const { container, unmount } = draw({ channels: ['A'] });
    expect(cell(container, 0, 'value').textContent).toBe('3.142');
    unmount();
    const r = draw({ channels: ['A'], precisionFromPV: false, precision: 1 });
    expect(cell(r.container, 0, 'value').textContent).toBe('3.1');
  });

  it('caps precision at 17 and writes a negative precision in exponential form', () => {
    expect(rowPrecision({ precisionFromPV: false, precision: 30 }, 2)).toBe(17);
    expect(rowPrecision({}, 25)).toBe(17);
    pvs = { A: num(1234.5) };
    const { container } = draw({ channels: ['A'], precisionFromPV: false, precision: -2 });
    expect(cell(container, 0, 'value').textContent).toBe('1.23e+03');
  });

  // The tables-clock-bitnames screen's caTable states no precision mode, so it is in caTable's
  // default Channel mode (catable.cpp:42, 186-197; caqtdm_lib.cpp:6622), and the soft row
  // `loc://fxsoft?type=float&init=2.5&precision=3` reads caQtDM's text 2.500.
  it("shows a soft channel's reported precision as caQtDM does (2.500)", () => {
    expect(rowPrecision({}, 3)).toBe(3);
    pvs = { 'loc://fxsoft': num(2.5, { precision: 3, displayValue: '2.500', units: '' }) };
    const { container } = draw({
      channels: ['FX:TABLE:VALUE', 'FX:TABLE:STATE', 'loc://fxsoft'],
      names: ['FX:TABLE:VALUE', 'FX:TABLE:STATE', 'fxsoft'],
      alarmSensitive: true,
      minValue: 0,
      maxValue: 10,
    });
    expect(cell(container, 2, 'value').textContent).toBe('2.500');
  });

  it('shows an enum row as its label and a string row as its text', () => {
    pvs = {
      E: num(1, { valueKind: 'enum', enumChoices: ['Off', 'On'], units: '' }),
      S: num(0, { valueKind: 'string', value: 'hello', units: '' }),
    };
    const { container } = draw({ channels: ['E', 'S'] });
    expect(cell(container, 0, 'value').textContent).toBe('On');
    expect(cell(container, 1, 'value').textContent).toBe('hello');
  });
});

describe('pv-table colours (catable.cpp:203-273)', () => {
  // caQtDM recolours the text (`setForeground`, catable.cpp:221-243); the
  // cell keeps the table's base or alternate-row colour.
  it('draws NO_ALARM green text on value and units in alarm mode', () => {
    // ND-87: the viewer's green one step darker, readable on both row colours.
    pvs = { A: num(1), B: num(1) };
    const { container } = draw({ channels: ['A', 'B'], alarmSensitive: true });
    for (const which of ['value', 'units'] as const) {
      const alternate = cell(container, 1, which);
      expect(alternate.style.color).toBe('rgb(25, 128, 56)');
      expect(contrast(alternate.style.color, alternate.style.background)).toBeGreaterThanOrEqual(
        4.5
      );
      const c = cell(container, 0, which);
      expect(c.dataset.alarm).toBe('NO_ALARM');
      expect(c.style.color).toBe('rgb(25, 128, 56)');
      expect(
        contrast(c.style.color, c.style.background || 'rgb(255, 255, 255)')
      ).toBeGreaterThanOrEqual(4.5);
      expect(c.style.background).toBe(cell(container, 0, 'name').style.background);
    }
    expect(cell(container, 0, 'name').dataset.alarm).toBeUndefined();
  });

  it('takes the channel severity under Channel limits', () => {
    pvs = { A: num(1, { severity: AlarmSeverity.MAJOR }) };
    const { container } = draw({ channels: ['A'], alarmSensitive: true });
    expect(cell(container, 0, 'value').dataset.alarm).toBe('MAJOR');
    expect(cell(container, 0, 'value').style.color).toBe('rgb(218, 30, 40)');
  });

  // ND-87: caQtDM's MINOR yellow, MAJOR red and INVALID white (catable.cpp:221-243)
  // cannot be read on the white or alternate row. The alarm stays on the text,
  // in shades that keep WCAG AA (4.5:1) on both row colours, as NO_ALARM's does.
  it('draws every alarm text in a shade readable on both row colours', () => {
    const want = {
      NO_ALARM: 'rgb(25, 128, 56)',
      MINOR: 'rgb(142, 106, 0)',
      MAJOR: 'rgb(218, 30, 40)',
      INVALID: 'rgb(138, 63, 252)',
    } as const;
    const severities = [
      ['NO_ALARM', AlarmSeverity.NO_ALARM],
      ['MINOR', AlarmSeverity.MINOR],
      ['MAJOR', AlarmSeverity.MAJOR],
      ['INVALID', AlarmSeverity.INVALID],
    ] as const;
    // Each severity on a white row (even) and an alternate row (odd).
    pvs = {};
    const channels: string[] = [];
    for (const [name, severity] of severities) {
      for (const n of [0, 1]) {
        pvs[`${name}${n}`] = num(1, { severity });
        channels.push(`${name}${n}`);
      }
    }
    const { container } = draw({ channels, alarmSensitive: true });
    severities.forEach(([alarm], i) => {
      for (const row of [2 * i, 2 * i + 1]) {
        for (const which of ['value', 'units'] as const) {
          const c = cell(container, row, which);
          expect(c.dataset.alarm).toBe(alarm);
          expect(c.style.color).toBe(want[alarm]);
          expect(
            contrast(c.style.color, c.style.background || 'rgb(255, 255, 255)')
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
    expect(cell(container, 0, 'value').style.background).not.toBe(
      cell(container, 1, 'value').style.background
    );
  });

  it('keeps the alternating row colour under a coloured cell', () => {
    pvs = {
      A: num(1, { severity: AlarmSeverity.MAJOR }),
      B: num(1, { severity: AlarmSeverity.MAJOR }),
    };
    const { container } = draw({ channels: ['A', 'B'], alarmSensitive: true });
    for (const row of [0, 1]) {
      for (const which of ['value', 'units'] as const) {
        const c = cell(container, row, which);
        expect(c.style.color).toBe('rgb(218, 30, 40)');
        expect(c.style.background).toBe(cell(container, row, 'name').style.background);
      }
    }
    expect(cell(container, 0, 'value').style.background).not.toBe(
      cell(container, 1, 'value').style.background
    );
  });

  it('draws a User-limit row out of range major (value and units) while its channel reports NO_ALARM', () => {
    pvs = { IN: num(0.5), OUT: num(7) };
    const { container } = draw({
      channels: ['IN', 'OUT'],
      alarmSensitive: true,
      minValue: 0,
      maxValue: 1,
    });
    expect(cell(container, 0, 'value').dataset.alarm).toBe('NO_ALARM');
    for (const which of ['value', 'units'] as const) {
      const c = cell(container, 1, which);
      expect(c.dataset.alarm).toBe('MAJOR');
      expect(c.style.color).toBe('rgb(218, 30, 40)');
    }
  });

  it('a User-limit row in range is NO_ALARM even when its channel reports MAJOR', () => {
    pvs = { A: num(0.5, { severity: AlarmSeverity.MAJOR }) };
    const { container } = draw({ channels: ['A'], alarmSensitive: true, minValue: 0, maxValue: 1 });
    expect(cell(container, 0, 'value').dataset.alarm).toBe('NO_ALARM');
  });

  it('colours an enum row by its severity under User limits', () => {
    pvs = {
      E: num(5, { valueKind: 'enum', enumChoices: [], value: 5, severity: AlarmSeverity.MINOR }),
    };
    pvs.E.enumChoices = ['a', 'b', 'c', 'd', 'e', 'f'];
    const { container } = draw({ channels: ['E'], alarmSensitive: true, minValue: 0, maxValue: 1 });
    expect(cell(container, 0, 'value').textContent).toBe('f');
    expect(cell(container, 0, 'value').dataset.alarm).toBe('MINOR');
    expect(cell(container, 0, 'units').dataset.alarm).toBe('MINOR');
  });

  it('colours nothing without alarmSensitive', () => {
    pvs = { A: num(7, { severity: AlarmSeverity.MAJOR }) };
    const { container } = draw({ channels: ['A'], minValue: 0, maxValue: 1 });
    for (const which of ['value', 'units'] as const) {
      const c = cell(container, 0, which);
      expect(c.dataset.alarm).toBeUndefined();
      expect(c.style.color).toBe('');
      expect(c.style.background).toBe(cell(container, 0, 'name').style.background);
    }
  });
});

describe('pv-table lost row (caqtdm_lib.cpp:6628-6629)', () => {
  it('shows NC in a lost row value and units cells, uncoloured outside alarm mode', () => {
    pvs = { A: num(1) };
    const { container } = draw({ channels: ['A', 'GONE'] });
    expect(cell(container, 0, 'value').textContent).toBe('1.00');
    expect(cell(container, 1, 'name').textContent).toBe('GONE');
    expect(cell(container, 1, 'value').textContent).toBe('NC');
    expect(cell(container, 1, 'units').textContent).toBe('NC');
    expect(cell(container, 1, 'value').dataset.alarm).toBeUndefined();
  });

  // caQtDM paints a lost row's NC white (catable.cpp:236-238), unreadable on
  // the white row; CANOPY keeps the table's normal text colour (a named
  // difference in the converter README).
  it('draws a lost row NC in the normal text colour in alarm mode', () => {
    const { container } = draw({ channels: ['GONE'], alarmSensitive: true });
    for (const which of ['value', 'units'] as const) {
      const c = cell(container, 0, which);
      expect(c.textContent).toBe('NC');
      expect(c.dataset.alarm).toBe('DISCONNECTED');
      expect(c.style.color).toBe(cell(container, 0, 'name').style.color);
      expect(c.style.background).toBe(cell(container, 0, 'name').style.background);
    }
  });
});
