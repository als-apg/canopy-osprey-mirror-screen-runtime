// A converted Phoebus slider's scale: round ticks and labels over its limits,
// drawn under the track when `showScale` is set; with the Phoebus look, limits
// that are no range show 0 to 100 and the slider cannot be moved.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { PhoebusAlarmContext, RenderModeContext } from '../renderMode.js';
import type { AlarmPalette } from '../alarm.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: true,
    value: 30,
    displayValue: '30',
    severity: 0,
    precision: 0,
    put: vi.fn(),
  }),
}));

const { CarbonPVSlider, sliderScaleMarks } = await import('./CarbonWidgets.js');
const { phoebusSliderMetrics } = await import('./phoebusSlider.js');

afterEach(cleanup);

const PALETTE: AlarmPalette = {
  [AlarmSeverity.NO_ALARM]: null,
  [AlarmSeverity.MINOR]: '#ff8000',
  [AlarmSeverity.MAJOR]: '#ff0000',
  [AlarmSeverity.INVALID]: '#ff00ff',
  [AlarmSeverity.DISCONNECTED]: '#c800c8',
};

const base = {
  id: 's-scale',
  layout: { x: 0, y: 0, width: 280, height: 60 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

function slider(props: Record<string, unknown>, palette: AlarmPalette | null = PALETTE) {
  const Slider = CarbonPVSlider as React.FC<WidgetRendererProps>;
  return render(
    <RenderModeContext.Provider value="edm">
      <PhoebusAlarmContext.Provider value={palette}>
        <Slider {...base} props={{ pvName: 'DEV:SP', ...props }} />
      </PhoebusAlarmContext.Provider>
    </RenderModeContext.Provider>
  );
}

describe('sliderScaleMarks', () => {
  it('labels the nice step nearest 40 px from the lower limit, and the upper limit', () => {
    const { major } = sliderScaleMarks(0, 100, 280);
    expect(major.map((m) => m.label)).toEqual(['0', '20', '40', '60', '80', '100']);
    expect([major[0]!.pos, major[major.length - 1]!.pos]).toEqual([0, 280]);
  });

  it('counts from the lower limit and leaves out a label that would overlap the upper one', () => {
    // 40 / 140 of 30825 is 8807: a unit of 10000; 30000 would overlap 30825.
    expect(sliderScaleMarks(0, 30825, 140).major.map((m) => m.label)).toEqual([
      '0',
      '10000',
      '20000',
      '30825',
    ]);
    expect(sliderScaleMarks(-180, 180, 160).major.map((m) => m.label)).toEqual([
      '-180',
      '-80',
      '20',
      '120',
      '180',
    ]);
  });

  it('draws a minor tick per unit of increment between two major ones, nine at most', () => {
    expect(sliderScaleMarks(0, 100, 280).minor).toHaveLength(45);
    // A unit of 2: one minor tick between two major ones.
    expect(sliderScaleMarks(0, 10, 280).minor).toHaveLength(5);
  });

  it('draws nothing for limits that are no range', () => {
    expect(sliderScaleMarks(5, 5, 280)).toEqual({ major: [], minor: [] });
  });
});

describe('a slider with showScale', () => {
  it('draws its scale under the track', () => {
    const { container } = slider({ minValue: 0, maxValue: 100, showScale: true });
    const scale = container.querySelector('[data-slider-scale]') as HTMLElement;
    for (const label of ['0', '20', '60', '100']) expect(scale.textContent).toContain(label);
  });

  it('draws no scale without showScale', () => {
    const { container } = slider({ minValue: 0, maxValue: 100 });
    expect(container.querySelector('[data-slider-scale]')).toBeNull();
  });

  it('shows 0 to 100 for limits that are no range, and cannot be moved', () => {
    const { container } = slider({ minValue: 0, maxValue: 0, showScale: true });
    const thumb = container.querySelector('[role="slider"]') as HTMLElement;
    expect(thumb.getAttribute('aria-valuemax')).toBe('100');
    expect((container.querySelector('input') as HTMLInputElement).readOnly).toBe(true);
  });

  it('keeps limits that are no range outside the Phoebus presentation', () => {
    const { container } = slider({ minValue: 0, maxValue: 0 }, null);
    const thumb = container.querySelector('[role="slider"]') as HTMLElement;
    expect(thumb.getAttribute('aria-valuemax')).toBe('0');
  });
});

describe('a slider under the Phoebus look', () => {
  function phoebusSlider(props: Record<string, unknown>, width = 271, height = 68) {
    const Slider = CarbonPVSlider as React.FC<WidgetRendererProps>;
    return render(
      <RenderModeContext.Provider value="edm">
        <PhoebusAlarmContext.Provider value={PALETTE}>
          <Slider
            {...base}
            layout={{ x: 0, y: 0, width, height }}
            props={{ pvName: 'DEV:SP', ...props }}
          />
        </PhoebusAlarmContext.Provider>
      </RenderModeContext.Provider>
    ).container;
  }
  const part = (c: HTMLElement, name: string) =>
    c.querySelector(`[data-slider-${name}]`) as HTMLElement;

  it('sizes its thumb and track from its height and runs the track half a thumb in from each side', () => {
    // 68 px high: a thumb of 2 x 10.88 px and a track of 2 x 6.8 px, rounded up.
    expect(phoebusSliderMetrics(68)).toMatchObject({
      thumb: 22,
      track: 14,
      trackTop: 4,
      majorTick: 8,
    });
    // The sizes stop at their least: 7.6 px of thumb and 3.3 px of track padding.
    expect(phoebusSliderMetrics(30)).toMatchObject({ thumb: 16, track: 7 });
    const c = phoebusSlider({ minValue: 0, maxValue: 100 });
    expect(part(c, 'track').style.left).toBe('8px');
    expect(part(c, 'track').style.width).toBe('255px');
  });

  it('draws its thumb where the value is, over the track of the widget less a thumb', () => {
    const c = phoebusSlider({ minValue: 0, maxValue: 100 });
    // 30 of 0 to 100 over 271 - 22 px.
    expect(parseFloat(part(c, 'thumb').style.left)).toBeCloseTo(74.7, 5);
    // The Carbon slider over the track takes the pointer and the keys.
    const input = c.querySelector('.carbon-pv-slider__input') as HTMLElement;
    expect(input.style.width).toBe('249px');
    expect(input.querySelector('[role="slider"]')!.getAttribute('aria-valuenow')).toBe('30');
  });

  it('leaves a transparent slider unfilled and fills one that is not', () => {
    const clear = phoebusSlider({ backgroundColor: '#bbbbbb', transparent: true });
    expect((clear.firstElementChild as HTMLElement).style.backgroundColor).toBe('');
    cleanup();
    const filled = phoebusSlider({ backgroundColor: '#bbbbbb' });
    expect((filled.firstElementChild as HTMLElement).style.backgroundColor).toBe(
      'rgb(187, 187, 187)'
    );
  });

  it('draws its scale under the track, from the thumb centre at the lower limit', () => {
    const c = phoebusSlider({ minValue: 0, maxValue: 100, showScale: true, fontSize: 8 });
    const scale = part(c, 'scale');
    // 2 px under a 14 px track that starts 4 px down.
    expect(scale.style.top).toBe('20px');
    expect(scale.style.fontSize).toBe('8px');
    expect(scale.textContent).toBe('020406080');
  });

  it('is not dimmed again when the screen disables it: the renderer fades the node', () => {
    const c = phoebusSlider({ minValue: 0, maxValue: 100, enabled: false });
    // The unseen Carbon slider over the track is at opacity 0 in either case.
    const faded = Array.from(c.querySelectorAll<HTMLElement>('*')).filter(
      (el) => el.style.opacity !== '' && el.style.opacity !== '0'
    );
    expect(faded).toEqual([]);
  });
});

describe('sliderScaleMarks at the end of the axis', () => {
  it('leaves out the tick of a limit whose position comes out past the end, as the JavaFX axis does', () => {
    // 100 x (249 / 100) is a hair more than 249.
    expect(sliderScaleMarks(0, 100, 249, 8, 271).major.map((m) => m.label)).toEqual([
      '0',
      '20',
      '40',
      '60',
      '80',
    ]);
    expect(sliderScaleMarks(0, 30825, 178, 14, 194).major.map((m) => m.label)).toContain('30825');
  });
});
