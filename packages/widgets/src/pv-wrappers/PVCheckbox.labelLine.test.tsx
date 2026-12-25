// A caToggleButton is a QCheckBox: its text is one line, clipped to the
// widget (catogglebutton.cpp:177-185), and its box shows PartiallyChecked
// only from channel data (caqtdm_lib.cpp:7030-7062); with no value it stays
// as Qt builds it, unchecked.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let channel: { connected: boolean; value: number | undefined; timestamp: number };

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    severity: 0,
    displayValue: '',
    units: '',
    precision: 0,
    ...channel,
    put: () => {
      throw new Error('no write expected');
    },
  }),
}));

const { CarbonPVCheckbox } = await import('./CarbonWidgets.js');
const Box = CarbonPVCheckbox as React.FC<WidgetRendererProps>;

function draw(props: Record<string, unknown>) {
  const { container } = render(
    <Box
      id="c1"
      type="PVCheckbox"
      layout={{ x: 0, y: 0, width: 121, height: 22 }}
      props={{ label: 'trigger channel', ...props }}
      isEditing={false}
      isSelected={false}
    />
  );
  return container;
}

function labelOf(container: HTMLElement): HTMLElement {
  return Array.from(container.querySelectorAll('span'))
    .filter((s) => s.textContent === 'trigger channel')
    .at(-1) as HTMLElement;
}

afterEach(() => cleanup());

describe('pv-checkbox label', () => {
  it.each(['toggle', 'plain', undefined])(
    'stays on one line and is clipped to the widget (disconnectedStyle %s, lost)',
    (style) => {
      channel = { connected: false, value: undefined, timestamp: 0 };
      const c = draw({ pvName: 'TST:BIT', disconnectedStyle: style, onValue: 1, offValue: 0 });
      expect(labelOf(c).style.whiteSpace).toBe('nowrap');
      expect((c.firstElementChild as HTMLElement).style.overflow).toBe('hidden');
    }
  );

  it('stays on one line when connected', () => {
    channel = { connected: true, value: 0, timestamp: 1 };
    const c = draw({ pvName: 'TST:BIT', onValue: 1, offValue: 0 });
    expect(labelOf(c).style.whiteSpace).toBe('nowrap');
  });
});

describe('pv-checkbox three-state box without a value', () => {
  it('a box with no channel is unchecked, not partial', () => {
    channel = { connected: false, value: undefined, timestamp: 0 };
    const c = draw({ onValue: 1, offValue: 0, backgroundColor: '#ffffff' });
    const input = c.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(input.indeterminate).toBe(false);
    expect(input.checked).toBe(false);
  });

  it('a lost box in the plain look is not partial', () => {
    channel = { connected: false, value: undefined, timestamp: 0 };
    const c = draw({ pvName: 'TST:BIT', onValue: 1, offValue: 0, disconnectedStyle: 'plain' });
    const input = c.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(input.indeterminate).toBe(false);
  });

  it('a connected value that is neither on nor off is still partial', () => {
    channel = { connected: true, value: 7, timestamp: 1 };
    const c = draw({ pvName: 'TST:BIT', onValue: 1, offValue: 0 });
    const input = c.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(input.indeterminate).toBe(true);
  });
});
