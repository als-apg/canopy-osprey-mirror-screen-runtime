// A text entry with `showUnits` shows the channel's units after the value and
// reads a draft that still ends with them without them; with `revertOnBlur`
// it puts the channel's value back when it loses the focus with an edit Enter
// did not send, and writes nothing. Without them it behaves as before.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest } from '../writeGate/types.js';
import { PhoebusAlarmContext } from '../renderMode.js';
import { EDM_ALARM_PALETTE } from '../alarm.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: true,
    value: 5,
    displayValue: '5.00 mA',
    units: 'mA',
    precision: 2,
    enumChoices: undefined,
    severity: 0,
    put: () => {
      throw new Error('a write must go through the gate');
    },
  }),
}));

// Loaded after the mock above, as the other widget tests load the widgets.
const { CarbonPVTextInput } = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const Input = CarbonPVTextInput as React.FC<WidgetRendererProps>;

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
  runs = [];
});

function input(props: Record<string, unknown>): HTMLInputElement {
  const { container } = render(
    <WriteGate.Provider value={gate}>
      <Input
        id="e"
        type="PVTextInput"
        layout={{ x: 0, y: 0, width: 100, height: 24 }}
        isSelected={false}
        isEditing={false}
        props={{ pvName: 'DEV:PV1', ...props }}
      />
    </WriteGate.Provider>
  );
  return container.querySelector('input') as HTMLInputElement;
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

const written = () => runs.map((w) => w.map((r) => r.value));

describe('pv-text-input showUnits', () => {
  it('shows the units after the value with showUnits, and none without', () => {
    expect(input({ showUnits: true }).value).toBe('5.00 mA');
    cleanup();
    expect(input({ showUnits: false }).value).toBe('5.00');
    cleanup();
    expect(input({}).value).toBe('5.00');
  });

  it('writes a draft that still ends with the units as its number', async () => {
    const el = input({ showUnits: true });
    fireEvent.change(el, { target: { value: '6.5 mA' } });
    fireEvent.keyDown(el, { key: 'Enter' });
    await flush();
    expect(written()).toEqual([[6.5]]);
  });
});

describe('pv-text-input revertOnBlur', () => {
  it('puts the value back and writes nothing when the field loses the focus', async () => {
    const el = input({ revertOnBlur: true });
    fireEvent.change(el, { target: { value: '7' } });
    expect(el.value).toBe('7');
    fireEvent.blur(el);
    await flush();
    expect(written()).toEqual([]);
    expect(el.value).toBe('5.00');
  });

  it('still writes on Enter', async () => {
    const el = input({ revertOnBlur: true });
    fireEvent.change(el, { target: { value: '7' } });
    fireEvent.keyDown(el, { key: 'Enter' });
    await flush();
    expect(written()).toEqual([[7]]);
  });

  it('without it, leaving the field writes the typed value, as before', async () => {
    const el = input({});
    fireEvent.change(el, { target: { value: '7' } });
    fireEvent.blur(el);
    await flush();
    expect(written()).toEqual([[7]]);
  });
});

describe('pv-text-input under the Phoebus look', () => {
  function phoebusInput(props: Record<string, unknown>): HTMLInputElement {
    const { container } = render(
      <PhoebusAlarmContext.Provider value={EDM_ALARM_PALETTE}>
        <WriteGate.Provider value={gate}>
          <Input
            id="e"
            type="PVTextInput"
            layout={{ x: 0, y: 0, width: 70, height: 20 }}
            isSelected={false}
            isEditing={false}
            props={{ pvName: 'DEV:PV1', fontSize: 14, ...props }}
          />
        </WriteGate.Provider>
      </PhoebusAlarmContext.Provider>
    );
    return container.querySelector('input') as HTMLInputElement;
  }

  it('fills the box with no padding, its field inside a 1 px ring, its value placed by align and in the middle', () => {
    const el = phoebusInput({ align: 'center', valign: 'middle', backgroundColor: '#80ffff' });
    expect(el.style.height).toBe('20px');
    expect(el.style.textAlign).toBe('center');
    expect([el.style.paddingLeft, el.style.paddingTop, el.style.paddingBottom]).toEqual([
      '0px',
      '0px',
      '0px',
    ]);
    expect([el.style.borderWidth, el.style.borderStyle, el.style.backgroundClip]).toEqual([
      '1px',
      'solid',
      'padding-box',
    ]);
    expect(el.style.backgroundColor).toBe('rgb(128, 255, 255)');
  });

  it('sits in the middle without valign, and at the top or the bottom with it', () => {
    // A line of 14 px Liberation Sans is 16.1 px: 1.9 px left in a 20 px box inside its 1 px ring.
    expect(phoebusInput({}).style.paddingBottom).toBe('0px');
    cleanup();
    expect(parseFloat(phoebusInput({ valign: 'top' }).style.paddingBottom)).toBeCloseTo(1.9, 5);
    cleanup();
    expect(parseFloat(phoebusInput({ valign: 'bottom' }).style.paddingTop)).toBeCloseTo(1.9, 5);
  });

  it('adds no spacing between its characters, so as many fit as in Phoebus', () => {
    expect(phoebusInput({}).style.letterSpacing).toBe('0');
  });

  it('still writes on Enter', async () => {
    const el = phoebusInput({ align: 'center' });
    fireEvent.change(el, { target: { value: '7' } });
    fireEvent.keyDown(el, { key: 'Enter' });
    await flush();
    expect(written()).toEqual([[7]]);
  });
});

describe('stacked pv-text-inputs under the Phoebus look', () => {
  it('stay separate fields: the background ends inside the ring of each', () => {
    const { container } = render(
      <PhoebusAlarmContext.Provider value={EDM_ALARM_PALETTE}>
        <WriteGate.Provider value={gate}>
          {[0, 30].map((y) => (
            <Input
              key={y}
              id={`e${y}`}
              type="PVTextInput"
              layout={{ x: 0, y, width: 50, height: 30 }}
              isSelected={false}
              isEditing={false}
              props={{ pvName: 'DEV:PV1', fontSize: 14, backgroundColor: '#80ffff' }}
            />
          ))}
        </WriteGate.Provider>
      </PhoebusAlarmContext.Provider>
    );
    for (const el of container.querySelectorAll('input')) {
      expect(el.style.height).toBe('30px');
      expect(el.style.backgroundClip).toBe('padding-box');
      expect(el.style.borderWidth).toBe('1px');
    }
  });
});
