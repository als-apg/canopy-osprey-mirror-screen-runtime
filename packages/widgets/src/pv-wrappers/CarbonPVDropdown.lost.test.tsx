// A lost caQtDM caMenu (source look `disconnectedLook: 'white'`) is white on
// white: caQtDM calls SetColorsNotConnected on a lost menu
// (caqtdm_lib.cpp:5701-5703, 209-211), whose NOTCONNECTED colours are
// bg = fg = AL_WHITE in every colour mode (camenu.cpp:157-161). Its label
// item too. Connected, or without the look, the menu keeps its colours.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let connected = false;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected,
    value: connected ? 0 : undefined,
    displayValue: connected ? 'Off' : '',
    enumChoices: connected ? ['Off', 'On'] : undefined,
    severity: 0,
    precision: 0,
    put: vi.fn(),
  }),
}));

const { CarbonPVDropdown } = await import('./CarbonWidgets.js');
const Dropdown = CarbonPVDropdown as React.FC<WidgetRendererProps>;

beforeEach(() => {
  connected = false;
});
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

const KINDS = [{}, { customItems: ['A', 'B'] }, { labelItem: 'X' }];

describe('PVDropdown lost, caQtDM look', () => {
  it('is white on white, a label item too, whatever its stated colours', () => {
    for (const kind of KINDS) {
      const el = box({
        ...kind,
        disconnectedLook: 'white',
        foregroundColor: '#112233',
        backgroundColor: '#e6e6e6',
      });
      expect(el.style.getPropertyValue('--cds-field')).toBe('#ffffff');
      expect(el.style.getPropertyValue('--cds-field-hover')).toBe('#ffffff');
      expect(el.style.getPropertyValue('--cds-text-primary')).toBe('#ffffff');
      // Carbon draws a disabled field's text in --cds-text-disabled.
      expect(el.style.getPropertyValue('--cds-text-disabled')).toBe('#ffffff');
      expect(el.style.color).toBe('rgb(255, 255, 255)');
      cleanup();
    }
  });

  it('keeps its stated colours while connected', () => {
    connected = true;
    for (const kind of KINDS) {
      const el = box({
        ...kind,
        disconnectedLook: 'white',
        foregroundColor: '#112233',
        backgroundColor: '#e6e6e6',
      });
      expect(el.style.getPropertyValue('--cds-field')).toBe('#e6e6e6');
      expect(el.style.getPropertyValue('--cds-text-primary')).toBe('#112233');
      expect(el.style.getPropertyValue('--cds-text-disabled')).toBe('');
      cleanup();
    }
  });

  it('without the look keeps its colours while lost', () => {
    for (const kind of KINDS) {
      const el = box({ ...kind, foregroundColor: '#112233', backgroundColor: '#e6e6e6' });
      expect(el.style.getPropertyValue('--cds-field')).toBe('#e6e6e6');
      expect(el.style.getPropertyValue('--cds-text-disabled')).toBe('');
      cleanup();
    }
  });

  it('a menu with no channel is not lost', () => {
    const { container } = render(
      <Dropdown {...base} props={{ customItems: ['A'], disconnectedLook: 'white' }} />
    );
    const el = container.firstElementChild as HTMLElement;
    expect(el.style.getPropertyValue('--cds-field')).toBe('');
  });
});
