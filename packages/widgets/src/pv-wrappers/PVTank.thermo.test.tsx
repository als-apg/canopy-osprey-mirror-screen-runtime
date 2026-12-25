// caThermo on the tank (runtime look `tankLook: 'qwt'`, caQtDM screens): Qwt's scale ticks (with caThermo's appended range
// ends), the range from minValue/maxValue when the channel's limits are equal
// (caqtdm_lib.cpp caThermo update: equal limits leave the .ui range), labels
// shrunk to fit beside the pipe (never below 8 px) and everything clipped to
// the widget's box.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

type State = {
  connected: boolean;
  value: unknown;
  lowerLimit?: number;
  upperLimit?: number;
};
let pvState: State;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: pvState.connected,
    value: pvState.value,
    lowerLimit: pvState.lowerLimit,
    upperLimit: pvState.upperLimit,
    severity: 0,
    precision: 2,
  }),
}));

const { CarbonPVTank, thermoTicks } = await import('./CarbonWidgets.js');
const Tank = CarbonPVTank as React.FC<WidgetRendererProps>;

afterEach(cleanup);
beforeEach(() => {
  pvState = { connected: true, value: 0.5 };
});

function tank(props: Record<string, unknown>, width = 65, height = 330) {
  const { container } = render(
    <Tank
      id="t"
      type="PVTank"
      layout={{ x: 0, y: 0, width, height }}
      isSelected={false}
      isEditing={false}
      props={{ pvName: 'DEV:LVL', tankLook: 'qwt', ...props }}
    />
  );
  return container.querySelector('.carbon-pv-tank') as HTMLElement;
}

const labels = (t: HTMLElement) =>
  [...t.querySelectorAll('.carbon-pv-tank__scale span')].map((s) => s.textContent);

describe('thermoTicks (Qwt 6.2 linear engine, caThermo engine)', () => {
  it('0..100: majors every 20, one medium mark in each step', () => {
    expect(thermoTicks(0, 100)).toEqual({
      major: [0, 20, 40, 60, 80, 100],
      medium: [10, 30, 50, 70, 90],
      minor: [],
    });
  });

  it('-100..900: the range ends are added as majors when the steps miss them', () => {
    const t = thermoTicks(-100, 900);
    expect(t.major).toEqual([-100, 0, 200, 400, 600, 800, 900]);
    expect(t.medium).toEqual([100, 300, 500, 700]);
  });

  it('0..7: a step of 2 (1, 2 or 5 times ten to a power) and minor marks', () => {
    const t = thermoTicks(0, 7);
    expect(t.major).toEqual([0, 2, 4, 6, 7]);
    expect(t.medium).toEqual([1, 3, 5]);
  });

  it('0..12.5: a step of 5, as Qwt has no 2.5 step', () => {
    expect(thermoTicks(0, 12.5).major).toEqual([0, 5, 10, 12.5]);
  });

  it('0..50: a medium mark in the middle of each step of 10', () => {
    // Qwt: minor step divideInterval(10, 3) = 5, ceil(10 / 5) - 1 = 1 tick: a medium one.
    const t = thermoTicks(0, 50);
    expect(t.major).toEqual([0, 10, 20, 30, 40, 50]);
    expect(t.medium).toEqual([5, 15, 25, 35, 45]);
    expect(t.minor).toEqual([]);
  });

  it('an empty range has no ticks', () => {
    expect(thermoTicks(5, 5)).toEqual({ major: [], medium: [], minor: [] });
  });
});

// The scale labels are Qwt's QLocale().toString(value), not the widget's
// value format (qwt_abstract_scale_draw.cpp:375-378; cathermo.cpp:558-585
// formats only the value text).
describe('the range of a caThermo with channel limits', () => {
  it('equal channel limits leave minValue/maxValue', () => {
    pvState = { connected: true, value: 0.5, lowerLimit: 0, upperLimit: 0 };
    const t = tank({ limitsFromPV: true, minValue: -100, maxValue: 900, format: 'decimal' });
    expect(labels(t)[0]).toBe('-100');
    expect(labels(t).at(-1)).toBe('900');
  });

  it('absent channel limits leave minValue/maxValue', () => {
    pvState = { connected: true, value: 0.5 };
    const t = tank({ limitsFromPV: true, minValue: -100, maxValue: 900, format: 'decimal' });
    expect(labels(t)[0]).toBe('-100');
    expect(labels(t).at(-1)).toBe('900');
  });

  it('channel limits that differ win', () => {
    pvState = { connected: true, value: 0.5, lowerLimit: 0, upperLimit: 10 };
    const t = tank({ limitsFromPV: true, minValue: -100, maxValue: 900, format: 'decimal' });
    expect(labels(t)[0]).toBe('0');
    expect(labels(t).at(-1)).toBe('10');
  });
});

describe('the tank stays in its box', () => {
  it('clips everything it draws to its box', () => {
    const t = tank({ orientation: 'horizontal', showValue: true, fontSize: 24 }, 45, 150);
    expect(t.style.overflow).toBe('hidden');
    expect(t.style.width).toBe('45px');
    expect(t.style.height).toBe('150px');
  });

  it('shrinks labels that would not fit beside the pipe, not below 8 px', () => {
    // 30 px wide: pipe 8 px, scale room under 10 px: the floor.
    const narrow = tank({ format: 'exponential', fontSize: 11 }, 30, 160);
    const scale = narrow.querySelector('.carbon-pv-tank__scale') as HTMLElement;
    expect(scale.style.fontSize).toBe('8px');
    // 65 px wide with "-100000" at 10 px (Qwt's %g label,
    // qwt_abstract_scale_draw.cpp:375-378): room 65 - 4 - 22 - 13 = 26 px, the
    // label about 38 px: shrunk to fit.
    const mid = tank(
      { format: 'decimal', fontSize: 10, minValue: -100000, maxValue: 900000, limitsFromPV: false },
      65,
      330
    );
    const size = parseFloat(
      (mid.querySelector('.carbon-pv-tank__scale') as HTMLElement).style.fontSize
    );
    expect(size).toBeLessThan(10);
    expect(size).toBeGreaterThanOrEqual(8);
  });

  it('keeps the node font where the labels fit', () => {
    const t = tank(
      { format: 'decimal', precision: 0, precisionFromPV: false, fontSize: 10 },
      120,
      330
    );
    expect((t.querySelector('.carbon-pv-tank__scale') as HTMLElement).style.fontSize).toBe('10px');
  });

  it('writes the value in the fitted font, as caThermo paints it in its fitted font', () => {
    const t = tank({ format: 'exponential', fontSize: 11, showValue: true }, 30, 160);
    expect((t.querySelector('.carbon-pv-tank__value') as HTMLElement).style.fontSize).toBe('8px');
  });
});

describe('the Qwt scale marks', () => {
  it('draws the backbone along the bar and 8 / 6 px marks against it', () => {
    const t = tank({ minValue: 0, maxValue: 100, limitsFromPV: false }, 80, 200);
    const backbone = t.querySelector('.carbon-pv-tank__backbone') as HTMLElement;
    expect(backbone.style.right).toBe('0px');
    expect(backbone.style.width).toBe('1px');
    const major = t.querySelector('.carbon-pv-tank__tick') as HTMLElement;
    expect(major.style.width).toBe('8px');
    const medium = t.querySelector('.carbon-pv-tank__medium-tick') as HTMLElement;
    expect(medium.style.width).toBe('6px');
    // The labels stand 13 px off the backbone: 8 px mark and 4 px spacing past it.
    const label = t.querySelector('.carbon-pv-tank__scale span') as HTMLElement;
    expect(label.style.right).toBe('13px');
  });

  it('a horizontal scale draws its backbone along the bar too', () => {
    const t = tank(
      { orientation: 'horizontal', minValue: 0, maxValue: 100, limitsFromPV: false },
      330,
      45
    );
    const backbone = t.querySelector('.carbon-pv-tank__backbone') as HTMLElement;
    expect(backbone.style.bottom).toBe('0px');
    expect(backbone.style.height).toBe('1px');
  });
});

describe('a tank from any other source (no tankLook)', () => {
  const other = (props: Record<string, unknown>, width = 80, height = 200) =>
    tank(
      { tankLook: undefined, minValue: 0, maxValue: 100, limitsFromPV: false, ...props },
      width,
      height
    );

  it('draws its labels alone: no backbone, no tick marks', () => {
    const t = other({});
    expect(labels(t)).toEqual(['0', '20', '40', '60', '80', '100']);
    expect(t.querySelector('.carbon-pv-tank__backbone')).toBeNull();
    expect(t.querySelectorAll('.carbon-pv-tank__tick')).toHaveLength(0);
    expect(t.querySelectorAll('.carbon-pv-tank__medium-tick')).toHaveLength(0);
  });

  it('keeps its rounded bar, with no frame unless barOutlineColor', () => {
    const body = (t: HTMLElement) => t.querySelector('.carbon-pv-tank__body') as HTMLElement;
    expect(body(other({})).style.borderRadius).toBe('4px');
    expect(body(other({})).style.borderStyle).toBe('');
    cleanup();
    expect(body(other({ barOutlineColor: '#000000' })).style.border).toBe('1px solid rgb(0, 0, 0)');
  });

  it('keeps the node font and its label offset', () => {
    const t = other({ format: 'exponential', fontSize: 11 }, 30, 160);
    expect((t.querySelector('.carbon-pv-tank__scale') as HTMLElement).style.fontSize).toBe('11px');
    expect((t.querySelector('.carbon-pv-tank__scale span') as HTMLElement).style.right).toBe('3px');
  });

  it('still clips to its box', () => {
    expect(other({}).style.overflow).toBe('hidden');
  });
});

describe('a scale with no room for the full label gap', () => {
  // A 150 x 30 horizontal tank with the opposite scale only (status-fidelity
  // w-017): the pipe keeps 8 px (two fifths less 4), which leaves the scale 18
  // px. Qwt's 13 px gap (1 px backbone, 8 px mark, 4 px spacing) plus an 8 px
  // line would end at 21 px, outside the box, so the gap shrinks to what is
  // left (18 - 8 = 10 px), still clear of the 8 px marks.
  const thin = (props: Record<string, unknown> = {}) =>
    tank(
      {
        orientation: 'horizontal',
        minValue: 0,
        maxValue: 10,
        limitsFromPV: false,
        fontSize: 8,
        format: 'exponential',
        precision: 2,
        scaleVisible: false,
        oppositeScaleVisible: true,
        ...props,
      },
      150,
      30
    );
  const spans = (t: HTMLElement) =>
    [...t.querySelectorAll('.carbon-pv-tank__scale span')] as HTMLElement[];

  it('pulls the labels in so they end inside the scale, clear of the marks', () => {
    const t = thin();
    const scale = t.querySelector('.carbon-pv-tank__scale') as HTMLElement;
    expect(scale.style.fontSize).toBe('8px');
    for (const s of spans(t)) expect(s.style.top).toBe('10px');
  });

  it('pulls them in on the leading side too', () => {
    const t = thin({ scaleVisible: true, oppositeScaleVisible: false });
    for (const s of spans(t)) expect(s.style.bottom).toBe('10px');
  });

  it("keeps Qwt's 13 px gap where the scale has the room", () => {
    const roomy = tank(
      {
        orientation: 'horizontal',
        minValue: 0,
        maxValue: 10,
        limitsFromPV: false,
        fontSize: 8,
        scaleVisible: false,
        oppositeScaleVisible: true,
      },
      150,
      60
    );
    for (const s of spans(roomy)) expect(s.style.top).toBe('13px');
  });
});
