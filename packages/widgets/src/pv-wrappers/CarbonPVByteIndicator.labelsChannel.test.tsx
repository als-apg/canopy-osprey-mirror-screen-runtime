// A byte indicator with a `labelsChannel` names its bits from that channel's enum
// state labels as caQtDM's caBitnames does — indexed by absolute bit (`i + shift`,
// cabitnames.cpp:75-84), a bit beyond the labels showing its number, a names channel
// that never connected showing bit numbers and one lost keeping its last labels
// (cabitnames.cpp:41-46) — without the no-state look, which follows `pvName` only.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

const pvs = vi.hoisted(() => ({ current: {} as Record<string, Record<string, unknown>> }));
vi.mock('@slaclab/canopy-react', () => ({
  usePV: (name: string | undefined) => ({
    address: name ?? '',
    connected: false,
    value: undefined,
    displayValue: '',
    severity: AlarmSeverity.NO_ALARM,
    units: '',
    put: vi.fn(),
    ...(name !== undefined ? pvs.current[name] : undefined),
  }),
}));

const { CarbonPVByteIndicator } = await import('./CarbonWidgets.js');

afterEach(() => {
  cleanup();
  pvs.current = {};
});

const C = CarbonPVByteIndicator as React.FC<WidgetRendererProps>;

function element(props: Record<string, unknown>) {
  return (
    <C
      {...({
        id: 'w-1',
        type: 'PVByteIndicator',
        layout: { x: 0, y: 0, width: 40, height: 160 },
        props: { orientation: 'vertical', square: true, ...props },
        isSelected: false,
        isEditing: false,
      } as unknown as WidgetRendererProps)}
    />
  );
}

const labelsOf = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>('.carbon-pv-byte__label')].map(
    (el) => el.textContent
  );

const word = { connected: true, value: 0 };

describe('byte indicator bit names from a labelsChannel', () => {
  it('takes the enum labels from index shift onward', () => {
    pvs.current = {
      'B:WORD': word,
      'B:NAMES': { connected: true, enumChoices: ['a', 'b', 'c', 'd', 'e', 'f'] },
    };
    const { container } = render(
      element({ pvName: 'B:WORD', labelsChannel: 'B:NAMES', numBits: 3, startBit: 2 })
    );
    expect(labelsOf(container)).toEqual(['c', 'd', 'e']);
  });

  it('shows the bit number past the last label, and an empty label as empty', () => {
    pvs.current = {
      'B:WORD': word,
      'B:NAMES': { connected: true, enumChoices: ['a', '', 'c'] },
    };
    const { container } = render(
      element({ pvName: 'B:WORD', labelsChannel: 'B:NAMES', numBits: 5, startBit: 0 })
    );
    expect(labelsOf(container)).toEqual(['a', '', 'c', '3', '4']);
  });

  it('shows bit numbers while the names channel has never connected, without the no-state look', () => {
    pvs.current = { 'B:WORD': word };
    const { container } = render(
      element({ pvName: 'B:WORD', labelsChannel: 'B:NAMES', numBits: 3, startBit: 2 })
    );
    expect(labelsOf(container)).toEqual(['2', '3', '4']);
    expect(container.querySelector('[data-pv-nostate]')).toBeNull();
  });

  it('keeps the last labels when the names channel is lost', () => {
    pvs.current = {
      'B:WORD': word,
      'B:NAMES': { connected: true, enumChoices: ['x', 'y', 'z'] },
    };
    const props = { pvName: 'B:WORD', labelsChannel: 'B:NAMES', numBits: 3, startBit: 0 };
    const { container, rerender } = render(element(props));
    expect(labelsOf(container)).toEqual(['x', 'y', 'z']);
    pvs.current = { 'B:WORD': word, 'B:NAMES': { connected: false } };
    rerender(element(props));
    expect(labelsOf(container)).toEqual(['x', 'y', 'z']);
    expect(container.querySelector('[data-pv-nostate]')).toBeNull();
  });

  it('lets static labels win when both are set', () => {
    pvs.current = {
      'B:WORD': word,
      'B:NAMES': { connected: true, enumChoices: ['a', 'b', 'c', 'd'] },
    };
    const { container } = render(
      element({
        pvName: 'B:WORD',
        labelsChannel: 'B:NAMES',
        labels: ['s0', 's1'],
        numBits: 2,
        startBit: 2,
      })
    );
    expect(labelsOf(container)).toEqual(['s0', 's1']);
  });

  it('draws no labels with neither labels nor a labelsChannel', () => {
    pvs.current = { 'B:WORD': word };
    const { container } = render(element({ pvName: 'B:WORD', numBits: 3 }));
    expect(labelsOf(container)).toEqual([]);
  });
});
