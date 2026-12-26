// waveform-table with no channel: caQtDM monitors no empty channel
// (caqtdm_lib.cpp:3615-3640), so its cells stay empty; `NC` is written only
// when a named channel is not connected.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { initialGrid, tableView } from './waveformTableText.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (name?: string) => ({
    address: name ?? '',
    put: () => {},
    connected: false,
    value: undefined,
    severity: AlarmSeverity.DISCONNECTED,
  }),
}));

const { WaveformTable } = await import('./WaveformTable.js');
const Table = WaveformTable as React.FC<WidgetRendererProps>;

afterEach(cleanup);

function draw(props: Record<string, unknown>) {
  return render(
    <Table
      id="t"
      type={'waveform-table' as WidgetRendererProps['type']}
      layout={{ x: 0, y: 0, width: 120, height: 40 } as WidgetRendererProps['layout']}
      props={props as WidgetRendererProps['props']}
      isSelected={false}
      isEditing={false}
    />
  );
}

const texts = (c: HTMLElement) =>
  [...c.querySelectorAll<HTMLElement>('td[data-cell]')].map((td) => td.textContent ?? '');

describe('a waveform table with no channel', () => {
  it('draws its grid with empty cells, not NC', () => {
    const { container } = draw({ rows: 1, columns: 1, columnWidth: 80 });
    expect(texts(container)).toEqual(['']);
    expect(container.querySelector('[data-state]')?.getAttribute('data-state')).toBe('no-channel');
  });

  it('a named channel that is lost still shows NC', () => {
    const { container } = draw({ pv: 'X:WAVE', rows: 1, columns: 2 });
    expect(texts(container)).toEqual(['NC', 'NC']);
  });

  it('keeps the authored grid', () => {
    const v = tableView(
      { connected: false, value: undefined, absent: true },
      {},
      initialGrid(2, 3)
    );
    expect(v.state).toBe('no-channel');
    expect(v.texts).toEqual(['', '', '', '', '', '']);
  });
});
