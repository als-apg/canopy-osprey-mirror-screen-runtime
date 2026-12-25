// The widget side of caQtDM's source looks and per-class disconnected looks.
// - fieldFrame 'box': caTextEntry is a caLineEdit, a framed QLineEdit
//   (catextentry.h:38), not Carbon's underlined field.
// - disconnectedLook 'white': a disconnected caNumeric / caSpinbox goes white
//   on white, arrows included, its digits kept but invisible
//   (canumeric.cpp:96-118, caspinbox.cpp:98-120); caApplyNumeric's QFrame-
//   scoped sheet leaves its arrow and APPLY buttons as they were
//   (caapplynumeric.cpp:123,139-149).
// - pv-byte-led cellStyle 'sunken' (caBitnames) does nothing when its channel
//   goes (caqtdm_lib.cpp:6692-6693 "// todo"): last bits and colours stay.
//   caByte (glow / outlined) and a plain QCheckBox keep their own look.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

interface Channel {
  connected: boolean;
  value: number | undefined;
  precision: number;
  valueKind?: string;
  lowerLimit: number;
  upperLimit: number;
  timestamp?: number;
}

let channel: Channel;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    severity: 0,
    displayValue: '',
    units: '',
    ...channel,
    put: () => {
      throw new Error('no write expected');
    },
  }),
}));

const widgets = await import('./CarbonWidgets.js');
const Spin = widgets.CarbonPVSpinbox as React.FC<WidgetRendererProps>;
const Entry = widgets.CarbonPVTextInput as React.FC<WidgetRendererProps>;
const Byte = widgets.CarbonPVByteIndicator as React.FC<WidgetRendererProps>;
const Check = widgets.CarbonPVCheckbox as React.FC<WidgetRendererProps>;

beforeEach(() => {
  channel = {
    connected: true,
    value: 12.34,
    precision: 2,
    valueKind: 'scalar',
    lowerLimit: -100000,
    upperLimit: 100000,
    timestamp: 1,
  };
});
afterEach(cleanup);

function element(
  Widget: React.FC<WidgetRendererProps>,
  props: Record<string, unknown>,
  width = 160,
  height = 40
) {
  return (
    <Widget
      id="w"
      type={'x' as WidgetRendererProps['type']}
      layout={{ x: 0, y: 0, width, height } as WidgetRendererProps['layout']}
      props={{ pvName: 'DEV:X', ...props } as never}
      isSelected={false}
      isEditing={false}
    />
  );
}

/** Draw connected, then lose the channel: the disconnected drawing after a value. */
function connectedThenLost(Widget: React.FC<WidgetRendererProps>, props: Record<string, unknown>) {
  const r = render(element(Widget, props));
  channel = { ...channel, connected: false, value: undefined };
  r.rerender(element(Widget, props));
  return r;
}

describe('a framed text entry (fieldFrame box)', () => {
  it('draws a frame on every side of the field', () => {
    const { container } = render(element(Entry, { fieldFrame: 'box' }));
    const input = container.querySelector('input') as HTMLInputElement;
    expect(input.style.borderTopStyle || input.style.border).toMatch(/solid/);
    expect(input.style.borderTopWidth).toBe('1px');
    expect(input.style.borderLeftWidth).toBe('1px');
    expect(input.style.borderRightWidth).toBe('1px');
    expect(input.style.borderBottomWidth).toBe('1px');
  });

  it('without the look keeps Carbon underlined field (no inline border)', () => {
    const { container } = render(element(Entry, {}));
    const input = container.querySelector('input') as HTMLInputElement;
    expect(input.style.borderTopWidth).toBe('');
    expect(input.style.border).toBe('');
  });
});

describe('a disconnected digit wheel (disconnectedLook white)', () => {
  const WHEEL = { digitStepping: 'per-digit', integerDigits: 3, decimalDigits: 2 };

  it('keeps its last digits, sign and point', () => {
    const r = connectedThenLost(Spin, { ...WHEEL, disconnectedLook: 'white' });
    // A blank leading digit (enumeric.cpp:578-582) reads as Qt's " ".
    const digits = [...r.container.querySelectorAll('[data-digit]')].map(
      (d) => d.textContent || ' '
    );
    expect(digits.join('')).toBe(' 1234');
    expect(r.container.querySelector('[data-point]')?.textContent).toBe('.');
    expect(r.container.querySelector('[data-sign]')?.textContent).toBe('+');
  });

  it('draws white on white, its arrow buttons too', () => {
    const r = connectedThenLost(Spin, { ...WHEEL, disconnectedLook: 'white' });
    const wheel = r.container.querySelector('.carbon-pv-digit-wheel') as HTMLElement;
    expect(wheel.style.backgroundColor).toBe('rgb(255, 255, 255)');
    const digit = r.container.querySelector('[data-digit="0"]') as HTMLElement;
    expect(digit.style.color).toBe('rgb(255, 255, 255)');
    const up = r.getByRole('button', { name: 'Increase digit 1' });
    expect(up.style.backgroundColor).toBe('rgb(255, 255, 255)');
    expect(up.style.color).toBe('rgb(255, 255, 255)');
    expect((up as HTMLButtonElement).disabled).toBe(true);
  });

  it('a selected-digit wheel whitens its two arrows', () => {
    const r = connectedThenLost(Spin, {
      ...WHEEL,
      digitStepping: 'selected-digit',
      disconnectedLook: 'white',
    });
    const up = r.getByRole('button', { name: 'Increase' });
    expect(up.style.backgroundColor).toBe('rgb(255, 255, 255)');
  });

  it('an apply wheel keeps its arrow and APPLY buttons as they were', () => {
    const r = connectedThenLost(Spin, { ...WHEEL, writeOn: 'apply', disconnectedLook: 'white' });
    const wheel = r.container.querySelector('.carbon-pv-digit-wheel') as HTMLElement;
    expect(wheel.style.backgroundColor).toBe('rgb(255, 255, 255)');
    const digit = r.container.querySelector('[data-digit="0"]') as HTMLElement;
    expect(digit.style.color).toBe('rgb(255, 255, 255)');
    // Its leading zero is blank (enumeric.cpp:578-582).
    expect(digit.textContent).toBe('');
    const up = r.getByRole('button', { name: 'Increase digit 1' });
    expect(up.style.backgroundColor).not.toBe('rgb(255, 255, 255)');
    const applyBtn = r.getByRole('button', { name: 'APPLY' });
    expect(applyBtn.style.backgroundColor).not.toBe('rgb(255, 255, 255)');
  });

  it('back on its channel it shows the readback in its own colours', () => {
    const props = { ...WHEEL, disconnectedLook: 'white', foregroundColor: '#ff0000' };
    const r = connectedThenLost(Spin, props);
    channel = { ...channel, connected: true, value: 5 };
    r.rerender(element(Spin, props));
    // Blank leading digits (enumeric.cpp:578-582) read as Qt's " ".
    const digits = [...r.container.querySelectorAll('[data-digit]')].map(
      (d) => d.textContent || ' '
    );
    expect(digits.join('')).toBe('  500');
    const digit = r.container.querySelector('[data-digit="0"]') as HTMLElement;
    expect(digit.style.color).toBe('rgb(255, 0, 0)');
  });

  it('without the look a disconnected wheel is blank and not white', () => {
    const r = connectedThenLost(Spin, WHEEL);
    const digits = [...r.container.querySelectorAll('[data-digit]')].map((d) => d.textContent);
    expect(digits.join('')).toBe('');
    const wheel = r.container.querySelector('.carbon-pv-digit-wheel') as HTMLElement;
    expect(wheel.style.backgroundColor).not.toBe('rgb(255, 255, 255)');
  });
});

describe('a disconnected byte indicator', () => {
  const BYTE = { numBits: 4, onColor: '#00ff00', offColor: '#ff0000', square: true };

  it("caBitnames (sunken) keeps its last bits' colours", () => {
    channel = { ...channel, value: 5 };
    const r = connectedThenLost(Byte, {
      ...BYTE,
      cellStyle: 'sunken',
      labels: ['a', 'b', 'c', 'd'],
    });
    const leds = [...r.container.querySelectorAll('.carbon-pv-byte__led')] as HTMLElement[];
    expect(leds.map((l) => l.style.backgroundColor)).toEqual([
      'rgb(0, 255, 0)',
      'rgb(255, 0, 0)',
      'rgb(0, 255, 0)',
      'rgb(255, 0, 0)',
    ]);
    expect(leds[0].style.borderTopColor || leds[0].style.borderColor).toContain('128');
    const label = r.getByText('a');
    expect(label.textContent).toBe('a');
  });

  for (const cellStyle of [undefined, 'glow', 'outlined']) {
    it(`caByte (${String(cellStyle)}) keeps its own no-state outlines`, () => {
      channel = { ...channel, value: 5 };
      const r = connectedThenLost(Byte, { ...BYTE, ...(cellStyle ? { cellStyle } : {}) });
      const leds = [...r.container.querySelectorAll('.carbon-pv-byte__led')] as HTMLElement[];
      for (const led of leds) expect(led.style.backgroundColor).toBe('transparent');
      const root = r.container.querySelector('.carbon-pv-byte') as HTMLElement;
      expect(root.getAttribute('data-pv-nostate')).toBe('true');
    });
  }

  it('a sunken indicator that never connected draws its bits off', () => {
    channel = { ...channel, connected: false, value: undefined };
    const r = render(element(Byte, { ...BYTE, cellStyle: 'sunken' }));
    const leds = [...r.container.querySelectorAll('.carbon-pv-byte__led')] as HTMLElement[];
    for (const led of leds) expect(led.style.backgroundColor).toBe('rgb(255, 0, 0)');
  });
});

describe('a disconnected plain QCheckBox', () => {
  it('keeps its own look: no white-on-white toggle look', () => {
    channel = { ...channel, value: 1 };
    const r = connectedThenLost(Check, { label: 'Enable' });
    const white = [...r.container.querySelectorAll('*')].filter(
      (e) => (e as HTMLElement).style?.backgroundColor === 'rgb(255, 255, 255)'
    );
    expect(white).toHaveLength(0);
  });
});
