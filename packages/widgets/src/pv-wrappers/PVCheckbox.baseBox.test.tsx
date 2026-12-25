// pv-checkbox `backgroundColor` and `disconnectedStyle` (caQtDM caToggleButton).
// backgroundColor is the palette Base box drawn under the box and its text
// (catogglebutton.cpp:210-231, the QCheckBox stylesheet background of
// setColors, 90-114). disconnectedStyle 'toggle' draws the box and its label
// white on white (setColors(white, white)); 'plain' draws the box as when
// connected, the renderer's whole-widget cue marks it. Absent, nothing changes.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let channel: { connected: boolean; value: number | undefined; timestamp: number };

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    severity: 0,
    displayValue: '',
    units: '',
    precision: 0,
    ...channel,
    put: () => {
      throw new Error('no write expected');
    },
  }),
}));

const { CarbonPVCheckbox } = await import('./CarbonWidgets.js');
const Box = CarbonPVCheckbox as React.FC<WidgetRendererProps>;

function draw(props: Record<string, unknown>) {
  const { container } = render(
    <Box
      id="c1"
      type="PVCheckbox"
      layout={{ x: 0, y: 0, width: 120, height: 24 }}
      props={{ pvName: 'TST:BIT', label: 'Enable', ...props }}
      isEditing={false}
      isSelected={false}
    />
  );
  const root = container.firstElementChild as HTMLElement;
  return { container, root };
}

/** The innermost span carrying the label text. */
function labelOf(container: HTMLElement): HTMLElement {
  return Array.from(container.querySelectorAll('span'))
    .filter((s) => s.textContent === 'Enable')
    .at(-1) as HTMLElement;
}

afterEach(() => cleanup());

describe('pv-checkbox backgroundColor', () => {
  it('fills the widget under the box and its text', () => {
    channel = { connected: true, value: 1, timestamp: 1 };
    const { root } = draw({ backgroundColor: '#f0f0f0', foregroundColor: '#000000' });
    expect(root.style.backgroundColor).toBe('rgb(240, 240, 240)');
  });

  it('keeps the fill while disconnected with no disconnectedStyle', () => {
    channel = { connected: false, value: undefined, timestamp: 0 };
    const { root, container } = draw({ backgroundColor: '#f0f0f0' });
    expect(root.style.backgroundColor).toBe('rgb(240, 240, 240)');
    expect(container.querySelector('.carbon-pv-checkbox__nostate')).not.toBeNull();
  });

  it('draws no fill without the field', () => {
    channel = { connected: true, value: 1, timestamp: 1 };
    const { root } = draw({});
    expect(root.style.backgroundColor).toBe('');
  });
});

describe('pv-checkbox disconnectedStyle', () => {
  it("'toggle' draws its label white on white, its box still drawn", () => {
    channel = { connected: false, value: undefined, timestamp: 0 };
    const { root, container } = draw({
      disconnectedStyle: 'toggle',
      backgroundColor: '#f0f0f0',
      foregroundColor: '#000000',
    });
    expect(root.style.backgroundColor).toBe('white');
    const label = labelOf(container);
    expect(label.style.color).toBe('white');
    // The style sheet sets only background-color and color
    // (catogglebutton.cpp:96-104), so the style still draws the check box's
    // indicator: the box stays visible, the label is white on white.
    const box = container.querySelector('.carbon-pv-checkbox__nostate') as HTMLElement;
    expect(box.style.border).not.toContain('white');
    expect(box.style.border).toMatch(/^1px dashed /);
    // On the white face in every theme: a fixed grey at 3.3:1 to white, never a theme
    // token that resolves to a light grey (#e0e0e0, 1.3:1).
    expect(box.style.borderColor).toBe('rgb(141, 141, 141)');
    expect(root.getAttribute('data-pv-nostate')).toBe('true');
  });

  it("'toggle' draws as usual while connected", () => {
    channel = { connected: true, value: 0, timestamp: 1 };
    const { root, container } = draw({
      disconnectedStyle: 'toggle',
      backgroundColor: '#f0f0f0',
      foregroundColor: '#000000',
    });
    expect(root.style.backgroundColor).toBe('rgb(240, 240, 240)');
    const label = labelOf(container);
    expect(label.style.color).toBe('rgb(0, 0, 0)');
  });

  it("'plain' draws the box as when connected, not the empty no-state box", () => {
    channel = { connected: false, value: undefined, timestamp: 0 };
    const { root, container } = draw({ disconnectedStyle: 'plain' });
    expect(container.querySelector('.carbon-pv-checkbox__nostate')).toBeNull();
    const input = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.disabled).toBe(false);
    expect(input.checked).toBe(false);
    expect(root.getAttribute('data-pv-nostate')).toBe('true');
    // Nothing to write to: a click writes nothing (the mock throws on put).
    fireEvent.click(input);
  });

  it('without the field a disconnected box stays the empty no-state box', () => {
    channel = { connected: false, value: undefined, timestamp: 0 };
    const { container } = draw({});
    expect(container.querySelector('.carbon-pv-checkbox__nostate')).not.toBeNull();
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
  });
});
