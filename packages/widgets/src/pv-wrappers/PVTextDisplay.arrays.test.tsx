// A pv-label on an array channel, a zero-size pv-label, and caQtDM's
// disconnected readout face.
// - A numeric array shows its first value, as caLineEdit takes the numeric
//   path with the first element (caqtdm_lib.cpp:6061-6071) at the channel's
//   precision; a string array shows its strings one per line, as
//   caMultiLineString joins them (caqtdm_lib.cpp:6095-6140). The client's
//   `waveform[n]` placeholder is never shown.
// - A pv-label with no area paints nothing (a caCalc soft variable), but
//   still reads its channel and keeps the value as text in a box of no size.
// - `disconnectedLook: 'white'` (caQtDM's source look): a lost caLineEdit is
//   white on white, empty (calineedit.cpp:674-676), under the viewer's cue.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let pvState: {
  connected: boolean;
  value: unknown;
  precision: number;
  units: string;
  severity: AlarmSeverity;
};

const subscribed: string[] = [];

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: (address !== undefined && subscribed.push(address), address ?? ''),
    ...pvState,
    displayValue: Array.isArray(pvState.value)
      ? `waveform[${pvState.value.length}]`
      : String(pvState.value ?? ''),
    put: vi.fn(),
  }),
}));

const { CarbonPVTextDisplay } = await import('./CarbonWidgets.js');
const { readoutText } = await import('./pvText.js');
const Display = CarbonPVTextDisplay as React.FC<WidgetRendererProps>;

afterEach(cleanup);

function draw(props: Record<string, unknown>, width = 181, height = 41) {
  const { container } = render(
    <Display
      id="w"
      type={'PVTextDisplay' as WidgetRendererProps['type']}
      layout={{ x: 0, y: 0, width, height } as WidgetRendererProps['layout']}
      props={{ pvName: 'X:ARR', ...props }}
      isSelected={false}
      isEditing={false}
    />
  );
  return container;
}
const valueOf = (c: HTMLElement) => c.querySelector('.carbon-pv-display__value') as HTMLElement;
const boxOf = (c: HTMLElement) => c.querySelector('.carbon-pv-display') as HTMLElement;

const live = (value: unknown, precision = 2) => {
  pvState = { connected: true, value, precision, units: '', severity: AlarmSeverity.NO_ALARM };
};

describe('pv-label on an array channel', () => {
  it('a numeric array shows its first value at the channel precision', () => {
    live([3.25, 4.5, 5.75]);
    expect(valueOf(draw({ format: 'string' })).textContent).toBe('3.25');
  });

  it('a numeric array follows the widget format like a scalar', () => {
    live([3.25, 4.5]);
    expect(
      readoutText(pvStateText(), { precision: 1, precisionFromPV: false, format: 'decimal' })
    ).toBe('3.3');
  });

  it('a string array shows one string per line', () => {
    live(['alpha', 'beta', 'gamma']);
    const v = valueOf(draw({ format: 'string' }, 251, 81));
    expect(v.textContent).toBe('alpha\nbeta\ngamma');
    expect(v.style.whiteSpace).toBe('pre-line');
  });

  it("arrayText 'lines' shows one string per line, as absent does", () => {
    live(['alpha', 'beta']);
    expect(valueOf(draw({ arrayText: 'lines' }, 251, 81)).textContent).toBe('alpha\nbeta');
  });

  it("arrayText 'first' shows only the first string, as caLineEdit does", () => {
    live(['alpha', 'beta', 'gamma']);
    const v = valueOf(draw({ arrayText: 'first' }, 251, 81));
    expect(v.textContent).toBe('alpha');
    expect(v.style.whiteSpace).not.toBe('pre-line');
  });

  it("arrayText 'first' on an empty string array shows nothing", () => {
    live([]);
    expect(valueOf(draw({ arrayText: 'first' })).textContent).toBe('');
  });

  it('a value that is not an array of strings ignores arrayText', () => {
    live([3.25, 4.5]);
    expect(valueOf(draw({ arrayText: 'first' })).textContent).toBe('3.25');
    expect(valueOf(draw({ arrayText: 'lines' })).textContent).toBe('3.25');
    cleanup();
    live('one\ntwo');
    expect(valueOf(draw({ arrayText: 'first' })).textContent).toBe('one\ntwo');
  });

  it('an empty array shows nothing, never the placeholder', () => {
    live([]);
    expect(valueOf(draw({})).textContent).toBe('');
  });

  it('a scalar is untouched', () => {
    live(7);
    expect(valueOf(draw({})).textContent).toBe('7');
  });
});

function pvStateText() {
  return {
    value: pvState.value as number[],
    displayValue: 'waveform[2]',
    units: '',
    precision: pvState.precision,
    enumChoices: undefined,
  };
}

describe('a zero-size pv-label', () => {
  it.each([
    [0, 0],
    [0, 20],
    [20, 0],
  ])('%i x %i paints nothing: no field, no size, no background', (w, h) => {
    live(10);
    const c = draw({ backgroundColor: '#e0e0e0' }, w, h);
    expect(c.querySelector('.carbon-pv-display')).toBeNull();
    const box = c.firstElementChild as HTMLElement;
    expect(box.style.width).toBe('0px');
    expect(box.style.height).toBe('0px');
    expect(box.style.overflow).toBe('hidden');
    expect(box.style.backgroundColor).toBe('');
  });

  it('still reads its channel and keeps the value as text', () => {
    live(10);
    subscribed.length = 0;
    const c = draw({}, 0, 0);
    expect(subscribed).toContain('X:ARR');
    expect(c.textContent).toBe('10');
  });
});

describe("disconnectedLook 'white'", () => {
  const lost = () => {
    pvState = {
      connected: false,
      value: undefined,
      precision: 0,
      units: '',
      severity: AlarmSeverity.DISCONNECTED,
    };
  };

  it('draws a lost readout white and empty', () => {
    lost();
    const c = draw({
      backgroundColor: '#aaffff',
      foregroundColor: '#000000',
      disconnectedLook: 'white',
    });
    expect(boxOf(c).style.backgroundColor).toBe('rgb(255, 255, 255)');
    expect(valueOf(c).textContent).toBe('');
  });

  it('without it a lost readout keeps the profile look', () => {
    lost();
    const c = draw({ backgroundColor: '#aaffff', foregroundColor: '#000000' });
    expect(boxOf(c).style.backgroundColor).toBe('transparent');
  });

  it('a connected readout keeps its authored face', () => {
    live(1);
    const c = draw({
      backgroundColor: '#aaffff',
      foregroundColor: '#000000',
      disconnectedLook: 'white',
    });
    expect(boxOf(c).style.backgroundColor).toBe('rgb(170, 255, 255)');
  });
});

describe("pv-text-input disconnectedLook 'white'", () => {
  it('draws a lost entry white and empty', async () => {
    const { CarbonPVTextInput } = await import('./CarbonWidgets.js');
    const Input = CarbonPVTextInput as React.FC<WidgetRendererProps>;
    pvState = {
      connected: false,
      value: undefined,
      precision: 0,
      units: '',
      severity: AlarmSeverity.DISCONNECTED,
    };
    const { container } = render(
      <Input
        id="e"
        type={'PVTextInput' as WidgetRendererProps['type']}
        layout={{ x: 0, y: 0, width: 100, height: 22 } as WidgetRendererProps['layout']}
        props={{ pvName: 'X:E', backgroundColor: '#aaffff', disconnectedLook: 'white' }}
        isSelected={false}
        isEditing={false}
      />
    );
    const input = container.querySelector('input') as HTMLInputElement;
    expect(input.style.backgroundColor).toBe('rgb(255, 255, 255)');
    expect(input.value).toBe('');
  });
});

describe('turned text inside a frame (caLineDraw)', () => {
  const turned = (c: HTMLElement) => c.querySelector('[data-text-direction]') as HTMLElement;

  it('keeps clear of a 2 px frame by 3 px on every side', () => {
    live(1);
    const c = draw(
      { textDirection: 'down', outlineColor: '#000000', outlineWidth: 2, align: 'right' },
      25,
      100
    );
    expect(turned(c).style.padding).toBe('3px');
  });

  it('keeps the field padding without a frame', () => {
    live(1);
    const c = draw({ textDirection: 'down', foregroundColor: '#000000' }, 25, 100);
    expect(turned(c).style.paddingTop).toBe('0px');
  });
});

describe('horizontal text inside a frame (caLineDraw)', () => {
  // caLineDraw's text rect runs from 1 + the frame width to the box's far
  // edge less the same (calinedraw.cpp:641), right-aligned text too.
  it('keeps clear of a 2 px frame by 3 px on every side', () => {
    live(1);
    const c = draw({ outlineColor: '#000000', outlineWidth: 2, align: 'right' }, 100, 25);
    expect(boxOf(c).style.padding).toBe('3px');
  });

  it('keeps clear of it when a background colour comes and goes', () => {
    live(1);
    const at = (backgroundColor?: string) => (
      <Display
        id="w"
        type={'PVTextDisplay' as WidgetRendererProps['type']}
        layout={{ x: 0, y: 0, width: 100, height: 25 } as WidgetRendererProps['layout']}
        props={{ pvName: 'X:ARR', outlineColor: '#000000', outlineWidth: 2, backgroundColor }}
        isSelected={false}
        isEditing={false}
      />
    );
    const { container, rerender } = render(at());
    for (const color of ['#ff0000', undefined]) {
      rerender(at(color));
      expect(boxOf(container).style.padding).toBe('3px');
    }
  });

  it('keeps the profile inset without a frame', () => {
    live(1);
    const c = draw({ foregroundColor: '#000000', align: 'right' }, 100, 25);
    expect(boxOf(c).style.paddingTop).toBe('');
  });
});

describe("pv-label cornerLook 'square'", () => {
  // caCalc and caLineEdit fill a plain rectangle (cacalc.cpp:36, 50;
  // calinedraw.cpp:631): no rounded corners.
  it('draws square corners', () => {
    live(1);
    const c = draw({ backgroundColor: '#c0c0c0', cornerLook: 'square' });
    expect(parseFloat(boxOf(c).style.borderRadius)).toBe(0);
  });

  it('keeps the stylesheet corners without the look', () => {
    live(1);
    const c = draw({ backgroundColor: '#c0c0c0' });
    expect(boxOf(c).style.borderRadius).toBe('');
  });
});

describe('fitted text at the font floor', () => {
  // A caption that does not fit at the 8 px floor (an unfilled caQtDM
  // built-in shown as written, tests.ui calineedit_36) is cut with an
  // ellipsis inside its box, the whole text in the hover; a channel's value
  // is never cut.
  const TEXT = '$(CAQTDM_INTERNAL_HOSTNAME)';
  // No channel: nothing connects.
  const none = () => {
    pvState = {
      connected: false,
      value: undefined,
      precision: 0,
      units: '',
      severity: AlarmSeverity.NO_ALARM,
    };
  };

  it('cuts a caption with an ellipsis and shows it whole in the hover', () => {
    none();
    const v = valueOf(draw({ pvName: undefined, text: TEXT, fitText: true, fontSize: 8 }, 141, 20));
    expect(v.textContent).toBe(TEXT);
    expect(v.style.textOverflow).toBe('ellipsis');
    expect(parseFloat(v.style.minWidth)).toBe(0);
    expect(v.title).toBe(TEXT);
  });

  it('keeps a caption whole above the floor', () => {
    none();
    const v = valueOf(
      draw({ pvName: undefined, text: TEXT, fitText: true, fontSize: 13 }, 141, 20)
    );
    expect(v.style.textOverflow).toBe('clip');
    expect(v.title).toBe('');
  });

  it('cuts a caQtDM value only at its own 6 px floor, the whole value in the hover', () => {
    live(123456.25);
    const at6 = valueOf(draw({ fitText: true, fontSize: 6, fitFloor: 6 }, 20, 20));
    expect(at6.style.textOverflow).toBe('ellipsis');
    expect(at6.title).toBe(at6.textContent);
    cleanup();
    const at8 = valueOf(draw({ fitText: true, fontSize: 8, fitFloor: 6 }, 20, 20));
    expect(at8.style.textOverflow).toBe('clip');
    expect(at8.title).toBe('');
  });

  it('keeps a caption at the 8 px floor whatever the value floor', () => {
    none();
    const v = valueOf(
      draw({ pvName: undefined, text: TEXT, fitText: true, fontSize: 8, fitFloor: 6 }, 141, 20)
    );
    expect(v.style.textOverflow).toBe('ellipsis');
  });

  it('never cuts a channel value', () => {
    live(123456.25);
    const v = valueOf(draw({ fitText: true, fontSize: 8 }, 20, 20));
    expect(v.style.textOverflow).toBe('clip');
    expect(v.title).toBe('');
  });
});
