// The confirm dialog of a write on elements of a Channel Access
// CHAR array reads the channel in the numbers form, as the gate does when it
// sends: `[i] current → new` and "of N elements" count bytes, never the
// characters of the text form. A write of a whole value reads as before.
import '../test/memoryStorage.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AlarmSeverity, DISCONNECTED_PV } from '@slaclab/canopy-client';
import type {
  HareHeartbeatState,
  PVData,
  PVListener,
  PVService,
  SubscribeOptions,
  WriteOutcome,
} from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { createWriteGate } from './gate.js';
import type { ScreenWriteGate, WriteBackend } from './gate.js';
import { ScreenWriteGateProvider } from './WriteGateView.js';

const PV = 'CHAR:TEXT';
/** "hi", a NUL, "xy", padding: eight bytes, the text "hi". */
const BYTES = [104, 105, 0, 120, 121, 0, 0, 0];

function forms(bytes: number[]): { text: PVData; numbers: PVData } {
  const nul = bytes.indexOf(0);
  const text = String.fromCharCode(...(nul < 0 ? bytes : bytes.slice(0, nul)));
  const base: PVData = {
    ...DISCONNECTED_PV,
    connected: true,
    severity: AlarmSeverity.NO_ALARM,
    precision: 0,
  };
  return {
    text: { ...base, value: text, displayValue: text, valueKind: 'string' },
    numbers: {
      ...base,
      value: [...bytes],
      displayValue: bytes.join(' '),
      valueKind: 'waveform',
      charArray: true,
    },
  };
}

const CHANNEL = forms(BYTES);
const pick = (options?: SubscribeOptions) =>
  options?.charArrays === 'numbers' ? CHANNEL.numbers : CHANNEL.text;

/** The page's service: `PV` in both forms; records each subscribe's options. */
let subscribes: { pvName: string; options: SubscribeOptions | undefined }[] = [];
const service: PVService = {
  subscribe(pvName: string, listener: PVListener, options?: SubscribeOptions) {
    subscribes.push({ pvName, options });
    if (pvName === PV) listener(pick(options));
    return () => {};
  },
  getSnapshot: (pvName: string, options?: SubscribeOptions) =>
    pvName === PV ? pick(options) : undefined,
  put() {},
  connect() {},
  disconnect() {},
  isConnected: true,
};

const CONFIRMED: WriteOutcome = {
  outcome: 'confirmed',
  row: 'confirmed',
  code: null,
  status: null,
  detail: 'written',
  coalesced: false,
};
let sent: Array<[string, unknown]> = [];
const hb: HareHeartbeatState = { seen: true, binding: 'va@1' };
const backend: WriteBackend = {
  heartbeat: () => hb,
  linkUp: () => true,
  submit: (pv, value) => {
    sent.push([pv, value]);
    return Promise.resolve(CONFIRMED);
  },
  onHeartbeat: () => () => {},
  confirmWrites: () => true,
  machineLabel: () => 'VA simulator',
  // As the viewer's services.ts: the page's snapshot, in the form asked for.
  currentValue: (pv, options) => service.getSnapshot(pv, options)?.value,
  valueKind: (pv, options) => service.getSnapshot(pv, options)?.valueKind ?? null,
  error: (pv, options) => service.getSnapshot(pv, options)?.error ?? null,
};

let gate: ScreenWriteGate;
function renderDialog() {
  gate = createWriteGate(backend, { screen: 'sr/overview', rev: null });
  return render(
    <PVServiceProvider service={service}>
      <ScreenWriteGateProvider gate={gate}>
        <span />
      </ScreenWriteGateProvider>
    </PVServiceProvider>
  );
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

beforeEach(() => {
  // Carbon's modal observes its body; jsdom has no ResizeObserver.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  subscribes = [];
  sent = [];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the confirm dialog of an element write on a CHAR channel', () => {
  it('one element: the current byte, the new one and the byte count', async () => {
    renderDialog();
    void gate.run([{ pv: PV, element: { index: 1, value: 33 } }]);
    await flush();
    expect(screen.getByTestId('canopy-write-value').textContent).toBe('[1] 105 → 33');
    expect(screen.getByTestId('canopy-write-elements').textContent).toBe('of 8 elements');
    expect(subscribes).toContainEqual({ pvName: PV, options: { charArrays: 'numbers' } });
    expect(subscribes.filter((s) => s.pvName === PV && s.options === undefined)).toEqual([]);
    fireEvent.click(screen.getByTestId('canopy-write-confirm'));
    await flush();
    expect(sent).toEqual([[PV, [104, 33, 0, 120, 121, 0, 0, 0]]]);
  });

  it('several elements: each current byte, past the text NUL', async () => {
    renderDialog();
    void gate.run([
      {
        pv: PV,
        elements: [
          { index: 0, value: 72 },
          { index: 4, value: 0 },
        ],
      },
    ]);
    await flush();
    const value = screen.getByTestId('canopy-write-value').textContent ?? '';
    expect(value).toContain('[0] 104 → 72');
    expect(value).toContain('[4] 121 → 0');
    expect(screen.getByTestId('canopy-write-elements').textContent).toBe('of 8 elements');
  });

  it('a write of the whole value reads the channel without options', async () => {
    renderDialog();
    void gate.run([{ pv: PV, value: 'ok' }]);
    await flush();
    expect(subscribes.filter((s) => s.pvName === PV)).toEqual([{ pvName: PV, options: undefined }]);
    expect(document.querySelector('[data-testid="canopy-write-current"]')?.textContent).toBe('hi');
  });
});
