// LEDs drawn as Phoebus draws them: a node with `square`.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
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

// Loaded after the mock above, as the other widget tests here load it.
const { CarbonPVLed } = await import('./CarbonWidgets.js');
const Led = CarbonPVLed as React.FC<WidgetRendererProps>;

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
