// A check box with no channel (caQtDM's plain QCheckBox, tests w-821; a
// caToggleButton with no channel, w-822, w-823) steps its own mark on a click,
// as Qt's does (QAbstractButton::click -> nextCheckState; caToggleButton is
// checkable and tristate, catogglebutton.cpp:43-44, and its click only emits
// toggleButtonSignal, catogglebutton.cpp:56, 70-74, which writes nothing with
// no channel). It writes nothing, is not inert and is not framed; its hover
// says it writes nothing.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

const channel = { connected: false, value: undefined, timestamp: 0 };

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

const { CarbonPVCheckbox, NO_CHANNEL_WRITES_NOTHING } = await import('./CarbonWidgets.js');
const { SelfDisabledContext } = await import('../writeGate/inert.js');
const Box = CarbonPVCheckbox as React.FC<WidgetRendererProps>;

function show(props: Record<string, unknown>) {
  const reported: { off: boolean | null } = { off: null };
  const { container } = render(
    <SelfDisabledContext.Provider value={(_key, off) => (reported.off = off)}>
      <Box
        id="c1"
        type="PVCheckbox"
        layout={{ x: 0, y: 0, width: 121, height: 22 }}
        props={props}
        isEditing={false}
        isSelected={false}
      />
    </SelfDisabledContext.Provider>
  );
  const input = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  return { container, input, reported };
}

afterEach(() => cleanup());

describe('a check box with no channel', () => {
  it('a plain check box (tests w-821): a click checks it, the next unchecks it', () => {
    const { input, reported } = show({ label: 'CheckBox' });
    expect(input.checked).toBe(false);
    fireEvent.click(input);
    expect(input.checked).toBe(true);
    fireEvent.click(input);
    expect(input.checked).toBe(false);
    expect(reported.off).toBe(false);
  });

  it('a caToggleButton with no channel (w-822): steps unchecked, partly, checked, unchecked', () => {
    const { input } = show({
      label: 'caToggleButton',
      onValue: 1,
      offValue: 0,
      disconnectedStyle: 'plain',
    });
    const states: (string | null)[] = [input.getAttribute('data-check-state')];
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(input);
      states.push(input.getAttribute('data-check-state'));
    }
    expect(states).toEqual(['unchecked', 'partial', 'checked', 'unchecked']);
  });

  it('is live, not inert, and its hover says it writes nothing', () => {
    const { container, input } = show({ label: 'CheckBox' });
    expect(input.getAttribute('aria-disabled')).toBeNull();
    expect(container.querySelector(`[title="${NO_CHANNEL_WRITES_NOTHING}"]`)).not.toBeNull();
  });

  it('disabled by its screen: the mark does not step', () => {
    const { input } = show({ label: 'caToggleButton', onValue: 1, offValue: 0, enabled: false });
    fireEvent.click(input);
    expect(input.getAttribute('data-check-state')).toBe('unchecked');
  });
});
