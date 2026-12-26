// A control on one bit (`bit`) of an enum channel: a push or toggle button, a
// check box and a toggle switch write the number with their bit changed when it
// is that of one of the channel's states, and else nothing, saying why.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService } from '../writeGate/types.js';

interface Channel {
  connected?: boolean;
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
    ...channel,
    put: () => {
      throw new Error('a write must go through the gate');
    },
  }),
}));

const { CarbonPVButton, CarbonPVCheckbox, CarbonPVToggle } = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const { SelfDisabledContext } = await import('../writeGate/inert.js');
const { valueToSend } = await import('../writeGate/types.js');

/** What the gate sends: each write's value over the channel's value when it is sent. */
let sent: unknown[] = [];
let told: Map<string, string | null>;
const gate: WriteGateService = {
  confirmWrites: () => false,
  run: async (writes, options) => {
    for (const w of [...writes, ...((await options?.tail) ?? [])]) {
      const value = valueToSend(w, channel.value);
      if (value === null) break;
      sent.push(value);
      channel = { ...channel, value };
    }
    return [];
  },
};
beforeEach(() => {
  sent = [];
  told = new Map();
});
afterEach(cleanup);

const NO_STATE = 'With this bit changed the value is no state of the channel, so it is not written';
const states = (value: number, count: number | null): Channel => ({
  value,
  valueKind: 'enum',
  ...(count === null ? {} : { enumChoices: ['Off', 'On', 'Fault', 'Test', 'x'].slice(0, count) }),
});

function show(Widget: unknown, on: Channel, props: Record<string, unknown>) {
  channel = on;
  const W = Widget as React.FC<WidgetRendererProps>;
  render(
    <SelfDisabledContext.Provider
      value={(key, disabled, reason) => void (disabled ? told.set(key, reason) : told.delete(key))}
    >
      <WriteGate.Provider value={gate}>
        <W
          id="c"
          type="PVButton"
          layout={{ x: 0, y: 0, width: 100, height: 24 }}
          isSelected={false}
          isEditing={false}
          props={{ pvName: 'P', controlPV: 'P', readbackPV: 'P', label: 'c', ...props }}
        />
      </WriteGate.Provider>
    </SelfDisabledContext.Provider>
  );
  return document.querySelector<HTMLElement>('input, button')!;
}

async function gesture(el: HTMLElement) {
  fireEvent.pointerDown(el, { button: 0, pointerId: 1 });
  fireEvent.pointerUp(window, { button: 0, pointerId: 1 });
  fireEvent.click(el, { detail: 1 });
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
}

const FLIPS: [string, unknown, Record<string, unknown>][] = [
  ['toggle button', CarbonPVButton, { buttonType: 'toggle' }],
  ['check box', CarbonPVCheckbox, {}],
  ['toggle switch', CarbonPVToggle, {}],
];

describe.each(FLIPS)('a %s on one bit of an enum channel', (_, Widget, props) => {
  it.each([
    [0, 0, 2, 1],
    [1, 0, 2, 0],
    [1, 1, 4, 3],
    [2, 1, 3, 0],
  ])('from state %i, bit %i of %i states, writes %i', async (from, bit, count, to) => {
    const el = show(Widget, states(from, count), { ...props, bit });
    expect(el.getAttribute('aria-disabled')).toBeNull();
    await gesture(el);
    expect(sent).toEqual([to]);
    expect(told.size).toBe(0);
  });

  it.each([
    ['1 with bit 1 is 3', 1, 1, 2],
    ['1 with bit 1 is 3, one past the last of three', 1, 1, 3],
    ['0 with bit 31', 0, 31, 2],
    ['a channel that lists no states', 0, 0, null],
  ])('writes nothing and says why: %s', async (_name, from, bit, count) => {
    const el = show(Widget, states(from, count), { ...props, bit });
    await gesture(el);
    expect(sent).toEqual([]);
    expect(el.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(el.getAttribute('aria-describedby')!)?.textContent).toBe(
      NO_STATE
    );
    expect([...told.values()]).toEqual([NO_STATE]);
  });
});

describe('a push button on one bit of an enum channel', () => {
  const push = (extra: Record<string, unknown>) => ({ buttonType: 'push', ...extra });

  it.each([
    ['no press value sets the bit', 0, 2, { bit: 0 }, [1]],
    ['a press value of 0 clears it', 1, 2, { bit: 0, pressValue: 0 }, [0]],
    ['a press value sets the bit, though it is no state', 0, 2, { bit: 0, pressValue: 5 }, [1]],
    ['a press and its release', 0, 2, { bit: 0, pressValue: 1, releaseValue: 0 }, [1, 0]],
    ['a release only', 1, 2, { bit: 0, writesOnPress: false, releaseValue: 0 }, [0]],
  ])('%s', async (_, from, count, props, writes) => {
    await gesture(show(CarbonPVButton, states(from, count), push(props)));
    expect(sent).toEqual(writes);
  });

  it.each([
    ['the press is no state', 1, 3, { bit: 1 }],
    ['the release is no state', 1, 3, { bit: 1, pressValue: 0, releaseValue: 1 }],
    ['the press is no state, its release is', 1, 3, { bit: 1, pressValue: 1, releaseValue: 0 }],
    ['a release only is no state', 1, 3, { bit: 1, writesOnPress: false, releaseValue: 1 }],
    ['the channel lists no states', 0, null, { bit: 0 }],
    ['the channel lists none, with a release', 0, null, { bit: 0, pressValue: 1, releaseValue: 0 }],
  ])('writes nothing at all: %s', async (_, from, count, props) => {
    const el = show(CarbonPVButton, states(from, count), push(props));
    await gesture(el);
    expect(sent).toEqual([]);
    expect([...told.values()]).toEqual([NO_STATE]);
  });

  it('signedWord means nothing there: bit 31 is no state, bit 0 is written as any other', async () => {
    const props = { buttonType: 'toggle', signedWord: true };
    await gesture(show(CarbonPVButton, states(0, 2), { ...props, bit: 31 }));
    expect(sent).toEqual([]);
    cleanup();
    await gesture(show(CarbonPVButton, states(0, 2), { ...props, bit: 0 }));
    expect(sent).toEqual([1]);
  });

  it('a state with an empty label is a state', async () => {
    await gesture(
      show(
        CarbonPVButton,
        { value: 0, valueKind: 'enum', enumChoices: ['Off', ''] },
        push({ bit: 0 })
      )
    );
    expect(sent).toEqual([1]);
    expect(screen.getByRole('button').getAttribute('aria-disabled')).toBeNull();
  });
});
