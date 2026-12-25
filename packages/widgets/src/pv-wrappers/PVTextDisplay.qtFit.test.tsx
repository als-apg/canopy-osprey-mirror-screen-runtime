// A caQtDM readout's font follows caQtDM's WidthAndHeight scaling
// (fontscalingwidget.cpp:124-210): it grows to the box height, a line
// spacing of 1.2 em in the height less its 2 px border (d_botTopBorderWidth),
// then shrinks to the width. The source look `fitAxis: 'width'` marks such a
// readout; no other source grows. jsdom has no layout, so the start size is
// what shows here (the width step needs a browser: caqtdm-text-fit.e2e.ts).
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

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    ...pvState,
    displayValue: String(pvState.value ?? ''),
    put: vi.fn(),
  }),
}));

const { CarbonPVTextDisplay } = await import('./CarbonWidgets.js');
const Display = CarbonPVTextDisplay as React.FC<WidgetRendererProps>;

afterEach(cleanup);

const live = (value: unknown) => {
  pvState = { connected: true, value, precision: 2, units: '', severity: AlarmSeverity.NO_ALARM };
};

/** The font size the value row starts from. */
function startSize(props: Record<string, unknown>, width: number, height: number): number {
  const { container } = render(
    <Display
      id="w"
      type={'PVTextDisplay' as WidgetRendererProps['type']}
      layout={{ x: 0, y: 0, width, height } as WidgetRendererProps['layout']}
      props={{ pvName: 'X', ...props }}
      isSelected={false}
      isEditing={false}
    />
  );
  const row = container.querySelector('.carbon-pv-display__content') as HTMLElement;
  return parseFloat(row.style.fontSize);
}

const QT = { fitText: true, fitFloor: 6, fitAxis: 'width' };

describe('a caQtDM readout grows to its box height', () => {
  it('starts a small converted size at the height step', () => {
    live(3);
    // CameraExpert caCalc 'BPP': 16x16, converted at the 8 px floor; (16 - 2) / 1.2 = 11.
    expect(startSize({ ...QT, fontSize: 8 }, 16, 16)).toBe(11);
  });

  it('never starts below the converted size', () => {
    live(1);
    expect(startSize({ ...QT, fontSize: 15 }, 100, 20)).toBe(15);
    expect(startSize({ ...QT, fontSize: 30 }, 100, 20)).toBe(30);
  });

  it('a value of several lines keeps the converted size', () => {
    live('a\nb');
    expect(startSize({ ...QT, fontSize: 8, format: 'string' }, 60, 40)).toBe(8);
  });

  it('turned text keeps the converted size', () => {
    live(3);
    expect(startSize({ ...QT, fontSize: 8, textDirection: 'down' }, 16, 40)).toBe(8);
  });

  it('a readout from any other source keeps its converted size', () => {
    live(3);
    expect(startSize({ fitText: true, fontSize: 8 }, 16, 16)).toBe(8);
  });

  it('an unfitted caQtDM readout keeps its converted size', () => {
    live(3);
    expect(startSize({ fitFloor: 6, fitAxis: 'width', fontSize: 8 }, 16, 16)).toBe(8);
  });
});
