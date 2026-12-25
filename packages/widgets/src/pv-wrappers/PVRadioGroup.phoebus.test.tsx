// A radio group with a `variant` is drawn as Phoebus draws its choice and
// radio widgets: a choice as buttons that fill the box, a radio list at the
// widget's font size and never scaled down; items from the channel's enum
// labels unless `itemsFromPV` is false, else from the screen, else Phoebus's
// default pair.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest } from '../writeGate/types.js';

let pvState: {
  connected: boolean;
  value: number | string | undefined;
  enumChoices: string[] | undefined;
};

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: pvState.connected,
    value: pvState.value,
    valueKind: pvState.enumChoices
      ? 'enum'
      : typeof pvState.value === 'string'
        ? 'string'
        : typeof pvState.value === 'number'
          ? 'scalar'
          : undefined,
    enumChoices: pvState.enumChoices,
    severity: 0,
    put: () => {
      throw new Error('a write must go through the gate');
    },
  }),
}));

// Loaded after the mock above, as the other widget tests load the widgets.
const { CarbonPVRadioGroup } = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const Radio = CarbonPVRadioGroup as React.FC<WidgetRendererProps>;

let runs: WriteRequest[][] = [];
const gate: WriteGateService = {
  confirmWrites: () => false,
  run: async (writes) => {
    runs.push([...writes]);
    return writes.map(() => ({
      outcome: 'confirmed' as const,
      row: 'confirmed' as const,
      code: null,
      status: null,
      detail: '',
      coalesced: false,
    }));
  },
};

afterEach(cleanup);
beforeEach(() => {
  pvState = { connected: true, value: 0, enumChoices: undefined };
  runs = [];
});

function show(props: Record<string, unknown>, size = { width: 55, height: 16 }) {
  return render(
    <WriteGate.Provider value={gate}>
      <Radio
        id="r"
        type="PVRadioGroup"
        layout={{ x: 0, y: 0, ...size }}
        isSelected={false}
        isEditing={false}
        props={{ pvName: 'DEV:PV1', ...props }}
      />
    </WriteGate.Provider>
  );
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

/** The element that sets the inline font size the caption is drawn at. */
function fontBox(text: string): HTMLElement {
  for (let el: HTMLElement | null = screen.getByText(text); el; el = el.parentElement) {
    if (el.style.fontSize) return el;
  }
  throw new Error('no element with an inline font size');
}

describe('PVRadioGroup variant radio', () => {
  it('draws a 55 x 16 list at its font size, not scaled down to fit', () => {
    const { container } = show({
      variant: 'radio',
      orientation: 'vertical',
      fontSize: 12,
      items: ['Off', 'On'],
    });
    expect(fontBox('Off').style.fontSize).toBe('12px');
    expect(fontBox('On').style.fontSize).toBe('12px');
    for (const el of container.querySelectorAll<HTMLElement>('*')) {
      expect(el.style.transform).toBe('');
    }
    const group = screen.getByRole('radiogroup');
    expect(group.style.flexDirection).toBe('column');
    expect(group.style.flexWrap).toBe('wrap');
    expect(group.style.overflow).toBe('visible');
  });

  it('checks the item of the value and writes the index of the one clicked', async () => {
    pvState.value = 0;
    show({ variant: 'radio', items: ['Off', 'On'] });
    const [off, on] = screen.getAllByRole('radio') as HTMLInputElement[];
    expect(off.checked).toBe(true);
    expect(on.checked).toBe(false);
    fireEvent.click(on);
    await flush();
    expect(runs.map((w) => w.map((r) => r.value))).toEqual([[1]]);
  });

  it('is a row unless vertical', () => {
    show({ variant: 'radio', items: ['Off', 'On'] });
    expect(screen.getByRole('radiogroup').style.flexDirection).toBe('row');
  });
});

describe('PVRadioGroup variant buttons', () => {
  it('fills the box with one button per item, the selected one in the selected colour', () => {
    pvState.value = 1;
    show(
      {
        variant: 'buttons',
        items: ['Off', 'On'],
        backgroundColor: '#d2d2d2',
        selectedColor: '#c8c8c8',
      },
      { width: 100, height: 24 }
    );
    const group = screen.getByRole('radiogroup');
    expect(group.style.width).toBe('100px');
    expect(group.style.height).toBe('24px');
    const [off, on] = screen.getAllByRole('radio');
    expect(off.getAttribute('aria-checked')).toBe('false');
    expect(on.getAttribute('aria-checked')).toBe('true');
    expect(off.style.flex).toBe('1 1 0px');
    expect(on.style.backgroundColor).toBe('rgb(200, 200, 200)');
    expect(off.style.backgroundColor).toBe('rgb(210, 210, 210)');
  });

  it('writes the text of the button clicked to a channel that is not a number', async () => {
    pvState.value = 'Off';
    show({ variant: 'buttons', items: ['Off', 'On'] }, { width: 100, height: 24 });
    expect(screen.getByText('Off').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByText('On'));
    await flush();
    expect(runs.map((w) => w.map((r) => r.value))).toEqual([['On']]);
  });
});

describe('PVRadioGroup variant items', () => {
  it('shows the enum labels of the channel', () => {
    pvState.enumChoices = ['Closed', 'Open'];
    show({ variant: 'buttons', items: ['Item 1', 'Item 2'] }, { width: 100, height: 24 });
    expect(screen.getAllByRole('radio').map((b) => b.textContent)).toEqual(['Closed', 'Open']);
  });

  it('shows the screen items when itemsFromPV is false', () => {
    pvState.enumChoices = ['Closed', 'Open'];
    show({ variant: 'radio', itemsFromPV: false, items: ['A', 'B', 'C'] });
    expect(screen.getByText('C')).toBeTruthy();
    expect(screen.queryByText('Closed')).toBeNull();
  });

  it('shows Phoebus default items when neither the channel nor the screen gives any', () => {
    show({ variant: 'radio' });
    expect(screen.getByText('Item 1')).toBeTruthy();
    expect(screen.getByText('Item 2')).toBeTruthy();
    expect(screen.queryByText('Option 1')).toBeNull();
  });
});
