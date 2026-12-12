// A dropdown paints its field and text in the colours it is given; with none
// it keeps Carbon's own field, as before.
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
  layout: { x: 0, y: 0, width: 120, height: 24 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

function box(props: Record<string, unknown>): HTMLElement {
  const { container } = render(<Dropdown {...base} props={{ pvName: 'X:MODE', ...props }} />);
  return container.firstElementChild as HTMLElement;
}

describe('PVDropdown colour', () => {
  it('without colours sets no colour on its box, as before', () => {
    for (const props of [{}, { customItems: ['A', 'B'] }]) {
      const el = box(props);
      expect(el.style.color).toBe('');
      expect(el.style.getPropertyValue('--cds-field')).toBe('');
      expect(el.style.getPropertyValue('--cds-text-primary')).toBe('');
      expect(el.style.getPropertyValue('--canopy-dropdown-fill')).toBe('');
      cleanup();
    }
  });

  it('paints the field in backgroundColor and the text in foregroundColor', () => {
    for (const props of [{}, { customItems: ['A', 'B'] }]) {
      const el = box({ ...props, foregroundColor: '#112233', backgroundColor: '#c8c8c8' });
      expect(el.style.getPropertyValue('--cds-field')).toBe('#c8c8c8');
      expect(el.style.getPropertyValue('--cds-text-primary')).toBe('#112233');
      expect(el.style.color).toBe('rgb(17, 34, 51)');
      cleanup();
    }
  });

  it('keeps its background when read-only, where Carbon clears the field', () => {
    for (const props of [{}, { customItems: ['A', 'B'] }]) {
      const el = box({ ...props, enabled: false, backgroundColor: '#ff5500' });
      // styles.css paints a read-only field in this colour.
      expect(el.style.getPropertyValue('--canopy-dropdown-fill')).toBe('#ff5500');
      expect(el.querySelector('.cds--dropdown--readonly')).not.toBeNull();
      cleanup();
    }
  });
});
