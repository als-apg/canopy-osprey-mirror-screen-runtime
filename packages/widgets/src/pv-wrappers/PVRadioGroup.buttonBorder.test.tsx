// A pv-radio-group drawn as buttons draws `buttonBorderColor` on each button
// in place of the viewer's fixed button border (caQtDM's caChoice border
// colour); without it the fixed #8c8c8c border stays. The node outline is the
// renderer's: the group draws none.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: true,
    value: 0,
    enumChoices: undefined,
    severity: 0,
    put: vi.fn(),
  }),
}));

const { CarbonPVRadioGroup } = await import('./CarbonWidgets.js');
const Radio = CarbonPVRadioGroup as React.FC<WidgetRendererProps>;

afterEach(cleanup);

function buttons(props: Record<string, unknown>): HTMLElement[] {
  const { container } = render(
    <Radio
      id="r"
      type="PVRadioGroup"
      layout={{ x: 0, y: 0, width: 180, height: 24 }}
      isSelected={false}
      isEditing={false}
      props={{
        pvName: 'DEV:PV1',
        variant: 'buttons',
        itemsFromPV: false,
        items: ['A', 'B', 'C'],
        ...props,
      }}
    />
  );
  return [...container.querySelectorAll<HTMLElement>('button[role="radio"]')];
}

describe('PVRadioGroup buttonBorderColor', () => {
  it('draws the border colour on every button and no node outline', () => {
    const all = buttons({ buttonBorderColor: '#ff0000', outlineColor: '#00ff00' });
    expect(all).toHaveLength(3);
    for (const b of all) {
      expect(b.style.border).toBe('1px solid rgb(255, 0, 0)');
      expect(b.style.outline).toBe('');
    }
    const group = all[0]!.parentElement as HTMLElement;
    expect(group.style.outline).toBe('');
    expect(group.style.boxShadow).toBe('');
  });

  it('keeps the fixed border without buttonBorderColor', () => {
    for (const b of buttons({})) expect(b.style.border).toBe('1px solid rgb(140, 140, 140)');
  });
});
