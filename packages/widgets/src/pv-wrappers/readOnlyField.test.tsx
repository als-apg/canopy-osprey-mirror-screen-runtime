// A text entry or spin box the screen disables (`enabled: false`) is drawn as
// Carbon draws a read-only field, not a disabled one: its value keeps the
// field's colours, the field drops Carbon's fill where the node states none,
// and it is out of the tab order, so the keyboard does not stop where nothing
// can be typed (a press on it is the renderer's, which gives the focus to
// nothing: enabled.test.tsx). It still says it is disabled and why.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, createEvent, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: true,
    value: 5,
    valueKind: 'scalar',
    displayValue: '5.00',
    units: '',
    precision: 2,
    lowerLimit: 0,
    upperLimit: 0,
    enumChoices: undefined,
    severity: 0,
    put: () => {
      throw new Error('a write must go through the gate');
    },
  }),
}));

const { CarbonPVTextInput, CarbonPVSpinbox } = await import('./CarbonWidgets.js');
const { DISABLED_REASON } = await import('../writeGate/inert.js');

afterEach(cleanup);

function field(
  Widget: React.FC<WidgetRendererProps>,
  props: Record<string, unknown>
): HTMLInputElement {
  const { container } = render(
    <Widget
      id="f"
      type="PVTextInput"
      layout={{ x: 0, y: 0, width: 100, height: 24 }}
      isSelected={false}
      isEditing={false}
      props={{ pvName: 'DEV:PV1', ...props }}
    />
  );
  return container.querySelector('input') as HTMLInputElement;
}

/** Whether a press on `el` keeps its default, the focus it would give. */
function pressFocuses(el: HTMLElement): boolean {
  const down = createEvent.mouseDown(el);
  fireEvent(el, down);
  return !down.defaultPrevented;
}

const WIDGETS = [
  ['text entry', CarbonPVTextInput],
  ['spin box', CarbonPVSpinbox],
] as const;

describe.each(WIDGETS)('a disabled %s', (_name, Widget) => {
  const W = Widget as React.FC<WidgetRendererProps>;

  it('is out of the tab order', () => {
    const el = field(W, { enabled: false });
    expect(el.tabIndex).toBe(-1);
    expect(el.readOnly).toBe(true);
    expect(el.getAttribute('aria-disabled')).toBe('true');
    expect(el.getAttribute('title')).toBe(DISABLED_REASON);
  });

  it('keeps a stated field colour and text colour', () => {
    const el = field(W, { enabled: false, foregroundColor: '#fd8008', backgroundColor: '#aaffff' });
    expect(el.style.color).toBe('rgb(253, 128, 8)');
    expect(el.style.backgroundColor).toBe('rgb(170, 255, 255)');
  });

  it('live, it takes the focus and is not read-only', () => {
    const el = field(W, {});
    expect(el.tabIndex).toBe(0);
    expect(pressFocuses(el)).toBe(true);
    expect(el.readOnly).toBe(false);
  });
});

it('a disabled spin box drops its fill where the node states none, as a Carbon read-only field', () => {
  expect(
    field(CarbonPVSpinbox as React.FC<WidgetRendererProps>, { enabled: false }).style
      .backgroundColor
  ).toBe('transparent');
  cleanup();
  expect(
    field(CarbonPVSpinbox as React.FC<WidgetRendererProps>, {}).style.backgroundColor
  ).not.toBe('transparent');
});
