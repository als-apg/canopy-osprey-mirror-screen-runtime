// A drop-down with no channel shows its first item, as a channel-less
// QComboBox shows its current item (index 0 unless the .ui sets another, which
// the Screen IR cannot state), not an empty prompt. A drop-down with a channel
// shows the channel's value, or nothing while it has none: a lost drop-down
// must not look like an idle prompt.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: false,
    value: undefined,
    displayValue: '',
    severity: 0,
    precision: 0,
    put: vi.fn(),
  }),
}));

const { CarbonPVDropdown } = await import('./CarbonWidgets.js');
const Dropdown = CarbonPVDropdown as React.FC<WidgetRendererProps>;

afterEach(cleanup);

const base = {
  id: 'c-1',
  layout: { x: 0, y: 0, width: 120, height: 20 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

/** The text the closed field shows. */
function shown(props: Record<string, unknown>): string {
  const { container } = render(<Dropdown {...base} props={props} />);
  return container.querySelector('button')?.textContent ?? '';
}

const ITEMS = ['Mono', 'RGB1_CA', 'RGB2_CA'];

describe('a drop-down with no channel', () => {
  it('shows its first item, as Qt shows a combo box at index 0', () => {
    expect(shown({ customItems: ITEMS })).toContain('Mono');
  });

  it('reads no currentIndex: the Screen IR does not declare one', () => {
    expect(shown({ customItems: ITEMS, currentIndex: 1 })).toContain('Mono');
  });

  it('with a channel and no value yet, shows an empty field, not a prompt', () => {
    const text = shown({ pvName: 'X:MODE', customItems: ITEMS });
    expect(text).not.toContain('Select');
    expect(text).not.toContain('Mono');
  });
});
