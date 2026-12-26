// useFitText where the fitted text can be cut: a value that does not fit at
// its floor is drawn shrinkable (min-width 0) so its own box ends in an
// ellipsis. Its container then reports no overflow at any size; the fit must
// still see the text's own width, or it climbs back to the start size and the
// value shows cut at full size with no mark. Also the width-only fit a caQtDM
// readout uses: its start size already fills the box height
// (fontscalingwidget.cpp:124-210, estimated by the converter), so a line box
// taller than the box does not shrink it. jsdom has no layout: metrics are
// stubbed per element.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useFitText } from './useFitText.js';
import type { FitAxis } from './useFitText.js';

const FLOOR = 6;

function Readout({
  text,
  maxFontSize,
  axis,
}: {
  text: string;
  maxFontSize: number;
  axis?: FitAxis;
}) {
  const { ref, fontSize } = useFitText<HTMLDivElement>(
    maxFontSize,
    [text],
    FLOOR,
    true,
    axis,
    true
  );
  // At the floor the value may shrink below its text, as CarbonPVTextDisplay
  // cuts it (its ellipsis).
  const cut = fontSize <= FLOOR;
  return (
    <div data-testid="box">
      <div ref={ref} data-testid="row" style={{ fontSize }}>
        <span data-testid="value" style={cut ? { minWidth: 0 } : {}}>
          {text}
        </span>
      </div>
    </div>
  );
}

/** Box `boxW` x `boxH`; text `charW` x font size per character, `lineH` x font size high. */
function stubLayout(boxW: number, boxH: number, charW: number, lineH = 1) {
  const id = (el: Element) => (el as HTMLElement).dataset.testid;
  const row = () => screen.getByTestId('row');
  const size = () => parseFloat(row().style.fontSize) || 0;
  const textWidth = () => (row().textContent ?? '').length * charW * size();
  const cut = () => screen.getByTestId('value').style.minWidth !== '';
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return id(this) === 'box' || id(this) === 'row' ? boxW : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return id(this) === 'box' || id(this) === 'row' ? boxH : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    // A shrinkable value fills the row and clips itself: the row sees no
    // overflow. The value's own scroll width stays its text's.
    if (id(this) === 'row')
      return cut() ? Math.min(textWidth(), boxW) : Math.max(textWidth(), boxW);
    if (id(this) === 'value') return textWidth();
    return 0;
  });
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return id(this) === 'row' || id(this) === 'value' ? Math.ceil(size() * lineH) : 0;
  });
}

/** A ResizeObserver the test fires by hand, as a browser does after a layout change. */
const observers: Array<() => void> = [];
class ManualResizeObserver {
  constructor(callback: () => void) {
    observers.push(() => callback());
  }
  observe(): void {}
  disconnect(): void {}
}

/** Fires every observer, as the browser does when the cut value's box changes. */
function relayout(): void {
  act(() => {
    for (const fire of observers) fire();
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  observers.length = 0;
});

describe('useFitText with a value cut at its floor', () => {
  it('stays at the floor when the text is still too wide there', () => {
    // '1234.00' (7 chars x 0.6 em): 7 x 0.6 x 6 = 25 px, wider than a 14 px box at any size.
    stubLayout(14, 14, 0.6);
    vi.stubGlobal('ResizeObserver', ManualResizeObserver);
    render(<Readout text="1234.00" maxFontSize={8} />);
    relayout();
    expect(screen.getByTestId('row').style.fontSize).toBe(`${FLOOR}px`);
  });

  it('settles on a size that fits when one above the floor does', () => {
    // '3.00' at 8 px: 4 x 0.5 x 8 = 16 px in a 14 px box; 7 px (14 px) fits.
    stubLayout(14, 14, 0.5);
    vi.stubGlobal('ResizeObserver', ManualResizeObserver);
    render(<Readout text="3.00" maxFontSize={8} />);
    relayout();
    const size = parseFloat(screen.getByTestId('row').style.fontSize);
    expect(size).toBeLessThan(8);
    expect(4 * 0.5 * size).toBeLessThanOrEqual(14);
  });
});

describe('useFitText fitting the width only', () => {
  it('keeps the start size of a value whose line box is taller than the box', () => {
    // '1' at 15 px: 9 px wide, a 17 px line in a 94 x 14 box.
    stubLayout(94, 14, 0.6, 1.15);
    render(<Readout text="1" maxFontSize={15} axis="width" />);
    expect(screen.getByTestId('row').style.fontSize).toBe('15px');
  });

  it('still shrinks a value wider than the box', () => {
    // '123456789' at 15 px: 81 px in a 40 px box.
    stubLayout(40, 14, 0.6, 1.15);
    render(<Readout text="123456789" maxFontSize={15} axis="width" />);
    const size = parseFloat(screen.getByTestId('row').style.fontSize);
    expect(9 * 0.6 * size).toBeLessThanOrEqual(40);
  });

  it('settles on the largest size whose text fits the width', () => {
    // tests.ui w-289: 'Data:12.000000' (14 x 0.6 em) in a 94 px box,
    // started at the height step 19 px. caQtDM keeps the largest size that
    // fits the width (fontscalingwidget.cpp:178-179, 222): 11 px (92.4 px).
    stubLayout(94, 25, 0.6, 1.15);
    render(<Readout text="Data:12.000000" maxFontSize={19} axis="width" />);
    expect(screen.getByTestId('row').style.fontSize).toBe('11px');
  });

  it('shrinks to the height by default', () => {
    stubLayout(94, 14, 0.6, 1.15);
    render(<Readout text="1" maxFontSize={15} />);
    expect(parseFloat(screen.getByTestId('row').style.fontSize)).toBeLessThan(15);
  });
});
