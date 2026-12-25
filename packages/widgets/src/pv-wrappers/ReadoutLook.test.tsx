// The look of a readout's text: a readout (pv-label) and an entry
// (pv-text-input) draw in the fixed-width face with `fontFace: fixed-width`;
// a readout places its text in the box's height with `verticalAlign`; a
// readout and a static label (text-label) turn their text with
// `textDirection` (caLabelVertical: down is 90°, up is 270°). A screen that
// states none of these draws as before.
import type React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: true,
    value: 1.5,
    displayValue: '1.5',
    severity: 0,
    units: '',
    precision: 1,
    put: vi.fn(),
  }),
}));

const W = await import('./CarbonWidgets.js');
const { widgetRegistry } = await import('../registry/WidgetRegistry.js');
const { registerBuiltinWidgets } = await import('../registry/registerBuiltins.js');

beforeAll(() => registerBuiltinWidgets());
afterEach(cleanup);

const LAYOUT = { x: 0, y: 0, width: 40, height: 120 };
const FIXED = 'var(--canopy-font-fixed, monospace)';

function draw(C: React.FC<WidgetRendererProps>, props: Record<string, unknown>) {
  const { container } = render(
    <C
      id="w"
      type="StaticLabel"
      layout={LAYOUT}
      props={props}
      isSelected={false}
      isEditing={false}
    />
  );
  return container.firstElementChild as HTMLElement;
}

const readout = (props: Record<string, unknown>) =>
  draw(W.CarbonPVTextDisplay as never, { pvName: 'X', ...props });
const entry = (props: Record<string, unknown>) =>
  draw(W.CarbonPVTextInput as never, { pvName: 'X', ...props });
const label = (props: Record<string, unknown>) =>
  draw(widgetRegistry.get('StaticLabel')!.component as never, { text: 'Label', ...props });

const valueOf = (box: HTMLElement) => box.querySelector('.carbon-pv-display__value') as HTMLElement;
const turnOf = (box: HTMLElement) =>
  box.querySelector('[data-text-direction]') as HTMLElement | null;

describe('preserveSpaces', () => {
  it("keeps the value's spaces as written (caQtDM's engineering ' 56.6e+00')", () => {
    expect(valueOf(readout({ preserveSpaces: true })).style.whiteSpace).toBe('pre');
  });

  it('without it sets no white-space, so the stylesheet collapses them', () => {
    expect(valueOf(readout({})).style.whiteSpace).toBe('');
  });
});

describe('fontFace', () => {
  it('a readout draws its value in the fixed-width face', () => {
    expect(valueOf(readout({ fontFace: 'fixed-width' })).style.fontFamily).toBe(FIXED);
  });

  it('a readout with proportional or no face sets no font family', () => {
    expect(valueOf(readout({})).style.fontFamily).toBe('');
    cleanup();
    expect(valueOf(readout({ fontFace: 'proportional' })).style.fontFamily).toBe('');
  });

  it('a stated fontFamily stays where the readout already drew it', () => {
    expect(
      valueOf(readout({ fontFace: 'fixed-width', fontFamily: 'Courier' })).style.fontFamily
    ).toBe('Courier');
  });

  it('an entry draws in the fixed-width face', () => {
    const input = entry({ fontFace: 'fixed-width' }).querySelector('input') as HTMLInputElement;
    expect(input.style.fontFamily).toBe(FIXED);
  });

  it('an entry with proportional or no face sets no font family', () => {
    const input = entry({}).querySelector('input') as HTMLInputElement;
    expect(input.style.fontFamily).toBe('');
    cleanup();
    const prop = entry({ fontFace: 'proportional' }).querySelector('input') as HTMLInputElement;
    expect(prop.style.fontFamily).toBe('');
  });
});

describe('pv-label verticalAlign', () => {
  it.each([
    ['top', 'flex-start'],
    ['middle', 'center'],
    ['bottom', 'flex-end'],
  ] as const)('places the text at the %s of the box', (vertical, flex) => {
    expect(readout({ verticalAlign: vertical }).style.alignItems).toBe(flex);
  });

  it('absent, or a value outside the format, keeps today’s placement', () => {
    expect(readout({}).style.alignItems).toBe('');
    cleanup();
    expect(readout({ verticalAlign: 'sideways' }).style.alignItems).toBe('');
  });
});

describe('textDirection', () => {
  const cases: Array<[string, (p: Record<string, unknown>) => HTMLElement]> = [
    ['readout', readout],
    ['label', label],
  ];

  it.each(cases)('a %s turned down reads top to bottom (90°)', (_, drawIt) => {
    const turned = turnOf(drawIt({ textDirection: 'down' }));
    expect(turned).not.toBeNull();
    expect(turned!.dataset.textDirection).toBe('down');
    expect(turned!.style.transform).toContain('rotate(90deg)');
    // The text runs along the box's height: the turned box is the box on its side.
    expect(turned!.style.width).toBe(`${LAYOUT.height}px`);
    expect(turned!.style.height).toBe(`${LAYOUT.width}px`);
  });

  it.each(cases)('a %s turned up reads bottom to top (270°)', (_, drawIt) => {
    const turned = turnOf(drawIt({ textDirection: 'up' }));
    expect(turned).not.toBeNull();
    expect(turned!.style.transform).toContain('rotate(270deg)');
    expect(turned!.style.width).toBe(`${LAYOUT.height}px`);
    expect(turned!.style.height).toBe(`${LAYOUT.width}px`);
  });

  it.each(cases)('a horizontal, absent or unknown %s is not turned', (_, drawIt) => {
    expect(turnOf(drawIt({}))).toBeNull();
    cleanup();
    expect(turnOf(drawIt({ textDirection: 'horizontal' }))).toBeNull();
    cleanup();
    expect(turnOf(drawIt({ textDirection: 'diagonal' }))).toBeNull();
  });

  it('a turned label keeps its text, alignment along the text', () => {
    const box = label({ textDirection: 'down', align: 'right' });
    const turned = turnOf(box)!;
    expect(turned.style.justifyContent).toBe('flex-end');
    expect(turned.textContent).toBe('Label');
  });

  it('a turned readout keeps its value inside the turned box', () => {
    const turned = turnOf(readout({ textDirection: 'up' }))!;
    expect(turned.querySelector('.carbon-pv-display__value')?.textContent).toBe('1.5');
  });

  it('a turned readout places the text across it with verticalAlign', () => {
    const box = readout({ textDirection: 'down', verticalAlign: 'top' });
    expect(turnOf(box)!.style.alignItems).toBe('flex-start');
  });
});
