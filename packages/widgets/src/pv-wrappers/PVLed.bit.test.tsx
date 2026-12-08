// An LED on one bit of a channel (`bit`) shows that bit; without `bit`, the
// whole value, as before.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let word = 0;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: !!address,
    value: word,
    displayValue: String(word),
    severity: 0,
    precision: 0,
    put: vi.fn(),
  }),
}));

const { CarbonPVLed } = await import('./CarbonWidgets.js');
const Led = CarbonPVLed as React.FC<WidgetRendererProps>;

afterEach(cleanup);

const base = {
  id: 'l-1',
  layout: { x: 0, y: 0, width: 20, height: 20 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

function color(props: Record<string, unknown>): string {
  const { container } = render(
    <Led {...base} props={{ pvName: 'W', onColor: '#00ff00', offColor: '#000000', ...props }} />
  );
  const shown = (container.querySelector('.carbon-pv-led') as HTMLElement).style.backgroundColor;
  cleanup();
  return shown;
}

describe('PVLed bit', () => {
  it('without a bit, a non-zero word is on, as before', () => {
    word = 4;
    expect(color({})).toBe('rgb(0, 255, 0)');
    word = 0;
    expect(color({})).toBe('rgb(0, 0, 0)');
  });

  it('on a bit, shows that bit of the word', () => {
    word = 4;
    expect(color({ bit: 2 })).toBe('rgb(0, 255, 0)');
    expect(color({ bit: 1 })).toBe('rgb(0, 0, 0)');
  });

  it('on a bit that is not valid, shows the whole value', () => {
    word = 2;
    expect(color({ bit: '${CH}' })).toBe('rgb(0, 255, 0)');
    word = 0;
    expect(color({ bit: '${CH}' })).toBe('rgb(0, 0, 0)');
  });
});
