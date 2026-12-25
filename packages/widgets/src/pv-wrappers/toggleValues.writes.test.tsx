// What a check box with values of its own writes, and what it then shows. A value
// stated on the widget is read by the channel's kind: text on a string channel, a
// state's label, else its number, on an enum channel.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService } from '../writeGate/types.js';

interface Channel {
  value: unknown;
  valueKind: string;
  enumChoices?: string[];
}
let channel: Channel;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: true,
    severity: 0,
    precision: 0,
    displayValue: String(channel.value),
    timestamp: 0,
    ...channel,
    put: () => {
      throw new Error('a write must go through the gate');
    },
  }),
}));

const { CarbonPVCheckbox } = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');

let sent: unknown[] = [];
const gate: WriteGateService = {
  confirmWrites: () => false,
  run: async (writes, options) => {
    sent.push(...writes.map((w) => w.value));
    sent.push(...((await options?.tail) ?? []).map((w) => w.value));
    return [];
  },
};
beforeEach(() => {
  sent = [];
});
afterEach(cleanup);

function show(Widget: unknown, on: Channel, props: Record<string, unknown>) {
  channel = on;
  const W = Widget as React.FC<WidgetRendererProps>;
  const element = () => (
    <WriteGate.Provider value={gate}>
      <W
        id="c"
        type="PVCheckbox"
        layout={{ x: 0, y: 0, width: 100, height: 24 }}
        isSelected={false}
        isEditing={false}
        props={{ pvName: 'P', controlPV: 'P', readbackPV: 'P', ...props }}
      />
    </WriteGate.Provider>
  );
  const view = render(element());
  const target = () => view.container.querySelector<HTMLElement>('input, button')!;
  return {
    target,
    click: async () => {
      fireEvent.pointerDown(target(), { button: 0, pointerId: 1 });
      fireEvent.pointerUp(window, { button: 0, pointerId: 1 });
      fireEvent.click(target(), { detail: 1 });
      await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    },
    /** The channel's next readback. */
    reads: (value: unknown) => {
      channel = { ...on, value };
      view.rerender(element());
    },
    mark: () => {
      const box = target() as HTMLInputElement;
      return box.indeterminate ? 'partial' : box.checked ? 'checked' : 'unchecked';
    },
  };
}

const enumOf = (value: number, ...enumChoices: string[]): Channel => ({
  value,
  valueKind: 'enum',
  enumChoices,
});
const text = (value: string): Channel => ({ value, valueKind: 'string' });

describe('a three-state box', () => {
  it('writes state labels that start with a digit, and shows the state it wrote', async () => {
    const box = show(CarbonPVCheckbox, enumOf(0, '1 Hz', '10 Hz', 'Off'), {
      onValue: '10 Hz',
      offValue: '1 Hz',
    });
    expect(box.mark()).toBe('unchecked');
    await box.click();
    expect(sent).toEqual(['10 Hz']);
    box.reads(1);
    expect(box.mark()).toBe('checked');
    await box.click();
    expect(sent).toEqual(['10 Hz', '1 Hz']);
  });

  it('reads a label that is itself integer text as the label, in what it writes and shows', async () => {
    // Label "10" is state 1; "0" is the label of state 2, not state 0.
    const box = show(CarbonPVCheckbox, enumOf(2, 'Idle', '10', '0'), {
      onValue: '10',
      offValue: '0',
    });
    expect(box.mark()).toBe('unchecked');
    await box.click();
    expect(sent).toEqual(['10']);
    box.reads(1);
    expect(box.mark()).toBe('checked');
    box.reads(0);
    expect(box.mark()).toBe('partial');
  });

  it.each([
    // on value, off value, what a click writes on an enum channel of three states
    ['1', '0', ['1']],
    [' 1 ', '0', ['1']],
    ['On', 'Off', ['On']],
    ['On ', 'Off', ['On']],
    ['2', 'Off', ['2']],
    ['3', '0', []],
    ['7', '0', []],
    ['-1', '0', []],
    ['2.5', '0', []],
    ['12abc', '0', []],
    ['foo', 'Off', []],
    ['On', 'foo', []],
    [' ', 'Off', []],
  ])('on %j, off %j writes %j on an enum channel', async (onValue, offValue, writes) => {
    // The label of state 1 carries a blank: labels are compared trimmed.
    const box = show(CarbonPVCheckbox, enumOf(0, 'Off', 'On ', 'Fault'), { onValue, offValue });
    await box.click();
    expect(sent).toEqual(writes);
    expect(box.target().getAttribute('aria-disabled')).toBe(writes.length === 0 ? 'true' : null);
  });

  it.each([
    ['10 Hz', 'x', ['10 Hz']],
    ['2.5', 'x', ['2.5']],
    ['12abc', 'x', ['12abc']],
    ['0x1', 'x', ['0x1']],
    [' RUN ', 'x', ['RUN']],
    ['1', '0', ['1']],
    [' ', 'x', []],
    ['RUN', '', []],
  ])('on %j, off %j writes %j on a string channel', async (onValue, offValue, writes) => {
    const box = show(CarbonPVCheckbox, text('x'), { onValue, offValue });
    // A string channel's box is partly checked: the first click checks it.
    expect(box.mark()).toBe('partial');
    await box.click();
    expect(sent).toEqual(writes);
    expect(box.target().getAttribute('aria-disabled')).toBe(writes.length === 0 ? 'true' : null);
  });

  it.each([
    ['5', '3', [5]],
    ['10 Hz', '0', []],
    ['2.5', '0', []],
    ['foo', '0', []],
  ])('on %j, off %j writes %j on a scalar channel', async (onValue, offValue, writes) => {
    const box = show(CarbonPVCheckbox, { value: 3, valueKind: 'scalar' }, { onValue, offValue });
    await box.click();
    expect(sent).toEqual(writes);
  });
});
