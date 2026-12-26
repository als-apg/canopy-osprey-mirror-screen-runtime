// waveform-table on a Channel Access CHAR array, read through the real SDK:
// `usePV` and `PVServiceProvider` from canopy-react and a `PVService` serving
// canopy's two forms of a CHAR array — the text (cut at the first NUL) by
// default, the bytes (`charArray: true`) to a subscriber that asked for
// `charArrays: 'numbers'`.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { AlarmSeverity, DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService, SubscribeOptions } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { CarbonPVTextInput } from '../pv-wrappers/CarbonWidgets.js';
import { WriteGate } from '../writeGate/WriteGate.js';
import type { WriteGateService, WriteRequest } from '../writeGate/types.js';
import { NOT_WRITABLE_ATTR } from '../writeGate/inert.js';
import { NOT_WRITABLE_REASON } from '../writeGate/useGatedWrite.js';
import { WaveformTable } from './WaveformTable.js';
import { createTableMenuHandle } from './tableMenuBridge.js';

const Table = WaveformTable as React.FC<WidgetRendererProps>;
const TextInput = CarbonPVTextInput as React.FC<WidgetRendererProps>;

const PV = 'ca://CHAR:TEXT';
/** "hi", a NUL, "xy", padding: the text form is "hi". */
const BYTES = [104, 105, 0, 120, 121, 0, 0, 0];

/** A service holding CHAR arrays, recording the options each subscribe carried. */
class CharArrayService implements PVService {
  readonly subscribes: { pvName: string; options: SubscribeOptions | undefined }[] = [];
  private readonly forms = new Map<string, { text: PVData; numbers: PVData }>();

  constructor(channels: Record<string, { bytes: number[]; writable?: boolean | null }>) {
    for (const [name, { bytes, writable }] of Object.entries(channels)) {
      const nul = bytes.indexOf(0);
      const text = String.fromCharCode(...(nul < 0 ? bytes : bytes.slice(0, nul)));
      const base: PVData = {
        ...DISCONNECTED_PV,
        connected: true,
        severity: AlarmSeverity.NO_ALARM,
        precision: 0,
        writable,
      };
      this.forms.set(name, {
        text: { ...base, value: text, displayValue: text, valueKind: 'string' },
        numbers: {
          ...base,
          value: [...bytes],
          displayValue: bytes.join(' '),
          valueKind: 'waveform',
          charArray: true,
        },
      });
    }
  }

  private data(pvName: string, options?: SubscribeOptions): PVData | undefined {
    const forms = this.forms.get(pvName);
    if (!forms) return undefined;
    return options?.charArrays === 'numbers' ? forms.numbers : forms.text;
  }

  subscribe(pvName: string, listener: PVListener, options?: SubscribeOptions): () => void {
    this.subscribes.push({ pvName, options });
    const data = this.data(pvName, options);
    if (data) listener(data);
    return () => {};
  }
  getSnapshot(pvName: string, options?: SubscribeOptions): PVData | undefined {
    return this.data(pvName, options);
  }
  put(): void {}
  connect(): void {}
  disconnect(): void {}
  get isConnected(): boolean {
    return true;
  }
}

let runs: WriteRequest[][] = [];
const WRITES_ON = { disabled: false, reason: null };
const gate: WriteGateService = {
  confirmWrites: () => false,
  writes: () => WRITES_ON,
  subscribeWrites: () => () => {},
  refused: () => {},
  run: (writes) => {
    runs.push([...writes]);
    return Promise.resolve([]);
  },
};

const LAYOUT = { x: 0, y: 0, width: 300, height: 200 } as WidgetRendererProps['layout'];

function draw(service: PVService, children: React.ReactNode) {
  return render(
    <PVServiceProvider service={service}>
      <WriteGate.Provider value={gate}>{children}</WriteGate.Provider>
    </PVServiceProvider>
  );
}

function table(id: string, props: Record<string, unknown>) {
  return (
    <Table
      id={id}
      type={'waveform-table' as WidgetRendererProps['type']}
      layout={LAYOUT}
      props={props as WidgetRendererProps['props']}
      isSelected={false}
      isEditing={false}
    />
  );
}

function cellTexts(container: HTMLElement): string[] {
  return [...container.querySelectorAll<HTMLElement>('td[data-cell]')].map(
    (td) => td.textContent ?? ''
  );
}

beforeEach(() => {
  runs = [];
});
afterEach(() => cleanup());

describe('waveform-table on a CHAR array', () => {
  it('asks for the numbers form; a pv-text-input on the same channel does not', () => {
    const service = new CharArrayService({ [PV]: { bytes: BYTES } });
    const { container } = draw(
      service,
      <>
        {table('t', { pv: PV, rows: 1, columns: 8 })}
        <TextInput
          id="in"
          type={'PVTextInput' as WidgetRendererProps['type']}
          layout={LAYOUT}
          props={{ pvName: PV } as WidgetRendererProps['props']}
          isSelected={false}
          isEditing={false}
        />
      </>
    );
    const forms = service.subscribes.filter((s) => s.pvName === PV).map((s) => s.options);
    expect(forms).toContainEqual({ charArrays: 'numbers' });
    expect(forms).toContain(undefined);
    expect(forms).toHaveLength(2);
    // The table shows the bytes, NUL included; the entry the text.
    expect(cellTexts(container)).toEqual(['104', '105', '0', '120', '121', '0', '0', '0']);
    expect(container.querySelector<HTMLInputElement>('input:not([data-cell-editor])')?.value).toBe(
      'hi'
    );
  });

  it("format 'string' shows the bytes as characters", () => {
    const service = new CharArrayService({ [PV]: { bytes: [65, 66, 67, 68] } });
    const { container } = draw(
      service,
      table('t', { pv: PV, rows: 1, columns: 4, format: 'string' })
    );
    expect(cellTexts(container)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('served writable: false offers no edit, no paste, and the not-writable cue', () => {
    const service = new CharArrayService({ [PV]: { bytes: BYTES, writable: false } });
    const handle = createTableMenuHandle();
    const { container } = draw(
      service,
      table('t', { pv: PV, rows: 1, columns: 8, editable: true, menuHandle: handle })
    );
    const cell = container.querySelector<HTMLElement>('td[data-cell="0"]')!;
    fireEvent.doubleClick(cell);
    expect(container.querySelector('input[data-cell-editor]')).toBeNull();
    expect(container.querySelector('[data-editable]')).toBeNull();
    expect(handle.paste).toBeNull();
    const root = container.querySelector<HTMLElement>('[data-widget="waveform-table"]')!;
    expect(root.getAttribute(NOT_WRITABLE_ATTR)).toBe('true');
    expect(root.getAttribute('title')).toBe(NOT_WRITABLE_REASON);
    expect(runs).toEqual([]);
  });
});
