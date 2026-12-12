// A converted widget draws its text and lines in the colours its screen
// carries, never in the theme's: checkbox label, meter scale, needle, knob,
// text and fill.

import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

const livePV = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }));
vi.mock('@slaclab/canopy-react', () => ({
  usePV: () => ({
    address: 'X',
    connected: true,
    value: 0,
    displayValue: '0',
    severity: AlarmSeverity.NO_ALARM,
    units: '',
    put: vi.fn(),
    ...livePV.current,
  }),
}));

const { CarbonPVCheckbox, CarbonPVMeter } = await import('./CarbonWidgets.js');

afterEach(() => {
  cleanup();
  livePV.current = null;
});

function renderWith(
  Comp: (p: WidgetRendererProps) => React.ReactNode,
  props: Record<string, unknown>,
  width = 200,
  height = 100
) {
  const C = Comp as React.FC<WidgetRendererProps>;
  const base = {
    id: 'w-1',
    layout: { x: 0, y: 0, width, height },
    props,
    isSelected: false,
    isEditing: false,
  } as unknown as WidgetRendererProps;
  return render(<C {...base} />);
}

/** The innermost element holding `text`, walked up to the first inline colour. */
function colourOf(container: HTMLElement, text: string): HTMLElement {
  const all = [...container.querySelectorAll<HTMLElement>('*')].filter(
    (el) => el.textContent === text && [...el.children].every((c) => c.textContent !== text)
  );
  for (let el: HTMLElement | null = all[0] ?? null; el; el = el.parentElement) {
    if (el.style.color) return el;
  }
  throw new Error(`no inline colour on ${text}`);
}

describe('a converted checkbox', () => {
  const props = {
    pvName: 'X',
    label: 'Enable',
    foregroundColor: '#ff0000',
    fontSize: 18,
    fontWeight: 'bold',
  };

  it('draws its label in its foreground and font', () => {
    const { container } = renderWith(CarbonPVCheckbox, props);
    const label = colourOf(container, 'Enable');
    expect(label.style.color).toBe('rgb(255, 0, 0)');
    expect(label.style.fontSize).toBe('18px');
    expect(label.style.fontWeight).toBe('bold');
  });

  it('keeps them with no state', () => {
    livePV.current = { connected: false, value: undefined };
    const { container } = renderWith(CarbonPVCheckbox, props);
    expect(colourOf(container, 'Enable').style.color).toBe('rgb(255, 0, 0)');
  });
});

describe('a converted meter', () => {
  const props = {
    pvName: 'X',
    min: 0,
    max: 10,
    label: 'Gap',
    foregroundColor: '#ff0000',
    backgroundColor: '#bbbbbb',
    needleColor: '#00ff00',
    knobColor: '#0000ff',
    fontSize: 14,
  };

  it('draws scale and ticks in its foreground', () => {
    const { container } = renderWith(CarbonPVMeter, props);
    const strokes = [...container.querySelectorAll('path, line:not(.carbon-pv-meter__needle)')].map(
      (el) => el.getAttribute('stroke')
    );
    expect(strokes.length).toBeGreaterThan(1);
    for (const s of strokes) expect(s).toBe('#ff0000');
  });

  it('draws needle and knob in their own colours', () => {
    const { container } = renderWith(CarbonPVMeter, props);
    expect(container.querySelector('.carbon-pv-meter__needle')!.getAttribute('stroke')).toBe(
      '#00ff00'
    );
    expect(container.querySelector('circle')!.getAttribute('fill')).toBe('#0000ff');
  });

  it('draws its text in its foreground and font, on its background', () => {
    const { container } = renderWith(CarbonPVMeter, props);
    const label = colourOf(container, 'Gap');
    expect(label.style.color).toBe('rgb(255, 0, 0)');
    expect(label.style.fontSize).toBe('14px');
    expect((container.firstElementChild as HTMLElement).style.backgroundColor).toBe(
      'rgb(187, 187, 187)'
    );
  });
});
