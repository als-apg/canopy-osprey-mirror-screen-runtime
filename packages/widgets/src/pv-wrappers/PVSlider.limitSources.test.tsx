// A slider whose ends name their source (minSource / maxSource, "channel" or
// "stated") takes each end from that source: a channel end from the channel's
// display limit when the channel states a range, else from the stated value.
// When an end stays missing, a source is absent, or min >= max, the slider
// spans exactly what it spans today.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let pvState: { value: number; lowerLimit?: number; upperLimit?: number };

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: true,
    value: pvState.value,
    displayValue: String(pvState.value),
    severity: 0,
    precision: 0,
    lowerLimit: pvState.lowerLimit,
    upperLimit: pvState.upperLimit,
    put: vi.fn(),
  }),
}));

const { CarbonPVSlider } = await import('./CarbonWidgets.js');
const Slider = CarbonPVSlider as React.FC<WidgetRendererProps>;

beforeEach(() => {
  pvState = { value: 5, lowerLimit: -10, upperLimit: 10 };
});
afterEach(cleanup);

function range(props: Record<string, unknown>): [string | null, string | null] {
  render(
    <Slider
      id="s"
      type="PVSlider"
      layout={{ x: 0, y: 0, width: 211, height: 53 }}
      props={{ pvName: 'loc://mySoft1', ...props }}
      isSelected={false}
      isEditing={false}
    />
  );
  const s = screen.getByRole('slider');
  return [s.getAttribute('aria-valuemin'), s.getAttribute('aria-valuemax')];
}

describe('PVSlider limit sources', () => {
  it('a channel low end and a stated high end span channel low to stated high', () => {
    expect(
      range({ minValue: 20, maxValue: 80, minSource: 'channel', maxSource: 'stated' })
    ).toEqual(['-10', '80']);
  });

  it('a stated low end and a channel high end span stated low to channel high', () => {
    expect(
      range({ minValue: -50, maxValue: 80, minSource: 'stated', maxSource: 'channel' })
    ).toEqual(['-50', '10']);
  });

  it('both ends from the channel span its display limits, over the stated values', () => {
    expect(
      range({ minValue: 20, maxValue: 80, minSource: 'channel', maxSource: 'channel' })
    ).toEqual(['-10', '10']);
  });

  it('a channel whose limits are equal states no range: its ends fall back to the stated values', () => {
    pvState = { value: 5, lowerLimit: 7, upperLimit: 7 };
    expect(range({ minValue: 1, maxValue: 9, minSource: 'channel', maxSource: 'channel' })).toEqual(
      ['1', '9']
    );
    cleanup();
    pvState = { value: 5, lowerLimit: 0, upperLimit: 0 };
    expect(
      range({ minValue: -3, maxValue: 30, minSource: 'channel', maxSource: 'stated' })
    ).toEqual(['-3', '30']);
  });

  it("min >= max gives today's range", () => {
    // stated 20 over channel 10 crosses; today's rule takes the authored 20..80.
    expect(
      range({ minValue: 20, maxValue: 80, minSource: 'stated', maxSource: 'channel' })
    ).toEqual(['20', '80']);
    cleanup();
    // channel -10 against stated -10 spans nothing; the authored 50..-10 spans
    // nothing either, so today's rule takes the channel's -10..10.
    expect(
      range({ minValue: 50, maxValue: -10, minSource: 'channel', maxSource: 'stated' })
    ).toEqual(['-10', '10']);
  });

  it("both sources absent gives today's range: the authored values first", () => {
    expect(range({ minValue: 20, maxValue: 80 })).toEqual(['20', '80']);
    cleanup();
    expect(range({})).toEqual(['-10', '10']);
  });

  it("one source absent gives today's range", () => {
    expect(range({ minValue: 20, maxValue: 80, minSource: 'channel' })).toEqual(['20', '80']);
    cleanup();
    expect(range({ minValue: 20, maxValue: 80, maxSource: 'channel' })).toEqual(['20', '80']);
  });

  it("an end the rule leaves missing gives today's range", () => {
    // stated low end with no stated min: today takes the channel's low end.
    expect(range({ maxValue: 80, minSource: 'stated', maxSource: 'stated' })).toEqual([
      '-10',
      '80',
    ]);
    cleanup();
    // channel ends over a channel with no range and nothing stated: 0..100.
    pvState = { value: 5, lowerLimit: 0, upperLimit: 0 };
    expect(range({ minSource: 'channel', maxSource: 'channel' })).toEqual(['0', '100']);
  });

  it("an unknown source name gives today's range", () => {
    expect(
      range({ minValue: 20, maxValue: 80, minSource: 'device', maxSource: 'channel' })
    ).toEqual(['20', '80']);
  });
});
