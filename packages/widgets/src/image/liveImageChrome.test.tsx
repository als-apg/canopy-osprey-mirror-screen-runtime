// live-image chrome: caCamera's zoom, readout and ROI marker rules
// (`cacamera.cpp:450-580, 806-830, 1005-1022`; `imagewidget.cpp:211-432`).
import { describe, expect, it } from 'vitest';
import {
  markerShapes,
  qRound,
  qtToInt,
  readMarkerValues,
  readoutText,
  roiMarker,
  roiType,
  zoomScale,
  zoomSliderFor,
  zoomText,
  type MarkerInput,
} from './liveImageChrome.js';

describe('zoom (cacamera.cpp:806-830, 1012)', () => {
  it('slider 52 is scale 1; each 13 steps doubles; capped at 32', () => {
    expect(zoomScale(52)).toBe(1);
    expect(zoomScale(65)).toBe(2);
    expect(zoomScale(39)).toBe(0.5);
    expect(zoomScale(120)).toBe(32);
    expect(zoomScale(0)).toBeCloseTo(Math.pow(2, -4), 10);
  });

  it('a fitted scale shows (int)(13 log2(scale) + 52), held in 0..120', () => {
    expect(zoomSliderFor(1)).toBe(52);
    expect(zoomSliderFor(2)).toBe(65);
    expect(zoomSliderFor(1.5)).toBe(Math.trunc(13 * Math.log2(1.5) + 52));
    expect(zoomSliderFor(1e-9)).toBe(0);
    expect(zoomSliderFor(1e9)).toBe(120);
    expect(zoomSliderFor(0)).toBe(0);
  });

  it('the scale label has three decimals', () => {
    expect(zoomText(1)).toBe('1.000');
    expect(zoomText(0.4567)).toBe('0.457');
  });
});

describe('level field text (QString::toInt)', () => {
  it('reads an integer, anything else is 0', () => {
    expect(qtToInt('120')).toBe(120);
    expect(qtToInt(' -5 ')).toBe(-5);
    expect(qtToInt('1.5')).toBe(0);
    expect(qtToInt('')).toBe(0);
    expect(qtToInt('abc')).toBe(0);
  });
});

describe('qRound', () => {
  it('rounds half away from zero', () => {
    expect(qRound(2.5)).toBe(3);
    expect(qRound(2.4)).toBe(2);
    expect(qRound(-2.5)).toBe(-3);
  });
});

describe('x/y/z readout (cacamera.cpp:532-576)', () => {
  const frame = { data: [10, 20, 30, 40, 50, -6], width: 3, height: 2 };

  it('mono shows (x,y,z) with the raw sample under the pointer', () => {
    expect(readoutText(1.7, 1.2, frame, true)).toBe('(1,1,50)');
    expect(readoutText(0, 0, frame, true)).toBe('(0,0,10)');
  });

  it('a negative sample shows (x,y)', () => {
    expect(readoutText(2, 1, frame, true)).toBe('(2,1)');
  });

  it('outside the image is invalid', () => {
    expect(readoutText(3, 0, frame, true)).toBe('invalid');
    expect(readoutText(-0.5, 0, frame, true)).toBe('invalid');
    expect(readoutText(0, 2, frame, true)).toBe('invalid');
  });

  it('other modes show (x,y) only', () => {
    expect(readoutText(1, 1, frame, false)).toBe('(1,1)');
  });

  it('a sample past the data is invalid', () => {
    expect(readoutText(2, 1, { data: [1, 2, 3, 4], width: 3, height: 2 }, true)).toBe('invalid');
  });
});

describe('ROI props', () => {
  it('unknown or absent type is none, marker is box (caQtDM defaults)', () => {
    expect(roiType(undefined)).toBe('none');
    expect(roiType('corners')).toBe('corners');
    expect(roiType('bogus')).toBe('none');
    expect(roiMarker(undefined)).toBe('box');
    expect(roiMarker('arrow')).toBe('arrow');
  });
});

describe('read marker hiding (imagewidget.cpp:211-221)', () => {
  it('hidden while read x or y is at or below 0', () => {
    expect(readMarkerValues([0, 5, 10, 10], 1)).toBeNull();
    expect(readMarkerValues([5, 0, 10, 10], 1)).toBeNull();
    expect(readMarkerValues([-1, 5, 10, 10], 1)).toBeNull();
  });

  it('hidden while the first value is missing (a lost x channel)', () => {
    expect(readMarkerValues([null, 5, 10, 10], 1)).toBeNull();
  });

  it('scales and rounds the values; a missing later value is not present', () => {
    expect(readMarkerValues([2, 3, 10.4, null], 1.5)).toEqual({
      values: [3, 5, 16, 0],
      present: [true, true, true, false],
    });
  });
});

describe('marker shapes (imagewidget.cpp:263-432)', () => {
  const base = (over: Partial<MarkerInput>): MarkerInput => ({
    type: 'corners',
    marker: 'box',
    values: [10, 20, 30, 50],
    present: [true, true, true, true],
    drawnWidth: 100,
    drawnHeight: 80,
    imageWidth: 100,
    imageHeight: 80,
    ...over,
  });

  it('none draws nothing', () => {
    expect(markerShapes(base({ type: 'none' }))).toEqual([]);
  });

  it('point draws full-length crosshair lines at x and y', () => {
    expect(markerShapes(base({ type: 'point', present: [true, true, false, false] }))).toEqual([
      { kind: 'line', x1: 10, y1: 0, x2: 10, y2: 80 },
      { kind: 'line', x1: 0, y1: 20, x2: 100, y2: 20 },
    ]);
  });

  it('corners box spans the two corners, any direction', () => {
    expect(markerShapes(base({}))).toEqual([{ kind: 'rect', x: 10, y: 20, w: 20, h: 30 }]);
    expect(markerShapes(base({ values: [30, 50, 10, 20] }))).toEqual([
      { kind: 'rect', x: 10, y: 20, w: 20, h: 30 },
    ]);
  });

  it('corners box-crosshairs adds lines through the midpoint', () => {
    const s = markerShapes(base({ marker: 'box-crosshairs' }));
    expect(s.slice(0, 2)).toEqual([
      { kind: 'line', x1: 20, y1: 0, x2: 20, y2: 80 },
      { kind: 'line', x1: 0, y1: 35, x2: 100, y2: 35 },
    ]);
    expect(s[2]).toEqual({ kind: 'rect', x: 10, y: 20, w: 20, h: 30 });
  });

  it('corners line joins the corners; arrow adds a head at each end', () => {
    expect(markerShapes(base({ marker: 'line' }))).toEqual([
      {
        kind: 'polygon',
        points: [
          [10, 20],
          [30, 50],
        ],
      },
    ]);
    const arrow = markerShapes(base({ marker: 'arrow' }));
    expect(arrow).toHaveLength(1);
    const a = arrow[0]!;
    expect(a.kind === 'polygon' && a.points.length).toBe(2 + 4 + 4);
  });

  it('a type needing four values draws nothing with one missing', () => {
    expect(markerShapes(base({ present: [true, true, true, false] }))).toEqual([]);
    expect(
      markerShapes(base({ type: 'upper-left-lower-right', present: [true, true, false, true] }))
    ).toEqual([]);
  });

  it('upper-left-lower-right box skips a box of 1 px or less', () => {
    expect(markerShapes(base({ type: 'upper-left-lower-right' }))).toEqual([
      { kind: 'rect', x: 10, y: 20, w: 20, h: 30 },
    ]);
    expect(
      markerShapes(base({ type: 'upper-left-lower-right', values: [10, 20, 11, 50] }))
    ).toEqual([]);
  });

  it('center-size box is centred on x, y', () => {
    expect(markerShapes(base({ type: 'center-size', values: [50, 40, 20, 10] }))).toEqual([
      { kind: 'rect', x: 40, y: 35, w: 20, h: 10 },
    ]);
  });

  it('center-size skips a box whose corner is at 1 px or less; crosshairs need x and y only', () => {
    expect(markerShapes(base({ type: 'center-size', values: [10, 40, 20, 10] }))).toEqual([]);
    expect(
      markerShapes(
        base({
          type: 'center-size',
          marker: 'box-crosshairs',
          values: [50, 40, 0, 0],
          present: [true, true, false, false],
        })
      )
    ).toEqual([
      { kind: 'line', x1: 50, y1: 0, x2: 50, y2: 80 },
      { kind: 'line', x1: 0, y1: 40, x2: 100, y2: 40 },
    ]);
  });
});
