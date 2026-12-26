// A launcher's label beside its icon is fitted to the room the icon leaves,
// and keeps that size. caQtDM's push button (EPushButton, FontScalingWidget)
// scales its font once for the text and the button's content rect; the label
// box here is shrink-wrapped, so a fit measured against that box would shrink
// it again on every resize it causes, down to the smallest font. The node is
// looks-slider-led-choice w-013: a Menu-stacked caRelatedDisplay with one entry,
// "Alarm table", 150 x 30, its font 23 px.
//
// jsdom has no layout: widths are the text length times half the font size,
// and the label box is as wide as its text, up to its max width.
import type React from 'react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { CarbonPVButton } = await import('./CarbonWidgets.js');
const Btn = CarbonPVButton as React.FC<WidgetRendererProps>;

const textWidth = (el: HTMLElement): number =>
  (el.textContent ?? '').length * (parseFloat(el.style.fontSize) || 0) * 0.5;

const observers: Array<() => void> = [];
const saved: Array<[string, PropertyDescriptor | undefined]> = [];

function stub(name: string, get: (this: HTMLElement) => number): void {
  saved.push([name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)]);
  Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get });
}

beforeEach(() => {
  stub('scrollWidth', function () {
    return textWidth(this);
  });
  stub('scrollHeight', function () {
    return (parseFloat(this.style.fontSize) || 0) * 1.2;
  });
  stub('clientWidth', function () {
    if (!this.hasAttribute('data-launcher-label')) return 0;
    const text = this.firstElementChild as HTMLElement | null;
    const max = parseFloat(this.style.maxWidth) || Infinity;
    return Math.min(text ? textWidth(text) : 0, max);
  });
  stub('clientHeight', function () {
    return this.hasAttribute('data-launcher-label') ? 40 : 0;
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        observers.push(cb);
      }
      observe(): void {}
      disconnect(): void {}
    }
  );
});

afterEach(() => {
  cleanup();
  for (const [name, d] of saved.splice(0)) {
    if (d) Object.defineProperty(HTMLElement.prototype, name, d);
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
  }
  observers.splice(0);
  vi.unstubAllGlobals();
});

/** looks-slider-led-choice w-013 as the runtime hands it to the button. */
const w013 = {
  label: 'Alarm table',
  fontSize: 23,
  foregroundColor: '#000000',
  backgroundColor: '#a0a0a4',
  showIcon: true,
  iconGlyph: 'fileopen',
  actions: [{ type: 'open_display', file: 'tables-alarm.screen.json', target: 'window' }],
};

describe('a launcher label beside its icon', () => {
  it('takes the largest font that fits the room and keeps it as its box resizes', () => {
    const { container } = render(
      <Btn
        id="w-013"
        type="PVButton"
        layout={{ x: 420, y: 130, width: 150, height: 30 }}
        isSelected={false}
        isEditing={false}
        props={w013}
      />
    );
    const label = container.querySelector('[data-launcher-label]') as HTMLElement;
    const text = label.firstElementChild as HTMLElement;
    // The icon is round(0.9 * 30) = 27 high and round(27 * 16/13 * 0.85) = 28
    // wide, 1 px in; the room is 150 - 1 - 28 - 4 - 2 = 115 px. "Alarm table"
    // is 126.5 px at 23 px and 110 px at 20 px, 115.5 px at 21 px.
    expect(label.style.maxWidth).toBe('115px');
    // Each resize the fit causes is seen again, as a ResizeObserver reports it.
    for (let i = 0; i < 20; i++) {
      act(() => {
        for (const cb of [...observers]) cb();
      });
    }
    expect(text.style.fontSize).toBe('20px');
  });

  it('keeps the authored font when the label fits beside the icon', () => {
    const { container } = render(
      <Btn
        id="w-013"
        type="PVButton"
        layout={{ x: 420, y: 130, width: 200, height: 30 }}
        isSelected={false}
        isEditing={false}
        props={w013}
      />
    );
    const text = container.querySelector('[data-launcher-label] > span') as HTMLElement;
    expect(text.style.fontSize).toBe('23px');
  });
});
