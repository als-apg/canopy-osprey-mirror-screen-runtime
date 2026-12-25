// A control whose channel is served `writable: false` writes nothing on its
// gesture. It carries the read-only cue as every control whose press
// writes nothing does: the node is aria-disabled with the reason as its hover,
// and is drawn as its source draws a control its screen disables: the read-only
// frame for the controls that show a value and for a caQtDM button, faded for
// an EDM or Phoebus button. The look follows the access state live. A lost
// control keeps the lost cue alone (ND-105). A page sender of every type still
// switches its page and writes nothing: it is not framed. caQtDM shows only its
// forbidden cursor here (caqtdm_lib.cpp, updateAccessCursor).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { NOT_WRITABLE_REASON, registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';

/** Serves channels whose data a test changes while the screen is up. */
class LiveService implements PVService {
  readonly isConnected = true;
  private readonly data = new Map<string, PVData>();
  private readonly listeners = new Map<string, Set<PVListener>>();
  /** Every subscribe and unsubscribe, by channel: a widget mounted again shows here. */
  readonly calls: string[] = [];
  set(pv: string, d: Partial<PVData>): void {
    const next = { ...(this.data.get(pv) ?? { ...DISCONNECTED_PV, connected: true }), ...d };
    this.data.set(pv, next);
    for (const l of this.listeners.get(pv) ?? []) l(next);
  }
  subscribe(pv: string, listener: PVListener): () => void {
    if (!this.listeners.has(pv)) this.listeners.set(pv, new Set());
    this.listeners.get(pv)!.add(listener);
    this.calls.push(`+${pv}`);
    const d = this.data.get(pv);
    if (d) listener(d);
    return () => {
      this.calls.push(`-${pv}`);
      this.listeners.get(pv)?.delete(listener);
    };
  }
  /** Every write that reaches the channel, as `pv=value`. */
  readonly puts: string[] = [];
  put(pv: string, value: number | string | boolean): void {
    this.puts.push(`${pv}=${String(value)}`);
  }
  getSnapshot(pv: string): PVData | undefined {
    return this.data.get(pv);
  }
  connect(): void {}
  disconnect(): void {}
}

const PV = 'DEV:W';
const CHOICES = ['Zero', 'One', 'Two'];

/** The writers that write only to a number. */
const NUMBER_WRITERS = new Set(['pv-slider', 'pv-scrollbar', 'pv-spinbox']);

/** One writer of each kind, on `PV`. */
const WRITERS: Record<string, { type: string; props: Record<string, PropertyValue> }> = {
  entry: { type: 'pv-text-input', props: { pv: PV } },
  menu: { type: 'pv-enum-combobox', props: { pv: PV } },
  'choice buttons': { type: 'pv-radio-group', props: { pv: PV, variant: 'buttons' } },
  slider: { type: 'pv-slider', props: { pv: PV, minimum: 0, maximum: 10 } },
  scrollbar: { type: 'pv-scrollbar', props: { pv: PV, minimum: 0, maximum: 10 } },
  'spin box': { type: 'pv-spinbox', props: { pv: PV } },
  wheel: { type: 'pv-spinbox', props: { pv: PV, digitStepping: true } },
  toggle: { type: 'pv-toggle', props: { pv: PV } },
  'check box': { type: 'pv-checkbox', props: { pv: PV } },
  table: { type: 'waveform-table', props: { pv: PV, rows: 2, columns: 2, editable: true } },
};

function doc(node: WidgetNode, source: string): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'denied',
    metadata: { title: 'denied', source: { type: source }, size: { width: 400, height: 200 } },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 400, height: 200 },
      children: [node],
    },
  } as ScreenJSON;
}

function show(
  type: string,
  props: Record<string, PropertyValue>,
  data: Partial<PVData>,
  source = 'caqtdm-converter'
) {
  const service = new LiveService();
  const table = type === 'waveform-table';
  const number = NUMBER_WRITERS.has(type);
  service.set(PV, {
    value: table ? [1, 2, 3, 4] : 1,
    valueKind: table ? 'waveform' : number ? 'scalar' : 'enum',
    ...(number ? {} : { enumChoices: CHOICES }),
    ...data,
  });
  render(
    <PVServiceProvider service={service}>
      <ScreenRenderer
        screen={doc(
          { id: 'w', type, props, geometry: { x: 10, y: 10, width: 200, height: 60 } },
          source
        )}
      />
    </PVServiceProvider>
  );
  return service;
}

const node = () => document.querySelector<HTMLElement>('[data-node-id="w"]')!;
const framed = () => node().querySelector(':scope > [data-canopy-read-only]') !== null;
const lostCue = () => node().querySelector(':scope > [data-canopy-link-cue]') !== null;

beforeAll(() => {
  registerBuiltinWidgets();
});
const originalGetContext = HTMLCanvasElement.prototype.getContext;
beforeEach(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => {
  cleanup();
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  vi.unstubAllGlobals();
});

describe('a writer whose channel is served writable: false', () => {
  for (const [kind, { type, props }] of Object.entries(WRITERS)) {
    it(`${kind}: framed read-only, aria-disabled, the reason as hover`, () => {
      show(type, props, { writable: false });
      expect(framed()).toBe(true);
      expect(node().getAttribute('aria-disabled')).toBe('true');
      expect(node().getAttribute('title')).toBe(NOT_WRITABLE_REASON);
    });

    it(`${kind}: served writable, none of it`, () => {
      show(type, props, { writable: true });
      expect(framed()).toBe(false);
      expect(node().getAttribute('aria-disabled')).toBeNull();
    });
  }

  it('a caQtDM PV button is framed; an EDM or Phoebus one is faded, unframed', () => {
    const props = { pv: PV, pressValue: '1', label: 'Go' };
    show('pv-button', props, { writable: false });
    expect(framed()).toBe(true);
    expect(node().getAttribute('title')).toBe(NOT_WRITABLE_REASON);
    expect(Number(node().style.opacity)).toBe(1);
    for (const source of ['edl-converter', 'bob-converter']) {
      cleanup();
      show('pv-button', props, { writable: false }, source);
      expect(framed()).toBe(false);
      expect(node().getAttribute('aria-disabled')).toBe('true');
      expect(Number(node().style.opacity)).toBeLessThan(1);
    }
  });

  it('follows the access state live: denied to allowed lifts it, and back', () => {
    const service = show('pv-slider', WRITERS.slider!.props, { writable: false });
    expect(framed()).toBe(true);
    act(() => service.set(PV, { writable: true }));
    expect(framed()).toBe(false);
    expect(node().getAttribute('aria-disabled')).toBeNull();
    act(() => service.set(PV, { writable: false }));
    expect(framed()).toBe(true);
    expect(node().getAttribute('title')).toBe(NOT_WRITABLE_REASON);
  });

  it('a table keeps its widget mounted as its frame comes and goes (no resubscribe)', () => {
    const service = show('waveform-table', WRITERS.table!.props, { writable: true });
    const widget = () => node().querySelector('[data-widget="waveform-table"]');
    const first = widget();
    expect(first).not.toBeNull();
    act(() => service.set(PV, { writable: false }));
    expect(framed()).toBe(true);
    expect(widget()).toBe(first);
    act(() => service.set(PV, { writable: true }));
    expect(framed()).toBe(false);
    expect(widget()).toBe(first);
  });

  // Every host branch on the access state (selfOff, framed, the frame's inset,
  // the inert props, the focus attributes, the fade) changes props and
  // siblings in fixed slots, never the element that holds the widget: the
  // widget is not mounted again and keeps its subscription as access flips.
  const KEPT: Record<
    string,
    { type: string; props: Record<string, PropertyValue>; source?: string }
  > = {
    ...WRITERS,
    'caQtDM button': { type: 'pv-button', props: { pv: PV, pressValue: '1', label: 'Go' } },
    'EDM button': {
      type: 'pv-button',
      props: { pv: PV, pressValue: '1', label: 'Go' },
      source: 'edl-converter',
    },
    'Phoebus button': {
      type: 'pv-button',
      props: { pv: PV, pressValue: '1', label: 'Go' },
      source: 'bob-converter',
    },
  };
  for (const [kind, { type, props, source }] of Object.entries(KEPT)) {
    it(`${kind}: the widget keeps its element and its subscription as access flips`, () => {
      const service = show(type, props, { writable: true }, source);
      const held = () => node().firstElementChild;
      const first = held();
      // Its controls and drawing; Carbon's toggle redraws only its aria-hidden check mark.
      const inner = Array.from(
        first?.querySelectorAll('input, button, select, textarea, table, canvas, [role]') ?? []
      );
      expect(first).not.toBeNull();
      const calls = service.calls.length;
      for (const writable of [false, true, false]) {
        act(() => service.set(PV, { writable }));
        expect(node().getAttribute('aria-disabled')).toBe(writable ? null : 'true');
        expect(held()).toBe(first);
      }
      expect(service.calls.slice(calls)).toEqual([]);
      expect(first!.isConnected).toBe(true);
      expect(inner.filter((el) => !el.isConnected).map((el) => el.outerHTML.slice(0, 120))).toEqual(
        []
      );
    });
  }

  // The frame lies over the control's edge and lays nothing out: the widget
  // keeps the node's whole box, framed or not, so its scale, its fitted text
  // and its label stay as they were (a slider's ticks, a wheel's digits).
  for (const [kind, { type, props, source }] of Object.entries(KEPT)) {
    it(`${kind}: the widget keeps the node's whole box as access flips`, () => {
      const service = show(type, props, { writable: true }, source);
      // Every box between the node and the widget, as the host places it.
      const boxes = () => {
        const out: string[] = [];
        const held = node().firstElementChild;
        for (let el = held as HTMLElement | null; el && el !== node(); el = el.parentElement) {
          const s = el.style;
          out.push([s.left, s.top, s.width, s.height].join(','));
        }
        return out;
      };
      const allowed = boxes();
      act(() => service.set(PV, { writable: false }));
      expect(framed() || source !== undefined).toBe(true);
      expect(boxes()).toEqual(allowed);
    });
  }

  it('a camera image whose ROI channel is denied: no frame, the ROI area inert with the reason', () => {
    show(
      'live-image',
      {
        pv: 'DEV:IMG',
        roiWriteChannels: [PV, PV, PV, PV],
        roiWriteType: 'upper-left-lower-right',
      },
      { writable: false }
    );
    expect(framed()).toBe(false);
    const area = node().querySelector('[data-live-image-area]');
    expect(area?.getAttribute('title')).toBe(NOT_WRITABLE_REASON);
    expect(area?.getAttribute('aria-disabled')).toBe('true');
  });

  it('a lost one keeps the lost cue alone', () => {
    show('pv-text-input', WRITERS.entry!.props, { writable: false, connected: false });
    expect(framed()).toBe(false);
    expect(lostCue()).toBe(true);
  });
});

/** Three pages on one stack, each labelled; the sender sits above it. */
function senderScreen(type: string, props: Record<string, PropertyValue>): ScreenJSON {
  const page = (i: number): WidgetNode => ({
    id: `p${i}`,
    type: 'group',
    props: { layoutMode: 'absolute' },
    geometry: { x: 0, y: 0, width: 300, height: 80 },
    children: [
      {
        id: `p${i}-l`,
        type: 'text-label',
        props: { text: `stack page ${i}` },
        geometry: { x: 5, y: 5, width: 120, height: 20 },
      },
    ],
  });
  const sd = doc(
    { id: 'w', type, props, geometry: { x: 10, y: 10, width: 200, height: 60 } },
    'caqtdm-converter'
  );
  const stack: WidgetNode = {
    id: 'stack',
    type: 'tabs',
    props: { tabs: ['', '', ''], tabHeight: 0 },
    geometry: { x: 10, y: 100, width: 300, height: 90 },
    children: [page(0), page(1), page(2)],
  };
  return { ...sd, root: { ...sd.root, children: [...(sd.root.children ?? []), stack] } };
}

/** The stack page that shows, by its label; null when none or several do. */
function stackPage(): number | null {
  const found = Array.from(document.querySelectorAll('span'))
    .map((el) => /^stack page (\d+)$/.exec(el.textContent ?? ''))
    .filter((m): m is RegExpExecArray => m !== null);
  return found.length === 1 ? Number(found[0]![1]) : null;
}

/** Each page sender type as a caQtDM screen carries it, and the press that picks page 2. */
const SENDERS: Array<[string, string, Record<string, PropertyValue>, () => void]> = [
  [
    'radio group',
    'pv-radio-group',
    { pv: PV },
    () => fireEvent.click(screen.getAllByRole('radio')[2]!),
  ],
  [
    'choice buttons',
    'pv-radio-group',
    { pv: PV, variant: 'buttons' },
    () => fireEvent.click(screen.getAllByRole('radio')[2]!),
  ],
  [
    'choice radios',
    'pv-radio-group',
    { pv: PV, variant: 'radio' },
    () => fireEvent.click(screen.getAllByRole('radio')[2]!),
  ],
  ['menu', 'pv-enum-combobox', { pv: PV }, pickTwo],
  ['stated menu', 'pv-enum-combobox', { pv: PV, customItems: CHOICES }, pickTwo],
  [
    'button',
    'pv-button',
    { pv: PV, pressValue: '2', label: 'Go' },
    () => fireEvent.click(screen.getByRole('button', { name: 'Go' })),
  ],
];
function pickTwo() {
  fireEvent.click(screen.getByRole('combobox'));
  fireEvent.click(screen.getByRole('option', { name: 'Two' }));
}
const sends = (type: string) =>
  ({ target: 'stack', ...(type === 'pv-button' ? { page: 2 } : {}) }) as PropertyValue;
const ONLY_SWITCHES = `${NOT_WRITABLE_REASON}. This control only switches the page; it writes nothing.`;

function showSender(type: string, props: Record<string, PropertyValue>, writable: boolean) {
  const service = new LiveService();
  service.set(PV, {
    value: props.customItems === undefined ? 1 : 'One',
    valueKind: 'enum',
    enumChoices: CHOICES,
    writable,
  });
  render(
    <PVServiceProvider service={service}>
      <ScreenRenderer screen={senderScreen(type, props)} />
    </PVServiceProvider>
  );
  return service;
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

// A page sender always switches its page under a denial, of every type, one
// rule: unframed, its hover says it only switches, and the switch carries no
// write. A writer that is no page sender stays framed and inert.
describe('a page sender whose channel is served writable: false', () => {
  beforeAll(() => {
    // jsdom has no scrollIntoView; Carbon's list calls it on the highlighted option.
    Element.prototype.scrollIntoView ??= () => {};
  });

  it.each(SENDERS)(
    '%s: switches its page, unframed, says it only switches, no PUT',
    async (_, type, props, pick) => {
      const service = showSender(type, { ...props, selectsPage: sends(type) }, false);
      expect(framed()).toBe(false);
      expect(node().getAttribute('aria-disabled')).toBeNull();
      expect(document.querySelector(`[title="${ONLY_SWITCHES}"]`)).not.toBeNull();
      expect(stackPage()).toBe(0);
      pick();
      await flush();
      expect(stackPage()).toBe(2);
      expect(service.puts).toEqual([]);
    }
  );

  it.each(SENDERS)(
    '%s with no page to send: framed and inert, no PUT',
    async (_, type, props, pick) => {
      const service = showSender(type, props, false);
      expect(framed()).toBe(true);
      expect(node().getAttribute('title')).toBe(NOT_WRITABLE_REASON);
      try {
        pick();
      } catch {
        // A framed menu offers no list: nothing to pick.
      }
      await flush();
      expect(stackPage()).toBe(0);
      expect(service.puts).toEqual([]);
    }
  );

  it('served writable, the same press switches and writes: the PUT log is live', async () => {
    const service = showSender(
      'pv-radio-group',
      { pv: PV, selectsPage: sends('pv-radio-group') },
      true
    );
    fireEvent.click(screen.getAllByRole('radio')[2]!);
    await flush();
    expect(stackPage()).toBe(2);
    expect(service.puts).toEqual([`${PV}=2`]);
  });
});
