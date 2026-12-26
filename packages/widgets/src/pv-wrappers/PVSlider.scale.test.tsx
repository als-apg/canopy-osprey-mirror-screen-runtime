// pv-slider `scalePosition`, `valueColor` and the value text's format:
// caSlider's QwtSlider scale (caslider.cpp:337-418, 735-783) beside the
// trough, leading (below / right) or trailing (above / left); ticks from
// Qwt's linear engine with the range ends (thermoTicks), C %g labels, only
// the two end labels beside a value text; the value text in `valueColor`
// in caSlider's value rect (caslider.cpp:824-890). Along, QwtSlider's
// layout (qwt_slider.cpp:743-803): the scale stands in by the border
// distance or half caSlider's handle, the drawn trough reaches half a handle
// past the end ticks, and the slider element is the scale's length, so the
// pointer maps along the scale as Qwt's scrolledTo does; the 7 px drag zone
// and the step are the audited ones.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService } from '../writeGate/types.js';

let channel: Record<string, unknown>;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    severity: 0,
    displayValue: '',
    units: '',
    precision: 0,
    ...channel,
    put: () => {
      throw new Error('a write must go through the gate');
    },
  }),
}));

const { CarbonPVSlider, sliderScaleLayout, sliderValueFont, sliderValueRect } =
  await import('./CarbonWidgets.js');

const { WriteGate } = await import('../writeGate/WriteGate.js');
const Slider = CarbonPVSlider as React.FC<WidgetRendererProps>;

let runs: unknown[] = [];
const gate: WriteGateService = {
  confirmWrites: () => false,
  controlLimits: () => ({ low: -1000, high: 1000 }),
  run: async (writes) => {
    for (const w of writes) runs.push(w.value);
    return writes.map(() => ({
      outcome: 'confirmed' as const,
      row: 'confirmed' as const,
      code: null,
      status: null,
      detail: '',
      coalesced: false,
    }));
  },
};

beforeEach(() => {
  runs = [];
  channel = {
    connected: true,
    value: 50,
    timestamp: 1,
    valueKind: 'scalar',
    lowerLimit: 0,
    upperLimit: 100,
  };
});
afterEach(() => {
  cleanup();
  LAYOUT = { width: 200, height: 50 };
});

let LAYOUT = { width: 200, height: 50 };
// The trough box of a 200 x 50 slider with a scale: 200 long, 2/5 of 50 less 2 across.
const RECT = { left: 0, top: 0, width: 200, height: 18 } as DOMRect;

function show(props: Record<string, unknown>) {
  const { container } = render(
    <WriteGate.Provider value={gate}>
      <Slider
        id="w"
        type="PVSlider"
        layout={{ x: 0, y: 0, width: LAYOUT.width, height: LAYOUT.height }}
        isSelected={false}
        isEditing={false}
        props={{ pvName: 'DEV:SL', increment: 1, ...props }}
      />
    </WriteGate.Provider>
  );
  return container.querySelector('.carbon-pv-slider') as HTMLElement;
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

/** A primary press at `at` px from the low end, and its release there. */
function press(at: number) {
  const el = screen.getByRole('slider');
  el.getBoundingClientRect = () => RECT;
  fireEvent.mouseDown(el, { button: 0, clientX: at, clientY: 10 });
  fireEvent.mouseUp(window, { button: 0, clientX: at, clientY: 10 });
}

const q = (root: HTMLElement, sel: string) => [...root.querySelectorAll(sel)] as HTMLElement[];

describe('the slider scale', () => {
  it('no scalePosition: no scale', () => {
    const root = show({ sliderLook: 'qwt' });
    expect(root.querySelector('.carbon-pv-slider__scale')).toBeNull();
  });

  it('trailing on a horizontal slider: the scale above the trough, Qwt ticks and %g labels', () => {
    const root = show({ sliderLook: 'qwt', scalePosition: 'trailing', minValue: 0, maxValue: 100 });
    const scale = root.querySelector('.carbon-pv-slider__scale') as HTMLElement;
    expect(scale.getAttribute('data-scale-position')).toBe('trailing');
    // Above: the scale comes before the trough box in the column.
    expect(root.style.flexDirection).toBe('column');
    expect(scale.nextElementSibling?.className).toBe('carbon-pv-slider__trough-box');
    expect((scale.nextElementSibling as HTMLElement).style.flex).toBe('0 0 18px');
    expect(q(scale, '.carbon-pv-slider__scale-label').map((l) => l.textContent)).toEqual([
      '0',
      '20',
      '40',
      '60',
      '80',
      '100',
    ]);
    const majors = q(scale, '.carbon-pv-slider__tick');
    expect(majors.map((t) => t.style.left)).toEqual(['0%', '20%', '40%', '60%', '80%', '100%']);
    // Against the trough (its bottom edge), 8 px long, pointing up.
    expect(majors[1]!.style.bottom).toBe('0px');
    expect(majors[1]!.style.height).toBe('8px');
    expect(q(scale, '.carbon-pv-slider__medium-tick')[0]!.style.height).toBe('6px');
    // Step 20 halves into one middle tick, Qwt's medium tick; no minor ones.
    expect(q(scale, '.carbon-pv-slider__medium-tick').map((t) => t.style.left)).toEqual([
      '10%',
      '30%',
      '50%',
      '70%',
      '90%',
    ]);
    expect(q(scale, '.carbon-pv-slider__minor-tick')).toHaveLength(0);
    const backbone = scale.querySelector('.carbon-pv-slider__backbone') as HTMLElement;
    expect(backbone.style.bottom).toBe('0px');
    expect(backbone.style.height).toBe('1px');
  });

  it('leading on a horizontal slider: below the trough, marks pointing down', () => {
    const root = show({ sliderLook: 'qwt', scalePosition: 'leading', minValue: 0, maxValue: 100 });
    const scale = root.querySelector('.carbon-pv-slider__scale') as HTMLElement;
    expect(scale.previousElementSibling?.className).toBe('carbon-pv-slider__trough-box');
    expect(q(scale, '.carbon-pv-slider__tick')[0]!.style.top).toBe('0px');
  });

  it('upright: trailing on the left, leading on the right, ticks from the bottom', () => {
    LAYOUT = { width: 50, height: 200 };
    const left = show({
      sliderLook: 'qwt',
      orientation: 'vertical',
      scalePosition: 'trailing',
      minValue: 0,
      maxValue: 10,
    });
    expect(left.style.flexDirection).toBe('row');
    const scale = left.querySelector('.carbon-pv-slider__scale') as HTMLElement;
    expect(scale.nextElementSibling?.className).toBe('carbon-pv-slider__trough-box');
    const majors = q(scale, '.carbon-pv-slider__tick');
    expect(majors[0]!.style.right).toBe('0px');
    expect(majors.map((t) => t.style.bottom)).toEqual(['0%', '20%', '40%', '60%', '80%', '100%']);
    cleanup();
    const right = show({
      sliderLook: 'qwt',
      orientation: 'vertical',
      scalePosition: 'leading',
      minValue: 0,
      maxValue: 10,
    });
    const rs = right.querySelector('.carbon-pv-slider__scale') as HTMLElement;
    expect(rs.previousElementSibling?.className).toBe('carbon-pv-slider__trough-box');
    expect(q(rs, '.carbon-pv-slider__tick')[0]!.style.left).toBe('0px');
  });

  it('range ends that are not steps are major ticks too', () => {
    const root = show({
      sliderLook: 'qwt',
      scalePosition: 'leading',
      minValue: -100,
      maxValue: 900,
    });
    const labels = q(root, '.carbon-pv-slider__scale-label').map((l) => l.textContent);
    expect(labels[0]).toBe('-100');
    expect(labels[labels.length - 1]).toBe('900');
  });

  it('with a value text only the two end labels', () => {
    const root = show({
      sliderLook: 'qwt',
      scalePosition: 'trailing',
      showValueLabel: true,
      minValue: 0,
      maxValue: 100,
    });
    expect(q(root, '.carbon-pv-slider__scale-label').map((l) => l.textContent)).toEqual([
      '0',
      '100',
    ]);
    // Every major tick is still drawn.
    expect(q(root, '.carbon-pv-slider__tick')).toHaveLength(6);
  });

  it('with a value text and the channel lost, still only the two end labels (tests w-788)', () => {
    // mySliderScaleDraw::drawLabel keys on scaleValueEnabled alone, not on
    // the connection (caslider.cpp:98-101).
    channel = { connected: false, value: undefined, timestamp: 0, valueKind: 'scalar' };
    const root = show({
      sliderLook: 'qwt',
      scalePosition: 'trailing',
      showValueLabel: true,
      minValue: 0,
      maxValue: 100,
      limitsFromPV: false,
    });
    expect(q(root, '.carbon-pv-slider__scale-label').map((l) => l.textContent)).toEqual([
      '0',
      '100',
    ]);
  });

  it("QwtSlider's layout along: scale ends at max(border distance, half caSlider's handle)", () => {
    // 0…10 at 240 x 60: label font 21 px, "10" 26 px wide, so d = 13; the
    // handle a tenth of 240 = 24, half 12 (caslider.cpp:781). The slider
    // rect stands in 13 − 12 = 1 px; the scale starts 13 px in and ends
    // 13 + 2 px from the right (qwt_slider.cpp:780-803).
    const h = sliderScaleLayout(0, 10, 60, 11, false, false, 240);
    expect([h.scaleLow, h.scaleHigh, h.troughOff]).toEqual([13, 15, 1]);
    // Upright 0…10 at 70 x 170: d = half the 26.4 px line, 14; handle 17,
    // half 8; the scale starts 14 px below the top (its high end) and ends
    // 14 + 1 + 2 px above the bottom.
    const v = sliderScaleLayout(0, 10, 70, 11, true, false, 170);
    expect([v.scaleLow, v.scaleHigh, v.troughOff]).toEqual([17, 14, 6]);
    // Small labels: the handle's half decides, the slider rect fills the box.
    const s = sliderScaleLayout(0, 1, 20, 8, false, false, 200);
    expect([s.scaleLow, s.scaleHigh, s.troughOff]).toEqual([10, 12, 0]);
    LAYOUT = { width: 240, height: 60 };
    const root = show({ sliderLook: 'qwt', scalePosition: 'leading', minValue: 0, maxValue: 10 });
    expect(root.style.padding).toBe('0px 15px 0px 13px');
    const labels = q(root, '.carbon-pv-slider__scale-label');
    expect(labels.map((l) => l.style.transform)).toEqual(Array(6).fill('translateX(-50%)'));
    // The drawn trough reaches past the slider element to the slider rect.
    const trough = root.querySelector('.carbon-pv-slider__trough') as HTMLElement | null;
    expect(trough!.style.left).toBe('-12px');
    expect(trough!.style.right).toBe('-14px');
  });

  it('where Qwt would overprint, an inner label overlapping a kept neighbour is left out', () => {
    // −50…50 upright in 170 px: Qwt's majors −40…40 by 20 plus the ends; −40
    // and 40 sit 14.5 px from the end labels against a 20.4 px line and go,
    // their ticks stay; the end labels always stay.
    const v = sliderScaleLayout(-50, 50, 70, 11, true, false, 170);
    expect(v.ticks.major).toEqual([-50, -40, -20, 0, 20, 40, 50]);
    expect(v.labelled).toEqual([-50, -20, 0, 20, 50]);
    // At 240 px along: "−40" (25.5 px) overlaps "−50" and goes; "40" (20 px)
    // clears "50" by 1 px and stays.
    expect(sliderScaleLayout(-50, 50, 60, 11, false, false, 240).labelled).toEqual([
      -50, -20, 0, 20, 40, 50,
    ]);
    // 0…10 does not overprint: every major labelled, as Qwt draws it.
    expect(sliderScaleLayout(0, 10, 70, 11, true, false, 170).labelled).toEqual([
      0, 2, 4, 6, 8, 10,
    ]);
    expect(sliderScaleLayout(0, 10, 60, 11, false, false, 240).labelled).toEqual([
      0, 2, 4, 6, 8, 10,
    ]);
  });

  it('labels never below 8 px (ND-64)', () => {
    LAYOUT = { width: 200, height: 14 };
    const scale = show({
      sliderLook: 'qwt',
      scalePosition: 'leading',
      minValue: 0,
      maxValue: 100,
    }).querySelector('.carbon-pv-slider__scale') as HTMLElement;
    expect(parseFloat(scale.style.fontSize)).toBeGreaterThanOrEqual(8);
  });
});

describe('the value text', () => {
  it('shrinks to fit its rect, never below 8 px; never clipped', () => {
    // w-005: "4.2E0" at the 22 px label font is wider than its 44 px rect.
    const f = sliderValueFont('4.2E0', 22, 44);
    expect(f).toBeLessThan(22);
    expect(f).toBeGreaterThanOrEqual(8);
    expect(sliderValueFont('1', 22, 44)).toBe(22);
    expect(sliderValueFont('-123456789.0', 22, 10)).toBe(8);
    LAYOUT = { width: 70, height: 170 };
    channel = { ...channel, value: 4.2 };
    const v = show({
      sliderLook: 'qwt',
      orientation: 'vertical',
      scalePosition: 'trailing',
      showValueLabel: true,
      format: 'exponential',
      precision: 1,
      precisionFromPV: false,
      minValue: 0,
      maxValue: 10,
    }).querySelector('.carbon-pv-slider > .carbon-pv-slider__value') as HTMLElement;
    expect(v.textContent).toBe('4.2E0');
    expect(parseFloat(v.style.fontSize)).toBe(f);
    expect(v.style.overflow).toBe('visible');
  });

  it("caSlider's value rect: pointSize + 5 high, in the label font, clipped", () => {
    const h = sliderScaleLayout(0, 100, 50, 11, false, true, 200);
    const line = Math.floor(h.fontSize / (96 / 72) + 5);
    expect(sliderValueRect(h, 200, 50, false, 'trailing')).toEqual({
      left: h.troughOff,
      top: 50 - 18 - 12 - line,
      width: 200 - 2 * h.troughOff,
      height: line,
    });
    expect(sliderValueRect(h, 200, 50, false, 'leading').top).toBe(18 + 12);
    const v = sliderScaleLayout(0, 100, 60, 11, true, true, 200);
    const vl = Math.floor(v.fontSize / (96 / 72) + 5);
    expect(sliderValueRect(v, 60, 200, true, 'trailing')).toEqual({
      left: 0,
      top: Math.trunc(100 - Math.floor(vl / 2)),
      width: 60 - 22,
      height: vl,
    });
    expect(sliderValueRect(v, 60, 200, true, 'leading')).toMatchObject({ left: 28, width: 32 });
  });

  it('in valueColor, else the foreground colour', () => {
    const v = show({
      sliderLook: 'qwt',
      showValueLabel: true,
      valueColor: '#0000ff',
      foregroundColor: '#ff0000',
    }).querySelector('.carbon-pv-slider__value') as HTMLElement;
    expect(v.style.color).toBe('rgb(0, 0, 255)');
    cleanup();
    const f = show({
      sliderLook: 'qwt',
      showValueLabel: true,
      foregroundColor: '#ff0000',
    }).querySelector('.carbon-pv-slider__value') as HTMLElement;
    expect(f.style.color).toBe('rgb(255, 0, 0)');
  });

  it('in the widget format and precision', () => {
    channel = { ...channel, value: 42.123 };
    const v = show({
      showValueLabel: true,
      format: 'decimal',
      precision: 1,
      precisionFromPV: false,
    }).querySelector('.carbon-pv-slider__value') as HTMLElement;
    expect(v.textContent).toBe('42.1');
  });

  it('precision from the channel with precisionFromPV', () => {
    channel = { ...channel, value: 42.123, precision: 2 };
    const v = show({
      showValueLabel: true,
      format: 'decimal',
      precision: 0,
      precisionFromPV: true,
    }).querySelector('.carbon-pv-slider__value') as HTMLElement;
    expect(v.textContent).toBe('42.12');
  });

  it('horizontal: in the value rect 12 px above or below the trough, centred, clipped', () => {
    const up = show({
      sliderLook: 'qwt',
      scalePosition: 'trailing',
      showValueLabel: true,
    }).querySelector('.carbon-pv-slider > .carbon-pv-slider__value') as HTMLElement;
    const r = sliderValueRect(
      sliderScaleLayout(0, 100, 50, 11, false, true, 200),
      200,
      50,
      false,
      'trailing'
    );
    expect(up.style.top).toBe(`${r.top}px`);
    expect(up.style.height).toBe(`${r.height}px`);
    expect(up.style.justifyContent).toBe('center');
    expect(up.style.overflow).toBe('visible');
    cleanup();
    const down = show({
      sliderLook: 'qwt',
      scalePosition: 'leading',
      showValueLabel: true,
    }).querySelector('.carbon-pv-slider > .carbon-pv-slider__value') as HTMLElement;
    expect(down.style.top).toBe('30px');
  });

  it('upright: mid-height in the scale strip, left-aligned; 6 px off the trough leading', () => {
    LAYOUT = { width: 60, height: 200 };
    const l = show({
      sliderLook: 'qwt',
      orientation: 'vertical',
      scalePosition: 'trailing',
      showValueLabel: true,
    }).querySelector('.carbon-pv-slider > .carbon-pv-slider__value') as HTMLElement;
    expect(l.style.left).toBe('0px');
    expect(l.style.width).toBe('38px');
    expect(l.style.textAlign).toBe('left');
    cleanup();
    const r = show({
      sliderLook: 'qwt',
      orientation: 'vertical',
      scalePosition: 'leading',
      showValueLabel: true,
    }).querySelector('.carbon-pv-slider > .carbon-pv-slider__value') as HTMLElement;
    expect(r.style.left).toBe('28px');
    expect(r.style.width).toBe('32px');
  });
});

describe('the scale is look only: the audited gestures', () => {
  it('the trough box and the scale fill the box along, stood in by the scale margin', () => {
    // styles.css centres .carbon-pv-slider's items and pads its sides 4 px; a
    // scaled slider stretches them and pads by the Qwt scale margin instead
    // (the browser check is caqtdm-slider-scale.e2e.ts).
    const root = show({ sliderLook: 'qwt', scalePosition: 'leading' });
    expect(root.style.alignItems).toBe('stretch');
    expect(root.style.boxSizing).toBe('border-box');
    expect(root.style.paddingTop).toBe('0px');
    expect(parseFloat(root.style.paddingLeft)).toBeGreaterThanOrEqual(7);
  });

  it('the slider element is the trough box, the whole length along', () => {
    const root = show({ sliderLook: 'qwt', scalePosition: 'trailing' });
    const el = screen.getByRole('slider');
    expect(root.querySelector('.carbon-pv-slider__trough-box')!.contains(el)).toBe(true);
    expect(root.querySelector('.carbon-pv-slider__scale')!.contains(el)).toBe(false);
  });

  it('a press on the handle zone (within 7 px of 50 %) writes nothing; one beyond steps once', async () => {
    show({ sliderLook: 'qwt', scalePosition: 'trailing' });
    press(106);
    await flush();
    expect(runs).toEqual([]);
    press(108);
    await flush();
    expect(runs).toEqual([51]);
  });

  it('a drag maps the pointer across the whole length: 161 of 200 px is 80.5', async () => {
    show({ sliderLook: 'qwt', scalePosition: 'leading' });
    const el = screen.getByRole('slider');
    el.getBoundingClientRect = () => RECT;
    fireEvent.mouseDown(el, { button: 0, clientX: 100, clientY: 9 });
    fireEvent.mouseMove(window, { clientX: 161, clientY: 9 });
    fireEvent.mouseUp(window, { button: 0, clientX: 161, clientY: 9 });
    await flush();
    expect(runs).toEqual([80.5]);
  });
});
