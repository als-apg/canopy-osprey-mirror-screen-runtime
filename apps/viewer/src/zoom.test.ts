import { describe, expect, it } from 'vitest';
import {
  FIT_WIDTH_MAX_SCALE,
  fitScale,
  fitWidthScale,
  formatPercent,
  stepZoom,
  ZOOM_LADDER,
} from './zoom.js';
import {
  MAX_SCALE,
  MIN_SCALE,
  WHEEL_ZOOM_RATE,
  anchorShift,
  clampScale,
  wheelScale,
} from './zoom.js';

describe('fitScale', () => {
  it('scales a wide panel down to the available width', () => {
    expect(fitScale(1200, 800, 2400, 800)).toBeCloseTo(0.5);
  });

  it('scales a tall panel down to the available height', () => {
    expect(fitScale(1000, 300, 500, 600)).toBeCloseTo(0.5);
  });

  it('takes the tighter of the two axes', () => {
    // width allows 0.8, height allows 0.4
    expect(fitScale(800, 400, 1000, 1000)).toBeCloseTo(0.4);
  });

  it('scales a panel smaller than the area up to fill it', () => {
    // width allows 5, height allows 10: the tighter axis wins
    expect(fitScale(2000, 2000, 400, 200)).toBeCloseTo(5);
  });

  it('magnifies a large panel in a larger tile, keeping the aspect ratio', () => {
    // 1600 x 920 authored in a 2368 x 1268 area: height allows ~1.378, width 1.48
    expect(fitScale(2368, 1268, 1600, 920)).toBeCloseTo(1268 / 920);
  });

  it('is exactly 1 when the panel fits exactly', () => {
    expect(fitScale(400, 200, 400, 200)).toBe(1);
  });

  it('falls back to 1 for an unmeasured area or a degenerate screen', () => {
    expect(fitScale(0, 0, 400, 200)).toBe(1);
    expect(fitScale(-5, 100, 400, 200)).toBe(1);
    expect(fitScale(800, 600, 0, 200)).toBe(1);
    expect(fitScale(Number.NaN, 600, 400, 200)).toBe(1);
  });
});

describe('fitWidthScale', () => {
  it('draws the panel as wide as the area, whatever its height', () => {
    expect(fitWidthScale(668, 600)).toBeCloseTo(668 / 600);
    expect(fitWidthScale(668, 1336)).toBeCloseTo(0.5);
  });

  it('never magnifies past the cap', () => {
    expect(FIT_WIDTH_MAX_SCALE).toBe(2);
    expect(fitWidthScale(2400, 300)).toBe(2);
    expect(fitWidthScale(600, 300)).toBe(2);
  });

  it('falls back to 1 for an unmeasured area or a degenerate screen', () => {
    expect(fitWidthScale(0, 400)).toBe(1);
    expect(fitWidthScale(-32, 400)).toBe(1);
    expect(fitWidthScale(800, 0)).toBe(1);
    expect(fitWidthScale(Number.NaN, 400)).toBe(1);
  });
});

describe('stepZoom', () => {
  it('is an ascending ladder that contains 100%', () => {
    expect([...ZOOM_LADDER].sort((a, b) => a - b)).toEqual([...ZOOM_LADDER]);
    expect(ZOOM_LADDER).toContain(1);
  });

  it('steps to the neighbouring rung from a rung', () => {
    expect(stepZoom(1, 1)).toBe(1.1);
    expect(stepZoom(1, -1)).toBe(0.9);
    expect(stepZoom(0.5, 1)).toBe(0.67);
  });

  it('steps from an off-ladder fit scale to the next rung in that direction', () => {
    expect(stepZoom(0.47, 1)).toBe(0.5);
    expect(stepZoom(0.47, -1)).toBe(0.33);
  });

  it('clamps at both ends of the ladder', () => {
    const min = ZOOM_LADDER[0]!;
    const max = ZOOM_LADDER[ZOOM_LADDER.length - 1]!;
    expect(stepZoom(max, 1)).toBe(max);
    expect(stepZoom(min, -1)).toBe(min);
    expect(stepZoom(0.01, -1)).toBe(min);
    expect(stepZoom(99, 1)).toBe(max);
  });

  it('treats float noise around a rung as that rung', () => {
    expect(stepZoom(0.3333333, 1)).toBe(0.5);
    expect(stepZoom(1.0000001, -1)).toBe(0.9);
  });
});

describe('formatPercent', () => {
  it('rounds to a whole percentage', () => {
    expect(formatPercent(1)).toBe('100%');
    expect(formatPercent(0.4666)).toBe('47%');
    expect(formatPercent(0.33)).toBe('33%');
  });
});

describe('zooming by wheel and pinch', () => {
  it('zooms in for a wheel up and out for a wheel down, continuously', () => {
    expect(wheelScale(1, -100)).toBeCloseTo(Math.exp(100 * WHEEL_ZOOM_RATE));
    expect(wheelScale(1, 100)).toBeCloseTo(Math.exp(-100 * WHEEL_ZOOM_RATE));
    // A pinch sends small deltas: a small change, off the ladder's rungs.
    expect(wheelScale(0.65, -3)).toBeCloseTo(0.65 * Math.exp(3 * WHEEL_ZOOM_RATE));
  });

  it('counts lines and pages in pixels', () => {
    expect(wheelScale(1, 1, 1)).toBeCloseTo(wheelScale(1, 16));
    expect(wheelScale(1, 1, 2)).toBeCloseTo(wheelScale(1, 400));
  });

  it('stays within the least and the greatest scale', () => {
    expect(wheelScale(MIN_SCALE, 1000)).toBe(MIN_SCALE);
    expect(wheelScale(MAX_SCALE, -1000)).toBe(MAX_SCALE);
    expect(clampScale(0.01)).toBe(MIN_SCALE);
    expect(clampScale(9)).toBe(MAX_SCALE);
    expect(clampScale(0.5)).toBe(0.5);
  });

  it('scrolls by what keeps the point under the pointer', () => {
    // The drawing starts 16 px in; the pointer, 216 px in, is over drawn x = 200 at 100%.
    // At 150% that point is 16 + 300 = 316 px in: scroll 100 px further.
    expect(anchorShift(16, 200, 1.5, 216)).toBe(100);
    // Zooming out to 50%: the point is at 116 px, 100 px back.
    expect(anchorShift(16, 200, 0.5, 216)).toBe(-100);
  });
});
