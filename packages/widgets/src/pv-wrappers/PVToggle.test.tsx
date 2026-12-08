// The toggle on one bit (`bit`) shows that bit and writes the current word with
// only that bit changed, and nothing while the word is not known; its `label`
// and switch colours show when set. Without them it is drawn as before.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest } from '../writeGate/types.js';
import { PhoebusAlarmContext } from '../renderMode.js';
import { EDM_ALARM_PALETTE } from '../alarm.js';

let pvState: { connected: boolean; value: number | string | undefined };

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: pvState.connected,
    value: pvState.value,
    severity: 0,
    put: () => {
      throw new Error('a write must go through the gate');
    },
  }),
}));

const { CarbonPVToggle } = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const { BIT_VALUE_UNKNOWN } = await import('./bits.js');
const Toggle = CarbonPVToggle as React.FC<WidgetRendererProps>;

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
  pvState = { connected: true, value: 0 };
  runs = [];
});

function show(props: Record<string, unknown>) {
  return render(
    <WriteGate.Provider value={gate}>
      <Toggle
        id="t"
        type="PVToggle"
        layout={{ x: 0, y: 0, width: 120, height: 24 }}
        isSelected={false}
        isEditing={false}
        props={{ pvName: 'W', ...props }}
      />
    </WriteGate.Provider>
  );
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

describe('PVToggle on one bit', () => {
  it('shows its bit and sets only it', async () => {
    pvState.value = 0b1001;
    show({ bit: 2 });
    const sw = screen.getByRole('switch');
    expect(sw.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw);
    await flush();
    expect(runs.map((w) => w.map((r) => r.value))).toEqual([[0b1101]]);
  });

  it('clears only its bit when switched off', async () => {
    pvState.value = 0b1101;
    show({ bit: 2 });
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('switch'));
    await flush();
    expect(runs.map((w) => w.map((r) => r.value))).toEqual([[0b1001]]);
  });

  it('writes nothing while the word is not a whole number', async () => {
    pvState.value = 'x';
    const { container } = show({ bit: 1 });
    fireEvent.click(screen.getByRole('switch'));
    await flush();
    expect(runs).toEqual([]);
    expect(container.textContent).toContain(BIT_VALUE_UNKNOWN);
  });
});

describe('PVToggle label and colours', () => {
  it('shows a label and its switch colours when set', () => {
    const { container } = show({
      label: 'Pump',
      foregroundColor: '#112233',
      onColor: '#00ff00',
      offColor: '#3c643c',
    });
    const label = container.querySelector('.carbon-pv-toggle__label') as HTMLElement;
    expect(label.textContent).toBe('Pump');
    expect(label.style.color).toBe('rgb(17, 34, 51)');
    const box = container.firstElementChild as HTMLElement;
    expect(box.style.getPropertyValue('--cds-support-success')).toBe('#00ff00');
    expect(box.style.getPropertyValue('--cds-toggle-off')).toBe('#3c643c');
  });

  it('without them is drawn as before', () => {
    const { container } = show({});
    expect(container.querySelector('.carbon-pv-toggle__label')).toBeNull();
    const box = container.firstElementChild as HTMLElement;
    expect(box.style.getPropertyValue('--cds-support-success')).toBe('');
    expect(box.style.getPropertyValue('--cds-toggle-off')).toBe('');
  });
});

describe('PVToggle under the Phoebus look (a slide button)', () => {
  function showPhoebus(props: Record<string, unknown>) {
    return render(
      <PhoebusAlarmContext.Provider value={EDM_ALARM_PALETTE}>
        <WriteGate.Provider value={gate}>
          <Toggle
            id="t"
            type="PVToggle"
            layout={{ x: 0, y: 0, width: 120, height: 24 }}
            isSelected={false}
            isEditing={false}
            props={{ pvName: 'W', ...props }}
          />
        </WriteGate.Provider>
      </PhoebusAlarmContext.Provider>
    );
  }

  const track = (c: HTMLElement) => c.querySelector('[data-switch-track]') as HTMLElement;
  const thumb = (c: HTMLElement) => c.querySelector('[data-switch-thumb]') as HTMLElement;

  it('fills the track in the off colour while off, the thumb at the left', () => {
    pvState.value = 0;
    const { container } = showPhoebus({ onColor: '#00a300', offColor: '#0091ff' });
    expect(track(container).style.background).toBe('rgb(0, 145, 255)');
    expect(thumb(container).style.left).toBe('0px');
  });

  it('fills the track in the on colour while on, the thumb at the right', () => {
    pvState.value = 1;
    const { container } = showPhoebus({ onColor: '#00a300', offColor: '#0091ff' });
    expect(track(container).style.background).toContain('#00a300');
    expect(track(container).style.background).not.toContain('#0091ff');
    expect(thumb(container).style.left).toBe('18px');
  });

  it('draws the label after the switch', () => {
    const { container } = showPhoebus({ label: 'Pump' });
    const box = container.firstElementChild as HTMLElement;
    expect(box.children[0]!.getAttribute('role')).toBe('switch');
    expect(box.children[1]!.textContent).toBe('Pump');
  });

  it('writes on a click as the Carbon switch does, one bit included', async () => {
    pvState.value = 0b1001;
    showPhoebus({ bit: 2 });
    const sw = screen.getByRole('switch');
    expect(sw.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw);
    await flush();
    expect(runs.map((w) => w.map((r) => r.value))).toEqual([[0b1101]]);
  });

  it('writes nothing while the word is not known, and says why', async () => {
    pvState.value = 'x';
    const { container } = showPhoebus({ bit: 1 });
    fireEvent.click(screen.getByRole('switch'));
    await flush();
    expect(runs).toEqual([]);
    expect(container.textContent).toContain(BIT_VALUE_UNKNOWN);
  });

  it('is dimmed and switches nothing while its channel is not connected', async () => {
    pvState = { connected: false, value: undefined };
    showPhoebus({ label: 'Pump' });
    const sw = screen.getByRole('switch') as HTMLButtonElement;
    expect(sw.disabled).toBe(true);
    expect(sw.style.opacity).toBe('0.4');
    fireEvent.click(sw);
    await flush();
    expect(runs).toEqual([]);
  });

  it('is not dimmed again when the screen disables it: the renderer fades the node', async () => {
    showPhoebus({ label: 'Pump', enabled: false });
    const sw = screen.getByRole('switch') as HTMLButtonElement;
    expect(sw.style.opacity).toBe('');
    fireEvent.click(sw);
    await flush();
    expect(runs).toEqual([]);
    cleanup();
    pvState = { connected: false, value: undefined };
    showPhoebus({ label: 'Pump', enabled: false });
    expect((screen.getByRole('switch') as HTMLButtonElement).style.opacity).toBe('');
  });
});
