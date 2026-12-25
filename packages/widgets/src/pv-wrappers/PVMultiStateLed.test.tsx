// The multi-state LED: the colour and label of the state whose value is the
// channel's whole value, else the fallback; a white lamp without a state; the
// alarm border only when asked for.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

type State = { connected: boolean; value: unknown; severity: number; enumChoices?: string[] };
let pvState: State;
// Channels with their own state (the severity channels); any other is pvState.
let byAddress: Record<string, State> = {};

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => {
    const state = (address && byAddress[address]) || pvState;
    return {
      address: address ?? '',
      connected: state.connected,
      value: state.value,
      severity: state.severity,
      enumChoices: state.enumChoices,
    };
  },
}));

const { CarbonPVMultiStateLed } = await import('./CarbonWidgets.js');
const Led = CarbonPVMultiStateLed as React.FC<WidgetRendererProps>;

afterEach(cleanup);
beforeEach(() => {
  pvState = { connected: true, value: 1, severity: 0 };
  byAddress = {};
});

const STATES = [
  { value: 0, label: 'Closed', color: '#ff0000' },
  { value: 1, label: 'Open', color: '#00ff00' },
  { value: 5, label: 'Moving', color: '#ffff00' },
];

function show(props: Record<string, unknown>) {
  const { container } = render(
    <Led
      id="m"
      type="PVMultiStateLed"
      layout={{ x: 0, y: 0, width: 60, height: 20 }}
      isSelected={false}
      isEditing={false}
      props={{ pvName: 'DEV:STATE', states: STATES, ...props }}
    />
  );
  return container.querySelector('.carbon-pv-multi-state-led') as HTMLElement;
}

describe('PVMultiStateLed', () => {
  it('shows the state whose value is the whole value', () => {
    pvState.value = 5.7;
    const led = show({});
    expect(led.textContent).toBe('Moving');
    expect(led.style.backgroundColor).toBe('rgb(255, 255, 0)');
    expect(led.style.borderRadius).toBe('50%');
  });

  it('reads an enum string as its index', () => {
    pvState = { ...pvState, value: 'B', enumChoices: ['A', 'B'] };
    expect(show({}).textContent).toBe('Open');
  });

  it('shows the fallback for a value no state has', () => {
    pvState.value = 3;
    const led = show({ fallbackLabel: '??', fallbackColor: '#123456', square: true });
    expect(led.textContent).toBe('??');
    expect(led.style.backgroundColor).toBe('rgb(18, 52, 86)');
    expect(led.style.borderRadius).toBe('0');
    expect(show({}).textContent).toBe('Err');
  });

  it('draws a white lamp without a state, never a state colour or an empty slot', () => {
    pvState.connected = false;
    for (const square of [false, true]) {
      const led = show({ square, gradient: true, lineColor: '#000000' });
      expect(led.getAttribute('data-pv-nostate')).toBe('true');
      expect(led.textContent).toBe('');
      expect(led.style.backgroundColor).toBe('rgb(255, 255, 255)');
      expect(led.style.border).toBe('1px solid rgb(0, 0, 0)');
      expect(led.style.borderRadius).toBe(square ? '0' : '50%');
      // Unpositioned: the renderer's dashed cue on the box edge stays on top.
      expect(led.style.position).toBe('');
      cleanup();
    }
  });

  it('draws a square lost lamp one pixel inside its box, so its rim does not hide the cue', () => {
    // The renderer's dashed cue lies on the box's outer pixel; a rim on that
    // same pixel fills the dashes' gaps and reads as a solid line.
    pvState.connected = false;
    const square = show({ square: true, lineColor: '#000000' });
    expect(square.style.margin).toBe('1px');
    expect(square.style.width).toBe('58px');
    expect(square.style.height).toBe('18px');
    expect(square.style.border).toBe('1px solid rgb(0, 0, 0)');
    cleanup();
    // A round lamp's rim meets the box edge only at four points: it fills its box.
    const round = show({ square: false, lineColor: '#000000' });
    expect(round.style.margin).toBe('');
    expect(round.style.width).toBe('60px');
    cleanup();
    // With a state the lamp fills its box as before.
    pvState.connected = true;
    const lit = show({ square: true });
    expect(lit.style.margin).toBe('');
    expect(lit.style.width).toBe('60px');
  });

  it('draws the alarm border only when asked', () => {
    pvState.severity = 2;
    const plain = show({}).style.border;
    cleanup();
    const asked = show({ alarmSensitiveBorder: true }).style.border;
    expect(asked).not.toBe(plain);
  });
});

describe('PVMultiStateLed on severity channels', () => {
  const SEVERITY_STATES = [
    { value: 0, label: 'OK', color: '#00ff00' },
    { value: 1, label: 'Minor', color: '#ffff00' },
    { value: 2, label: 'Major', color: '#ff0000' },
    { value: 4, label: 'No value', color: '#888888' },
  ];

  it('shows the state of the highest severity of its channels', () => {
    byAddress = {
      A: { connected: true, value: 0, severity: 1 },
      B: { connected: true, value: 0, severity: 2 },
    };
    const led = show({ pvName: undefined, severity_channels: ['A', 'B'], states: SEVERITY_STATES });
    expect(led.textContent).toBe('Major');
  });

  it('counts a channel without a value as severity 4', () => {
    byAddress = {
      A: { connected: true, value: 0, severity: 0 },
      B: { connected: false, value: 0, severity: 0 },
    };
    const led = show({ pvName: undefined, severity_channels: ['A', 'B'], states: SEVERITY_STATES });
    expect(led.textContent).toBe('No value');
  });

  it('has no state while none of its channels has a value', () => {
    byAddress = { A: { connected: false, value: 0, severity: 0 } };
    const led = show({ pvName: undefined, severity_channels: ['A'], states: SEVERITY_STATES });
    expect(led.getAttribute('data-pv-nostate')).toBe('true');
  });
});
