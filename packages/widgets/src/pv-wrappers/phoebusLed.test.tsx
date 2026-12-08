// LEDs, byte monitors and state buttons drawn as Phoebus draws them: a node
// with `square` (an LED, a multi-state LED, a byte monitor) or `showLed` (a
// state button), and the menu arrow of a button whose click offers a menu.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { ledTextColor } from './phoebusLed.js';

const puts: Record<string, Array<number | string>> = {};
let pvState: Record<string, { value: number; enumChoices?: string[] }> = {};

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: !!address && address in pvState,
    value: address ? pvState[address]?.value : undefined,
    displayValue: address ? String(pvState[address]?.value ?? '') : '',
    enumChoices: address ? pvState[address]?.enumChoices : undefined,
    severity: 0,
    precision: 0,
    put: (v: number | string) => {
      if (address) (puts[address] ??= []).push(v);
    },
  }),
}));

// jsdom has no text layout: every character is 7 px wide here, and 9 px in bold.
vi.mock('../shared/textWidth.js', () => ({
  textWidth: (text: string, font: string) => text.length * (/bold/.test(font) ? 9 : 7),
}));

// Loaded after the mock above, as the other widget tests here load it.
const { CarbonPVLed, CarbonPVMultiStateLed, CarbonPVByteIndicator, CarbonPVButton } =
  await import('./CarbonWidgets.js');
const Led = CarbonPVLed as React.FC<WidgetRendererProps>;
const MultiLed = CarbonPVMultiStateLed as React.FC<WidgetRendererProps>;
const Bytes = CarbonPVByteIndicator as React.FC<WidgetRendererProps>;
const Button = CarbonPVButton as React.FC<WidgetRendererProps>;

afterEach(cleanup);
beforeEach(() => {
  for (const k of Object.keys(puts)) delete puts[k];
  pvState = {};
});

function at(width: number, height: number) {
  return {
    id: 'w-1',
    layout: { x: 0, y: 0, width, height },
    isSelected: false,
    isEditing: false,
  } as unknown as WidgetRendererProps;
}

describe('a Phoebus LED (square set)', () => {
  it('a square LED with a label shows the label and is not round', () => {
    pvState = { 'DEV:PV1': { value: 1 } };
    const { container, getByText } = render(
      <Led
        {...at(20, 20)}
        props={{
          pvName: 'DEV:PV1',
          square: true,
          onColor: '#ff0000',
          offColor: '#00ff00',
          onLabel: 'X',
          foregroundColor: '#000000',
          fontSize: 14,
        }}
      />
    );
    const led = container.querySelector('.carbon-pv-led') as HTMLElement;
    expect(led.dataset.ledShape).toBe('square');
    expect(led.style.borderRadius).not.toBe('50%');
    expect(led.style.backgroundColor).toBe('rgb(255, 0, 0)');
    // Black text on a dark red LED is turned white, as Phoebus does.
    const label = getByText('X');
    expect(label.style.color).toBe('rgb(255, 255, 255)');
    expect(label.style.fontSize).toBe('14px');
    expect(container.querySelectorAll('.carbon-pv-led *')).toHaveLength(1);
  });

  it('a round LED fills its box as an ellipse in its line colour, without a label when it has none', () => {
    pvState = { 'DEV:PV1': { value: 0 } };
    const { container } = render(
      <Led
        {...at(30, 16)}
        props={{
          pvName: 'DEV:PV1',
          square: false,
          onColor: '#00ff00',
          offColor: '#3c643c',
          lineColor: '#0000ff',
        }}
      />
    );
    const led = container.querySelector('.carbon-pv-led') as HTMLElement;
    expect(led.dataset.ledShape).toBe('round');
    expect([led.style.width, led.style.height, led.style.borderRadius]).toEqual([
      '30px',
      '16px',
      '50%',
    ]);
    expect(led.style.borderColor).toBe('rgb(0, 0, 255)');
    expect(led.textContent).toBe('');
  });

  it('takes its labels from the channel with labelsFromPV', () => {
    pvState = { 'DEV:PV1': { value: 1, enumChoices: ['Closed', 'Open'] } };
    const { container } = render(
      <Led
        {...at(40, 20)}
        props={{ pvName: 'DEV:PV1', square: true, labelsFromPV: true, onLabel: 'On' }}
      />
    );
    expect(container.textContent).toBe('Open');
  });

  it('turns no label colour that differs enough from the fill', () => {
    expect(ledTextColor('#000000', '#00ff00')).toBe('#000000');
    expect(ledTextColor('#000000', '#3c643c')).toBe('#ffffff');
    expect(ledTextColor('#ffffff', '#ffff00')).toBe('#000000');
    expect(ledTextColor('var(--text)', '#000000')).toBe('var(--text)');
  });
});

describe('a Phoebus multi-state LED (square set)', () => {
  it('wraps its label and turns it to stay readable on the fill', () => {
    pvState = { 'DEV:PV1': { value: 2 } };
    const { getByText } = render(
      <MultiLed
        {...at(60, 30)}
        props={{
          pvName: 'DEV:PV1',
          square: true,
          states: [{ value: 2, label: 'Two words', color: '#000080' }],
          foregroundColor: '#000000',
        }}
      />
    );
    const label = getByText('Two words');
    expect(label.style.whiteSpace).toBe('normal');
    expect(label.style.color).toBe('rgb(255, 255, 255)');
  });
});

describe('a Phoebus byte monitor (square set)', () => {
  it('lays square LEDs out in a column, the start bit first when not big-endian, with their labels', () => {
    // Bits 4..6 of 0b0100000: bit 5 on.
    pvState = { 'DEV:PV1': { value: 32 } };
    const { container } = render(
      <Bytes
        {...at(60, 30)}
        props={{
          pvName: 'DEV:PV1',
          square: true,
          orientation: 'vertical',
          numBits: 3,
          startBit: 4,
          bigEndian: false,
          onColor: '#00ff00',
          offColor: '#ff0000',
          labels: ['B4', 'B5', 'B6'],
        }}
      />
    );
    const leds = [...container.querySelectorAll<HTMLElement>('[data-led-shape="square"]')];
    expect(leds.map((l) => [l.style.top, l.style.width, l.style.height])).toEqual([
      ['0px', '60px', '10px'],
      ['10px', '60px', '10px'],
      ['20px', '60px', '10px'],
    ]);
    expect(leds.map((l) => l.style.backgroundColor)).toEqual([
      'rgb(255, 0, 0)',
      'rgb(0, 255, 0)',
      'rgb(255, 0, 0)',
    ]);
    const labels = [...container.querySelectorAll<HTMLElement>('.carbon-led-label')];
    expect(labels.map((l) => [l.textContent, l.style.top])).toEqual([
      ['B4', '0px'],
      ['B5', '10px'],
      ['B6', '20px'],
    ]);
  });

  it('draws round LEDs a cell wide in a row, the highest bit first when big-endian', () => {
    pvState = { 'DEV:PV1': { value: 1 } };
    const { container } = render(
      <Bytes
        {...at(80, 20)}
        props={{
          pvName: 'DEV:PV1',
          square: false,
          numBits: 4,
          bigEndian: true,
          onColor: '#00ff00',
          offColor: '#ff0000',
        }}
      />
    );
    const leds = [...container.querySelectorAll<HTMLElement>('[data-led-shape="round"]')];
    expect(leds.map((l) => [l.style.left, l.style.width, l.style.borderRadius])).toEqual([
      ['0px', '20px', '50%'],
      ['20px', '20px', '50%'],
      ['40px', '20px', '50%'],
      ['60px', '20px', '50%'],
    ]);
    expect(leds[3]!.style.backgroundColor).toBe('rgb(0, 255, 0)');
    expect(leds[0]!.style.backgroundColor).toBe('rgb(255, 0, 0)');
  });
});

describe('a state button with showLed', () => {
  const props = {
    controlPV: 'DEV:PV1',
    readbackPV: 'DEV:PV1',
    buttonType: 'toggle',
    showLed: true,
    onLabel: 'On',
    offLabel: 'Off',
    onColor: '#00ff00',
    offColor: '#ff0000',
    backgroundColor: '#d2d2d2',
    foregroundColor: '#000000',
  };

  it('shows the state colour on its LED and keeps the button face', () => {
    pvState = { 'DEV:PV1': { value: 1 } };
    const { container } = render(<Button {...at(70, 20)} props={props} />);
    const button = container.querySelector('button') as HTMLButtonElement;
    expect(button.style.backgroundColor).toBe('rgb(210, 210, 210)');
    const led = button.querySelector('[data-button-led]') as HTMLElement;
    expect(led.style.backgroundColor).toBe('rgb(0, 255, 0)');
    expect(led.style.borderRadius).toBe('50%');
    expect(button.textContent).toBe('On');
    // The write is the toggle's, as before.
    fireEvent.click(button);
    expect(puts['DEV:PV1']).toEqual([0]);
  });

  it('takes its labels from the channel with labelsFromPV', () => {
    pvState = { 'DEV:PV1': { value: 0, enumChoices: ['Closed', 'Open'] } };
    const { container } = render(
      <Button {...at(70, 20)} props={{ ...props, labelsFromPV: true }} />
    );
    expect(container.querySelector('button')!.textContent).toBe('Closed');
  });
});

describe('a button whose click offers a menu', () => {
  const two = [
    { type: 'write_pv', pvName: 'DEV:PV1', value: '1' },
    { type: 'write_pv', pvName: 'DEV:PV1', value: '0' },
  ];

  it('shows a down arrow when the label leaves room for it', () => {
    // "ALL__VV_": 56 px, on a 70 px button.
    const { container } = render(
      <Button {...at(70, 20)} props={{ label: 'ALL', actions: two, actionsAsMenu: true }} />
    );
    expect(container.querySelector('[data-menu-arrow]')).not.toBeNull();
  });

  it('hides it where the label leaves no room, as Phoebus does', () => {
    // "Pulsed Magnets__VV_": 133 px, on a 120 px button.
    const { container } = render(
      <Button
        {...at(120, 20)}
        props={{ label: 'Pulsed Magnets', actions: two, actionsAsMenu: true }}
      />
    );
    expect(container.querySelector('[data-menu-arrow]')).toBeNull();
  });

  it('measures the label in its bold, so a bold label that leaves no room hides the arrow', () => {
    // "ALL__VV_": 72 px in bold, on a 70 px button; 56 px in regular, which fits.
    const { container } = render(
      <Button
        {...at(70, 20)}
        props={{ label: 'ALL', actions: two, actionsAsMenu: true, fontBold: true }}
      />
    );
    expect(container.querySelector('[data-menu-arrow]')).toBeNull();
  });

  it('leaves the label where a button without the arrow has it', () => {
    const { container } = render(
      <>
        <Button {...at(70, 20)} props={{ label: 'ALL', actions: two, actionsAsMenu: true }} />
        <Button {...at(70, 20)} props={{ label: 'ALL', actions: two }} />
      </>
    );
    const [menu, plain] = [...container.querySelectorAll('button')];
    const box = (b: HTMLElement) =>
      [
        'width',
        'height',
        'padding',
        'padding-right',
        'display',
        'justify-content',
        'align-items',
        'gap',
      ]
        .map((k) => b.style.getPropertyValue(k))
        .join(';');
    const arrow = menu!.querySelector('[data-menu-arrow]') as HTMLElement;
    expect(arrow.style.position).toBe('absolute');
    expect(box(menu!)).toBe(box(plain!));
    expect(menu!.textContent).toBe(plain!.textContent);
  });

  it('shows none for a single action, or actions that run in order', () => {
    const { container } = render(
      <>
        <Button
          {...at(70, 20)}
          props={{ label: 'A', actions: two.slice(0, 1), actionsAsMenu: true }}
        />
        <Button {...at(70, 20)} props={{ label: 'B', actions: two }} />
      </>
    );
    expect(container.querySelector('[data-menu-arrow]')).toBeNull();
  });
});
