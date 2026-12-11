// StripChart: each trace draws its own channel's history, whatever happens to
// the trace list, and points mode draws a point per sample.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

const pvs: Record<string, { connected: boolean; value: unknown; timestamp?: number }> = {};
vi.mock('@slaclab/canopy-react', () => ({
  usePV: (name: string | undefined) =>
    (name !== undefined && pvs[name]) || { connected: false, value: undefined },
}));

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const captured: Obj[] = [];
vi.mock('echarts-for-react', () => ({
  default: (p: { option: Obj }) => {
    captured.push(p.option);
    return null;
  },
}));

const { StripChart } = await import('./StripChart.js');
const Chart = StripChart as React.FC<WidgetRendererProps>;

function chart(props: Record<string, unknown>) {
  return (
    <Chart
      {...({
        id: 'w-1',
        layout: { x: 0, y: 0, width: 400, height: 200 },
        props,
        isSelected: false,
      } as WidgetRendererProps)}
    />
  );
}

/** Values drawn per series name at the latest redraw. */
function drawn(): Record<string, (number | null)[]> {
  const option = captured[captured.length - 1]!;
  return Object.fromEntries(
    (option.series as Obj[]).map((s) => [
      s.name,
      (s.data as [number, number | null][]).map((d) => d[1]),
    ])
  );
}

function tick() {
  act(() => {
    vi.advanceTimersByTime(1000);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  captured.length = 0;
  for (const k of Object.keys(pvs)) delete pvs[k];
  pvs.A = { connected: true, value: 1 };
  pvs.B = { connected: true, value: 2 };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('StripChart trace history', () => {
  it('keeps each channel on its own trace when the traces are reordered', () => {
    const view = render(chart({ traces: [{ pv: 'A' }, { pv: 'B' }] }));
    tick();
    expect(drawn()).toEqual({ A: [1, 1], B: [2, 2] });
    view.rerender(chart({ traces: [{ pv: 'B' }, { pv: 'A' }] }));
    tick();
    expect(drawn()).toEqual({ B: [2, 2], A: [1, 1] });
  });

  it('drops the history of a removed trace', () => {
    const view = render(chart({ traces: [{ pv: 'A' }, { pv: 'B' }] }));
    tick();
    view.rerender(chart({ traces: [{ pv: 'B' }] }));
    tick();
    expect(drawn()).toEqual({ B: [2, 2] });
  });

  it('draws a point per sample in points mode, repeats included', () => {
    pvs.A = { connected: true, value: 1, timestamp: 1 };
    const view = render(chart({ traces: [{ pv: 'A', traceType: 'none' }] }));
    tick();
    pvs.A = { connected: true, value: 1, timestamp: 2 };
    view.rerender(chart({ traces: [{ pv: 'A', traceType: 'none' }] }));
    tick();
    // Two samples and the value held to now.
    expect(drawn()).toEqual({ A: [1, 1, 1] });
  });

  it('draws a line through a steady value once', () => {
    pvs.A = { connected: true, value: 1, timestamp: 1 };
    const view = render(chart({ traces: [{ pv: 'A' }] }));
    tick();
    pvs.A = { connected: true, value: 1, timestamp: 2 };
    view.rerender(chart({ traces: [{ pv: 'A' }] }));
    tick();
    expect(drawn()).toEqual({ A: [1, 1] });
  });
});
