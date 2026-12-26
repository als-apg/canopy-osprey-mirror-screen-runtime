// A combo box or an entry with no channel (caQtDM's plain QComboBox, camera
// w-020; a caTextEntry with no channel, MAIN w-524) stays live: a choice
// shows the item, typing shows the text, as in caQtDM, and nothing is
// written (caqtdm_lib.cpp:2133-2139 connects no write for an entry with no
// channel). It is not inert and not framed; its hover says it writes
// nothing, as the check box with no channel does.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: !!address,
    value: address ? 1 : undefined,
    severity: 0,
    displayValue: address ? '1' : '',
    units: '',
    precision: 0,
    timestamp: 0,
    put: () => {
      throw new Error('no write expected');
    },
  }),
}));

const { CarbonPVDropdown, CarbonPVTextInput, NO_CHANNEL_WRITES_NOTHING } =
  await import('./CarbonWidgets.js');
const { SelfDisabledContext } = await import('../writeGate/inert.js');

function show(
  widget: React.FC<WidgetRendererProps>,
  type: WidgetRendererProps['type'],
  props: Record<string, unknown>
) {
  const reported: { off: boolean | null } = { off: null };
  const W = widget;
  const { container } = render(
    <SelfDisabledContext.Provider value={(_key, off) => (reported.off = off)}>
      <W
        id="n1"
        type={type}
        layout={{ x: 0, y: 0, width: 120, height: 24 }}
        props={props}
        isEditing={false}
        isSelected={false}
      />
    </SelfDisabledContext.Provider>
  );
  return { container, reported };
}

/** The hover a pointer on `el` shows: the nearest title, its own or an ancestor's. */
const hoverOf = (el: Element) => el.closest('[title]')?.getAttribute('title') ?? null;

afterEach(() => cleanup());

describe('a combo box with no channel', () => {
  it('is live, not inert, and its hover says it writes nothing', () => {
    const { container, reported } = show(CarbonPVDropdown, 'PVDropdown', {
      customItems: ['Mono', 'RGB'],
    });
    const field = container.querySelector('button')!;
    expect(field.getAttribute('aria-disabled')).not.toBe('true');
    expect(reported.off).not.toBe(true);
    expect(hoverOf(field)).toBe(NO_CHANNEL_WRITES_NOTHING);
  });
  it('one with a channel has no such hover', () => {
    const { container } = show(CarbonPVDropdown, 'PVDropdown', {
      customItems: ['a', 'b'],
      pvName: 'X:Y',
    });
    expect(hoverOf(container.querySelector('button')!)).not.toBe(NO_CHANNEL_WRITES_NOTHING);
  });
});

describe('an entry with no channel', () => {
  it('takes typing, writes nothing on Enter, and its hover says it writes nothing', () => {
    const { container, reported } = show(CarbonPVTextInput, 'PVTextInput', { format: 'decimal' });
    const input = container.querySelector('input')!;
    expect(input.readOnly).toBe(false);
    expect(reported.off).not.toBe(true);
    expect(hoverOf(input)).toBe(NO_CHANNEL_WRITES_NOTHING);
    fireEvent.change(input, { target: { value: '7' } });
    expect(input.value).toBe('7');
    fireEvent.keyDown(input, { key: 'Enter' });
  });
  it('one with a channel has no such hover', () => {
    const { container } = show(CarbonPVTextInput, 'PVTextInput', { pvName: 'X:Y' });
    expect(hoverOf(container.querySelector('input')!)).not.toBe(NO_CHANNEL_WRITES_NOTHING);
  });
});
