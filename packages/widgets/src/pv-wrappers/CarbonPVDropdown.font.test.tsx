// A dropdown draws in its authored font and fits its field to its box; with no
// font size it draws at Phoebus's 14 px.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: true,
    value: 0,
    displayValue: 'Off',
    enumChoices: ['Off', 'On'],
    severity: 0,
    precision: 0,
    put: vi.fn(),
  }),
}));

const { CarbonPVDropdown } = await import('./CarbonWidgets.js');
const Dropdown = CarbonPVDropdown as React.FC<WidgetRendererProps>;

afterEach(cleanup);

const base = {
  id: 'd-1',
  layout: { x: 0, y: 0, width: 120, height: 20 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

function box(props: Record<string, unknown>): HTMLElement {
  const { container } = render(<Dropdown {...base} props={{ pvName: 'X:MODE', ...props }} />);
  return container.firstElementChild as HTMLElement;
}

const VARIANTS = [{}, { customItems: ['A', 'B'] }];

describe('PVDropdown font and box', () => {
  it('draws in the authored font size and family, in a box that fits its field', () => {
    for (const props of VARIANTS) {
      const el = box({ ...props, fontSize: 18, fontFamily: 'Liberation Sans' });
      expect(el.classList.contains('carbon-pv-dropdown')).toBe(true);
      expect(el.style.fontSize).toBe('18px');
      expect(el.style.fontFamily).toBe('Liberation Sans');
      expect(el.style.height).toBe('20px');
      cleanup();
    }
  });

  it('draws at 14 px without a font size', () => {
    for (const props of VARIANTS) {
      const el = box(props);
      expect(el.classList.contains('carbon-pv-dropdown')).toBe(true);
      expect(el.style.fontSize).toBe('14px');
      expect(el.style.fontFamily).toBe('');
      cleanup();
    }
  });
});
