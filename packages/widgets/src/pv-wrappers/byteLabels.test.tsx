// A byte indicator lays out its LEDs and bit labels as Phoebus's ByteMonitor does:
// equal cells along the row or column, square LEDs filling the cell, round ones a
// circle at its top-left corner, labels over a square LED or 4 px beside a round one.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

const livePV = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }));
vi.mock('@slaclab/canopy-react', () => ({
  usePV: () => ({
    address: '',
    connected: false,
    value: undefined,
    displayValue: '',
    severity: AlarmSeverity.NO_ALARM,
    units: '',
    put: vi.fn(),
    ...livePV.current,
  }),
}));

const { CarbonPVByteIndicator } = await import('./CarbonWidgets.js');

afterEach(() => {
  cleanup();
  livePV.current = null;
});

function draw(props: Record<string, unknown>, width: number, height: number) {
  const C = CarbonPVByteIndicator as React.FC<WidgetRendererProps>;
  const all = {
    id: 'w-1',
    layout: { x: 0, y: 0, width, height },
    props,
    isSelected: false,
    isEditing: false,
  } as unknown as WidgetRendererProps;
  const { container } = render(<C {...all} />);
  const leds = [...container.querySelectorAll<HTMLElement>('.carbon-pv-byte__led')];
  const labels = [...container.querySelectorAll<HTMLElement>('.carbon-pv-byte__label')];
  return { leds, labels };
}

const box = (el: HTMLElement) => [el.style.left, el.style.top, el.style.width, el.style.height];

describe('byte indicator layout', () => {
  it('a row of round LEDs: circles as wide as their cell, labels below reading upward', () => {
    const { leds, labels } = draw(
      { pvName: 'loc://b', numBits: 4, bigEndian: true, labels: ['b0', 'b1', 'b2', 'b3'] },
      80,
      60
    );
    expect(leds.map(box)).toEqual([
      ['0px', '0px', '20px', '20px'],
      ['20px', '0px', '20px', '20px'],
      ['40px', '0px', '20px', '20px'],
      ['60px', '0px', '20px', '20px'],
    ]);
    expect(leds[0].style.borderRadius).toBe('50%');
    // bigEndian: the highest bit first, so its label leads.
    expect(labels.map((l) => l.textContent)).toEqual(['b3', 'b2', 'b1', 'b0']);
    // Below the circle and the 4 px gap, 36 px long, turned to read bottom to top
    // and ending next to the LED.
    expect(box(labels[0])).toEqual(['0px', '60px', '36px', '20px']);
    expect(labels[0].style.transform).toBe('rotate(-90deg)');
    expect(labels[0].style.transformOrigin).toBe('0px 0px');
    expect(labels[0].style.textAlign).toBe('right');
  });

  it('a column of square LEDs: each fills its cell, its label centred on it', () => {
    const { leds, labels } = draw(
      {
        pvName: 'loc://b',
        numBits: 3,
        orientation: 'vertical',
        square: true,
        labels: ['A', 'B', 'C'],
      },
      60,
      90
    );
    expect(leds.map(box)).toEqual([
      ['0px', '0px', '60px', '30px'],
      ['0px', '30px', '60px', '30px'],
      ['0px', '60px', '60px', '30px'],
    ]);
    expect(leds[0].style.borderRadius).toBe('0px');
    // The start bit first.
    expect(labels.map((l) => l.textContent)).toEqual(['A', 'B', 'C']);
    expect(labels.map(box)).toEqual(leds.map(box));
    expect(labels[0].style.transform).toBe('');
    expect(labels[0].style.textAlign).toBe('center');
  });

  it('a row of square LEDs: the label reads upward over its LED', () => {
    const { labels } = draw(
      { pvName: 'loc://b', numBits: 2, square: true, labels: ['A', 'B'] },
      40,
      50
    );
    expect(box(labels[1])).toEqual(['20px', '50px', '50px', '20px']);
    expect(labels[1].style.transform).toBe('rotate(-90deg)');
  });

  it('a column of round LEDs: the label 4 px right of the circle', () => {
    const { leds, labels } = draw(
      { pvName: 'loc://b', numBits: 2, orientation: 'vertical', labels: ['A', 'B'] },
      100,
      40
    );
    expect(box(leds[1])).toEqual(['0px', '20px', '20px', '20px']);
    expect(box(labels[1])).toEqual(['24px', '20px', '76px', '20px']);
    expect(labels[1].style.textAlign).toBe('left');
  });

  it('a bit past the end of the labels has none', () => {
    const { leds, labels } = draw({ pvName: 'loc://b', numBits: 4, labels: ['A'] }, 80, 60);
    expect(leds).toHaveLength(4);
    expect(labels.map((l) => l.textContent)).toEqual(['A']);
    expect(labels[0].style.left).toBe('0px');
  });

  it('labels are drawn in the foreground colour and font, cut where they do not fit', () => {
    const { labels } = draw(
      {
        pvName: 'loc://b',
        numBits: 1,
        labels: ['Interlock'],
        foregroundColor: '#ff0000',
        fontSize: 10,
        fontWeight: 'bold',
      },
      20,
      60
    );
    expect(labels[0].style.color).toBe('rgb(255, 0, 0)');
    expect(labels[0].style.fontSize).toBe('10px');
    expect(labels[0].style.fontWeight).toBe('bold');
    expect(labels[0].style.whiteSpace).toBe('nowrap');
    expect(labels[0].style.overflow).toBe('hidden');
  });

  it('on a square LED, a label of similar brightness turns black on a bright LED, white on a dark one', () => {
    livePV.current = { connected: true, value: 0b01 };
    const { labels } = draw(
      {
        pvName: 'loc://b',
        numBits: 2,
        square: true,
        labels: ['on', 'off'],
        onColor: '#3cff3c',
        offColor: '#3c643c',
        foregroundColor: '#3c643c',
      },
      40,
      40
    );
    // The on LED is far brighter than the text: the text keeps its colour.
    expect(labels[0].style.color).toBe('rgb(60, 100, 60)');
    // The off LED matches the text: dark, so white.
    expect(labels[1].style.color).toBe('rgb(255, 255, 255)');

    livePV.current = { connected: true, value: 0b01 };
    cleanup();
    const bright = draw(
      {
        pvName: 'loc://b',
        numBits: 1,
        square: true,
        labels: ['on'],
        onColor: '#3cff3c',
        foregroundColor: '#ffffff',
      },
      20,
      40
    );
    expect(bright.labels[0].style.color).toBe('rgb(0, 0, 0)');
  });

  it('beside a round LED the label keeps its colour whatever the LED', () => {
    livePV.current = { connected: true, value: 0 };
    const { labels } = draw(
      {
        pvName: 'loc://b',
        numBits: 1,
        labels: ['x'],
        offColor: '#3c643c',
        foregroundColor: '#3c643c',
      },
      20,
      60
    );
    expect(labels[0].style.color).toBe('rgb(60, 100, 60)');
  });
});
