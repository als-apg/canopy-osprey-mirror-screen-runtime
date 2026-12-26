// StripChart: `surroundColor` fills the band around the plot area (behind the
// axes and title) while `backgroundColor` stays the plot area, as caQtDM's
// caStripPlot paints its widget palette and its canvas. Without the field the
// chart is drawn as before: the whole box in `backgroundColor`.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: () => ({ connected: false, value: undefined }),
}));

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const captured: Obj[] = [];
vi.mock('echarts-for-react', () => ({
  default: (p: { option: Obj }) => {
    captured.push(p.option);
    return null;
  },
}));

const { StripChart, buildStripOption } = await import('./StripChart.js');
const Chart = StripChart as React.FC<WidgetRendererProps>;

function draw(props: Record<string, unknown>) {
  const { container } = render(
    <Chart
      {...({
        id: 'w-1',
        layout: { x: 0, y: 0, width: 400, height: 200 },
        props,
        isSelected: false,
      } as WidgetRendererProps)}
    />
  );
  const wrapper = container.firstElementChild as HTMLElement;
  return { wrapper, option: captured[captured.length - 1]! };
}

beforeEach(() => {
  captured.length = 0;
});

afterEach(() => {
  cleanup();
});

describe('StripChart surroundColor', () => {
  it('paints the band in surroundColor and the plot area in backgroundColor', () => {
    const { wrapper, option } = draw({
      title: 'T',
      backgroundColor: '#000000',
      surroundColor: '#c0c0c0',
    });
    expect(wrapper.style.backgroundColor).toBe('rgb(192, 192, 192)');
    expect(option.grid.show).toBe(true);
    expect(option.grid.backgroundColor).toBe('#000000');
    expect(option.grid.borderWidth).toBe(0);
    // The chart's own canvas stays clear, so the band shows through it.
    expect(option.backgroundColor).toBe('transparent');
  });

  it('leaves the plot area clear when only surroundColor is given', () => {
    const { wrapper, option } = draw({ surroundColor: '#c0c0c0' });
    expect(wrapper.style.backgroundColor).toBe('rgb(192, 192, 192)');
    expect(option.grid.show).not.toBe(true);
    expect(option.grid.backgroundColor).toBeUndefined();
  });

  it('without surroundColor draws the whole box in backgroundColor', () => {
    const { wrapper, option } = draw({ backgroundColor: '#000000' });
    expect(wrapper.style.backgroundColor).toBe('rgb(0, 0, 0)');
    expect(option.grid).toEqual({ left: 48, right: 16, top: 16, bottom: 28 });
    expect(option.backgroundColor).toBe('transparent');
  });

  it('ignores a surroundColor that is not a string', () => {
    const { wrapper, option } = draw({ backgroundColor: '#000000', surroundColor: 7 });
    expect(wrapper.style.backgroundColor).toBe('rgb(0, 0, 0)');
    expect(option.grid.show).toBeUndefined();
  });

  it('leaves the axis and title colours alone', () => {
    const base = { title: 'T', foregroundColor: '#ff0000', backgroundColor: '#000000' };
    const plain = buildStripOption(base, {}, 0);
    const surrounded = buildStripOption({ ...base, surroundColor: '#c0c0c0' }, {}, 0);
    expect(surrounded.xAxis).toEqual(plain.xAxis);
    expect(surrounded.yAxis).toEqual(plain.yAxis);
    expect(surrounded.title).toEqual(plain.title);
  });
});
