// The restore offers of the setpoint widgets, on screens drawn by the real
// renderer: which control answers for a recorded value, with which write, and
// every reason for which one refuses. Nothing is written anywhere: the PV
// service and the gate are fakes, and an offer must reach neither.
//
// The renderer lives in the runtime package, which reads this package by
// name; the mock below gives it this source, so both share one set of
// contexts. Its path is a value, not a literal, because the runtime's files
// are outside this package's TypeScript project.

import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { LiveRegistry, LiveRegistryContext } from './liveRegistry.js';
import type { RecordedSetpoint, RestoreAnswer, RestoreRow } from './restoreOffer.js';
import { Staging, createStagingStore } from '../staging/staging.js';
import type { StagingStore } from '../staging/staging.js';
import { WriteGate } from '../writeGate/WriteGate.js';
import type {
  PasswordRequest,
  WriteGateService,
  WriteRequest,
  WritesState,
} from '../writeGate/types.js';
import { registerBuiltinWidgets } from '../registry/registerBuiltins.js';

vi.mock('@slaclab/canopy-screen-widgets', () => import('../index.js'));

// jsdom has no PointerEvent: a mouse event carries the pointer's position.
if (!('PointerEvent' in window)) {
  Object.assign(window, { PointerEvent: MouseEvent });
}

const RENDERER = decodeURIComponent(
  new URL('../../../runtime/src/render/ScreenRenderer.tsx', import.meta.url).pathname
);

interface TestNode {
  id: string;
  type: string;
  props: Record<string, unknown>;
  geometry: { x: number; y: number; width: number; height: number };
  children?: TestNode[];
}

let ScreenRenderer: ComponentType<{
  screen: unknown;
  resolveScreen?: (ref: string) => Promise<unknown>;
}>;
beforeAll(async () => {
  registerBuiltinWidgets();
  ({ ScreenRenderer } = (await import(/* @vite-ignore */ RENDERER)) as {
    ScreenRenderer: typeof ScreenRenderer;
  });
});

/** Channels a test sets and changes. Every put is a failure. */
class FakeService implements PVService {
  readonly isConnected = true;
  readonly put = vi.fn();
  private readonly data = new Map<string, PVData>();
  private readonly listeners = new Map<string, Set<PVListener>>();
  set(pv: string, data: Partial<PVData>): void {
    // A source states the kind of value a connected channel holds.
    const valueKind =
      data.enumChoices !== undefined
        ? 'enum'
        : typeof data.value === 'string'
          ? 'string'
          : 'scalar';
    const next = { ...DISCONNECTED_PV, connected: true, valueKind, ...data } as PVData;
    this.data.set(pv, next);
    for (const l of this.listeners.get(pv) ?? []) l(next);
  }
  subscribe(pv: string, listener: PVListener): () => void {
    const set = this.listeners.get(pv) ?? new Set();
    this.listeners.set(pv, set.add(listener));
    const now = this.data.get(pv);
    if (now) listener(now);
    return () => set.delete(listener);
  }
  getSnapshot(pv: string): PVData | undefined {
    return this.data.get(pv);
  }
  connect(): void {}
  disconnect(): void {}
}

const HASH = {
  algorithm: 'sha-256',
  salt: '012bc6799943663ba590f80a501991b8',
  digest: '83dec332b79b0643a902f6720757b62eea0482a9ea87a5453bb4b5389c52e0f3',
};

let service: FakeService;
let registry: LiveRegistry;
let staging: StagingStore;
let asked: PasswordRequest[];
let password: boolean;
let writes: WritesState;
let run: ReturnType<typeof vi.fn>;
let gate: WriteGateService;

beforeEach(() => {
  service = new FakeService();
  registry = new LiveRegistry();
  staging = createStagingStore();
  asked = [];
  password = true;
  writes = { disabled: false, reason: null };
  run = vi.fn(async () => 'declined' as const);
  gate = {
    confirmWrites: () => false,
    writes: () => writes,
    run: run as unknown as WriteGateService['run'],
    askPassword: async (request) => {
      asked.push(request);
      return password;
    },
  };
});
afterEach(() => {
  // An offer sends nothing, in any case.
  expect(run).not.toHaveBeenCalled();
  expect(service.put).not.toHaveBeenCalled();
  cleanup();
});

const BOX = { x: 10, y: 10, width: 120, height: 30 };
const node = (
  type: string,
  props: Record<string, unknown>,
  id = 'w',
  children?: TestNode[]
): TestNode => ({ id, type, props, geometry: BOX, ...(children ? { children } : {}) });

const doc = (children: TestNode[]) => ({
  schemaVersion: '1.0',
  kind: 'screen',
  id: 'restore',
  metadata: {
    title: 'restore',
    source: { type: 'hand-authored' },
    size: { width: 400, height: 400 },
  },
  macros: [],
  root: {
    id: 'root',
    type: 'absolute-canvas',
    props: {},
    geometry: { x: 0, y: 0, width: 400, height: 400 },
    children,
  },
});

function show(children: TestNode[], embedded?: TestNode[]) {
  const tree: ReactNode = (
    <PVServiceProvider service={service}>
      <WriteGate.Provider value={gate}>
        <LiveRegistryContext.Provider value={registry}>
          <Staging.Provider value={staging}>
            <ScreenRenderer
              screen={doc(children)}
              resolveScreen={() => Promise.resolve(doc(embedded ?? []))}
            />
          </Staging.Provider>
        </LiveRegistryContext.Provider>
      </WriteGate.Provider>
    </PVServiceProvider>
  );
  return render(tree);
}

const scalar = (raw: number, bits: number[] | null = null): RecordedSetpoint => ({
  kind: 'scalar',
  raw,
  display: String(raw),
  bits,
});
const state = (raw: number, display: string | null): RecordedSetpoint => ({
  kind: 'enum',
  raw,
  display,
  bits: null,
});
const text = (raw: string): RecordedSetpoint => ({
  kind: 'string',
  raw,
  display: raw,
  bits: null,
});

function ask(recorded: RecordedSetpoint, key = '#w'): RestoreAnswer {
  const offer = registry.restoreOffer(key);
  if (offer === undefined) throw new Error(`no offer at ${key}`);
  return offer(recorded);
}
function row(recorded: RecordedSetpoint, key?: string): RestoreRow {
  const answer = ask(recorded, key);
  if ('reason' in answer) throw new Error(`refused: ${answer.reason}`);
  return answer.row;
}
function reason(recorded: RecordedSetpoint, key?: string): string {
  const answer = ask(recorded, key);
  if ('row' in answer) throw new Error(`offered: ${JSON.stringify(answer.row.write)}`);
  return answer.reason;
}

const number = (value: number, more: Partial<PVData> = {}) =>
  service.set('SP', { value, displayValue: String(value), ...more });
const enumerated = (value: number, enumChoices: string[]) =>
  service.set('SP', { value, displayValue: enumChoices[value] ?? '', enumChoices });

describe('which nodes have an offer', () => {
  const all: [string, Record<string, unknown>][] = [
    ['pv-text-input', { pv: 'SP' }],
    ['pv-slider', { pv: 'SP' }],
    ['pv-spinbox', { pv: 'SP' }],
    ['pv-scrollbar', { pv: 'SP' }],
    ['pv-toggle', { pv: 'SP' }],
    ['pv-checkbox', { pv: 'SP' }],
    ['pv-enum-combobox', { pv: 'SP' }],
    ['pv-radio-group', { pv: 'SP' }],
    ['pv-radio-group', { pv: 'SP', variant: 'radio' }],
    ['pv-button', { pv: 'SP', buttonType: 'toggle' }],
  ];
  // A slider, a spinner and a scrollbar write only numbers, never a state.
  const NUMBERS = ['pv-slider', 'pv-spinbox', 'pv-scrollbar'];
  it.each(all)('%s %j offers the recorded value of its channel', (type, props) => {
    if (NUMBERS.includes(type)) number(0);
    else enumerated(0, ['OFF', 'ON']);
    show([node(type, props)]);
    // The registry names it a setpoint, and every setpoint has an offer.
    expect(registry.get('#w')?.channels).toEqual([
      expect.objectContaining({ name: 'SP', write: 'setpoint' }),
    ]);
    expect(row(NUMBERS.includes(type) ? scalar(1) : state(1, 'ON'))).toEqual({
      write: { pv: 'SP', value: type === 'pv-enum-combobox' ? 'ON' : 1 },
      askPassword: null,
    });
  });

  it('a push button and a display have none', () => {
    number(1);
    show([node('pv-button', { pv: 'SP' }), node('pv-text', { pv: 'SP' }, 'd')]);
    expect(registry.get('#w')?.channels[0]?.write).toBe('command');
    expect(registry.restoreOffer('#w')).toBeUndefined();
    expect(registry.restoreOffer('#d')).toBeUndefined();
  });

  it('leaves with its node, and an offer taken before then refuses', () => {
    number(1);
    const { unmount } = show([node('pv-slider', { pv: 'SP' })]);
    const kept = registry.restoreOffer('#w')!;
    expect(kept(scalar(2))).toHaveProperty('row');
    unmount();
    expect(registry.restoreOffer('#w')).toBeUndefined();
    expect(kept(scalar(2))).toHaveProperty('reason');
  });
});

describe('a control that writes nothing now', () => {
  it('refuses while it hides itself by its own visibility channel', () => {
    number(1);
    service.set('VIS', { value: 0 });
    service.set('RB', { value: 1 });
    show([
      node('pv-button', {
        pv: 'SP',
        readbackPV: 'RB',
        buttonType: 'toggle',
        visibilityPV: 'VIS',
      }),
    ]);
    expect(registry.get('#w')?.draws).toBe(false);
    expect(reason(scalar(0))).toMatch(/not shown/);
    act(() => service.set('VIS', { value: 1 }));
    expect(row(scalar(0)).write).toEqual({ pv: 'SP', value: 0 });
  });

  it('refuses under a disabled ancestor, and when disabled itself', () => {
    number(1);
    show([
      node('group', { enabled: false }, 'g', [node('pv-slider', { pv: 'SP' })]),
      node('pv-slider', { pv: 'SP', enabled: false }, 'own'),
    ]);
    expect(reason(scalar(2))).toMatch(/disabled/i);
    expect(reason(scalar(2), '#own')).toMatch(/disabled/i);
  });

  it('refuses in a disabled embedded screen', async () => {
    number(1);
    show(
      [node('embedded-display', { file: 'panel.screen.json', enabled: false }, 'e')],
      [node('pv-slider', { pv: 'SP' })]
    );
    expect(reason(scalar(2), await embeddedKey())).toMatch(/disabled/i);
  });

  it('refuses while the gate accepts no writes, also without a stated reason', () => {
    number(1);
    writes = { disabled: true, reason: 'Writes are off' };
    show([node('pv-slider', { pv: 'SP' })]);
    expect(reason(scalar(2))).toBe('Writes are off');
    cleanup();
    writes = { disabled: true, reason: '' };
    show([node('pv-slider', { pv: 'SP' })]);
    expect(reason(scalar(2))).toMatch(/disabled/);
  });

  it('refuses a disconnected and a local channel', () => {
    number(1);
    service.set('loc://sp', { value: 1 });
    show([node('pv-slider', { pv: 'SP' }), node('pv-slider', { pv: 'loc://sp' }, 'l')]);
    expect(row(scalar(2)).write).toEqual({ pv: 'SP', value: 2 });
    act(() => number(1, { connected: false }));
    expect(reason(scalar(2))).toMatch(/not connected/);
    const local = registry.entries().find((e) => e.nodeId === 'l')!.key;
    expect(reason(scalar(2), local)).toMatch(/local/);
  });
});

describe('a staged value', () => {
  it('refuses the channel for every control on it, until it is dropped', () => {
    number(1);
    show([
      node('pv-text-input', { pv: 'SP', stage: 'set' }, 'entry'),
      node('pv-slider', { pv: 'SP' }),
    ]);
    expect(row(scalar(2)).write).toEqual({ pv: 'SP', value: 2 });
    const field = screen.getByRole('textbox');
    fireEvent.change(field, { target: { value: '3' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(registry.hasStaged('SP')).toBe(true);
    expect(reason(scalar(2))).toMatch(/staged/);
    expect(reason(scalar(2), '#entry')).toMatch(/staged/);
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(row(scalar(2)).write).toEqual({ pv: 'SP', value: 2 });
  });

  it('an entry that stages never writes, so it offers nothing with none staged', () => {
    number(1);
    show([node('pv-text-input', { pv: 'SP', stage: 'set' })]);
    expect(reason(scalar(2))).toMatch(/never writes/);
  });
});

describe('the values a control can send', () => {
  it('a slider refuses a value outside its own range, inside wider channel limits', () => {
    number(1, { lowerLimit: -100, upperLimit: 100 });
    show([node('pv-slider', { pv: 'SP', minValue: 0, maxValue: 10 })]);
    expect(row(scalar(0)).write).toEqual({ pv: 'SP', value: 0 });
    expect(row(scalar(10)).write).toEqual({ pv: 'SP', value: 10 });
    expect(reason(scalar(10.5))).toMatch(/above/);
    expect(reason(scalar(-1))).toMatch(/below/);
  });

  it.each(['pv-spinbox', 'pv-scrollbar'])('%s refuses what it would clamp', (type) => {
    number(1, { lowerLimit: 0, upperLimit: 5 });
    show([node(type, { pv: 'SP' })]);
    expect(row(scalar(5)).write).toEqual({ pv: 'SP', value: 5 });
    expect(reason(scalar(5.1))).toMatch(/above/);
  });

  it('a value that is no number of its kind is refused', () => {
    number(1);
    show([node('pv-text-input', { pv: 'SP' })]);
    expect(row(scalar(-2.5e-7)).write).toEqual({ pv: 'SP', value: -2.5e-7 });
    for (const raw of [NaN, Infinity, 'NaN', '2', true, null, undefined]) {
      expect(ask({ kind: 'scalar', raw, bits: null } as RecordedSetpoint)).toHaveProperty('reason');
    }
    // A channel that now holds another kind of value.
    expect(reason(text('two'))).toMatch(/kind/);
  });

  it('a text entry offers only a text it would send as it is', () => {
    service.set('SP', { value: 'now', displayValue: 'now' });
    show([node('pv-text-input', { pv: 'SP' })]);
    expect(row(text('Run A')).write).toEqual({ pv: 'SP', value: 'Run A' });
    // A text on a string channel is sent as it is typed, whatever it looks like.
    for (const raw of ['12 abc', '12', 'Infinity', '']) {
      expect(row(text(raw)).write).toEqual({ pv: 'SP', value: raw });
    }
    expect(ask(text('two\nlines'))).toHaveProperty('reason');
  });

  it('a two-state control sends only 0 and 1', () => {
    number(1);
    service.set('RB', { value: 1 });
    show([
      node('pv-toggle', { pv: 'SP' }),
      node('pv-checkbox', { pv: 'SP' }, 'c'),
      node('pv-button', { pv: 'SP', readbackPV: 'RB', buttonType: 'toggle' }, 'b'),
    ]);
    for (const key of ['#w', '#c', '#b']) {
      expect(row(scalar(0), key).write).toEqual({ pv: 'SP', value: 0 });
      expect(reason(scalar(2), key)).toMatch(/0 or 1/);
    }
  });
});

/**
 * Operates a control and returns the values it sent. Each one arrives on the
 * channel, and on RB, before the next act, as on a machine that follows.
 */
async function byHand(
  acts: readonly (() => void | Promise<void>)[],
  follows = true
): Promise<number[]> {
  const sent: number[] = [];
  run.mockImplementation(async (writes: { value: number }[]) => {
    for (const { value } of writes) {
      sent.push(value);
      if (!follows) continue;
      number(value, limits);
      if (service.getSnapshot('RB')?.connected) service.set('RB', { value });
    }
    return 'declined' as const;
  });
  for (const one of acts) await act(async () => one());
  run.mockClear();
  return [...new Set(sent)].sort((a, b) => a - b);
}
let limits: Partial<PVData> = {};
afterEach(() => {
  limits = {};
});
const times = <T,>(n: number, acts: readonly T[]): T[] =>
  Array.from({ length: n }, () => acts).flat();
const pause = () => new Promise<void>((done) => setTimeout(done, 20));

/** The values among `candidates` the control offers. */
const offered = (candidates: readonly number[]) =>
  candidates.filter((raw) => 'row' in ask(scalar(raw)));
/** Every tenth from `min` to `max`. */
const tenths = (min: number, max: number) =>
  Array.from({ length: Math.round((max - min) * 10) + 1 }, (_, i) => Math.round(min * 10 + i) / 10);

describe('an offer against the control operated by hand', () => {
  const KEYS = { ArrowUp: 38, ArrowDown: 40, ArrowRight: 39, ArrowLeft: 37 };
  // The key goes down and comes up in two acts: Carbon reports in between.
  const press = (role: string, key: keyof typeof KEYS) => {
    const event = { key, code: key, keyCode: KEYS[key], which: KEYS[key] };
    return [
      () => void fireEvent.keyDown(screen.getByRole(role), event),
      () => void fireEvent.keyUp(screen.getByRole(role), event),
    ];
  };
  const box = (width: number) => () =>
    ({ left: 0, right: width, width, top: 0, bottom: 10, height: 10, x: 0, y: 0 }) as DOMRect;

  it.each([
    [0, 10, 2.5, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]],
    [0, 1, 0.3, [0, 1]],
    // What it rounds up past its own range is not in the offer.
    [0.5, 4.5, 2, [1, 2, 3, 4]],
    [0, 4.6, 2, [0, 1, 2, 3]],
    [0, 4.4, 2, [0, 1, 2, 3, 4]],
  ])('a slider from %d to %d at %d', async (minValue, maxValue, at, can) => {
    number(at);
    const { container } = show([node('pv-slider', { pv: 'SP', minValue, maxValue })]);
    // It draws no smaller step for `increment`, so that changes nothing.
    expect(offered(tenths(minValue, maxValue))).toEqual(can);
    expect(reason(scalar(minValue + 0.7))).toMatch(/steps/);
    const drag = (x: number) => async () => {
      const track = container.querySelector('.cds--slider') as HTMLElement;
      track.getBoundingClientRect = box(100);
      fireEvent.mouseDown(track, { clientX: x });
      fireEvent.mouseUp(document, { clientX: x });
      await pause();
    };
    const sent = await byHand([
      ...times(12, press('slider', 'ArrowRight')),
      ...times(12, press('slider', 'ArrowLeft')),
      ...tenths(0, 2).map((x) => drag(x * 50)),
    ]);
    expect(sent.filter((v) => v >= minValue && v <= maxValue)).toEqual(can);
  });

  it.each(['horizontal', 'vertical'])(
    'a %s slider with an increment steps by it, and a drag sends any value of its range',
    async (orientation) => {
      number(2);
      show([
        node('pv-slider', { pv: 'SP', minValue: 0, maxValue: 10, increment: 0.5, orientation }),
      ]);
      expect(offered([-0.1, 0, 2.3, 2.5, 10, 10.1])).toEqual([0, 2.3, 2.5, 10]);
      expect(reason(scalar(10.1))).toMatch(/above/);
      const track = screen.getByRole('slider');
      track.getBoundingClientRect = () =>
        ({ left: 0, right: 100, width: 100, top: 0, bottom: 100, height: 100 }) as DOMRect;
      // From the handle at 2 to 2.3: 20 px along the track, let go at 23.
      const along = (px: number) =>
        orientation === 'vertical'
          ? { clientX: 50, clientY: 100 - px }
          : { clientX: px, clientY: 50 };
      expect(
        await byHand([
          () => void fireEvent.mouseDown(track, along(20)),
          () => void fireEvent.mouseMove(window, along(23)),
          () => void fireEvent.mouseUp(window, along(23)),
        ])
      ).toEqual([expect.closeTo(2.3, 9)]);
      act(() => track.focus());
      act(() => number(2));
      expect(
        await byHand(press('slider', orientation === 'vertical' ? 'ArrowUp' : 'ArrowRight'))
      ).toEqual([2.5]);
    }
  );

  const upright = (props: Record<string, unknown>) =>
    show([node('pv-slider', { pv: 'SP', orientation: 'vertical', ...props })]);

  it('an upright slider steps from the value it shows, and drags to its grid', async () => {
    number(2.7);
    upright({ minValue: 0, maxValue: 5.5 });
    expect(offered(tenths(0, 5.5))).toEqual([0, 1, 2, 2.7, 3, 3.7, 4, 4.7, 5, 5.5]);
    // Two steps down from 2.7 the control sends this sum, not 0.7.
    expect(row(scalar(2.7 - 1 - 1)).write.value).toBe(2.7 - 1 - 1);
    expect(reason(scalar(2.5))).toMatch(/steps/);
    const up = await byHand(times(4, press('slider', 'ArrowUp')));
    expect(up).toEqual([3.7, 4.7, 5.5]);
    const set = (value: string) => () => {
      const input = screen.getByRole('slider');
      fireEvent.change(input, { target: { value } });
      fireEvent.pointerUp(input);
    };
    // A browser puts a drag on a whole step from the lowest value; jsdom does not.
    expect(await byHand(['0', '1', '2', '3', '4', '5'].map(set))).toEqual([0, 1, 2, 3, 4, 5]);
    expect(ask(scalar(2.7))).toHaveProperty('reason');
  });

  it('an upright slider counts fractional steps, and offers the values between them', () => {
    number(0);
    upright({ minValue: 0.1, maxValue: 1, increment: 0.1 });
    expect(offered(tenths(0.1, 1))).toEqual(tenths(0.1, 1));
    // A drag writes the value under the pointer, on a step or not.
    expect(row(scalar(0.25)).write).toEqual({ pv: 'SP', value: 0.25 });
    expect(row(scalar(0.1 + 0.2)).write).toEqual({ pv: 'SP', value: 0.1 + 0.2 });
    expect(reason(scalar(0.05))).toMatch(/below/);
  });

  it('an upright slider with a step longer than its range stops on the ends, and drags between', async () => {
    number(2.5);
    upright({ minValue: 2, maxValue: 3, increment: 5 });
    expect(offered(tenths(2, 3))).toEqual(tenths(2, 3));
    act(() => screen.getByRole('slider').focus());
    const keys = [...press('slider', 'ArrowUp'), ...press('slider', 'ArrowDown')];
    expect(await byHand([...keys, ...keys])).toEqual([2, 3]);
  });

  it('a scrollbar whose thumb fills its track sends only its steps and ends', async () => {
    limits = { lowerLimit: 0, upperLimit: 4.5 };
    number(1.7, limits);
    show([node('pv-scrollbar', { pv: 'SP' })]);
    expect(offered([0, 0.7, 1, 1.7, 2, 2.5, 2.7, 3.7, 4, 4.2, 4.5])).toEqual([
      0, 0.7, 1, 1.7, 2, 2.7, 3.7, 4, 4.5,
    ]);
    expect(reason(scalar(2.5))).toMatch(/steps/);
    const up = times(4, press('scrollbar', 'ArrowRight'));
    expect(await byHand(up)).toEqual([2.7, 3.7, 4.5]);
    const down = times(6, press('scrollbar', 'ArrowLeft'));
    expect(await byHand([...down, ...up])).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]);
  });

  it('a scrollbar with room to drag sends any value of its range', async () => {
    number(50);
    const { container } = show([node('pv-scrollbar', { pv: 'SP' })]);
    expect(row(scalar(50.625)).write).toEqual({ pv: 'SP', value: 50.625 });
    const track = container.querySelector('.carbon-pv-scrollbar__track') as HTMLElement;
    // Track 60 px, thumb 30 px: 30 px of travel for 100.
    track.getBoundingClientRect = box(60);
    const sent = await byHand([
      () => {
        fireEvent.pointerDown(track, { clientX: 25, clientY: 5 });
        fireEvent.pointerUp(track, { clientX: 34, clientY: 5 });
      },
    ]);
    expect(sent).toEqual([expect.closeTo(80, 9)]);
  });

  it('a scrollbar writes nothing while its value is not known', async () => {
    number(NaN);
    show([node('pv-scrollbar', { pv: 'SP' })]);
    expect(reason(scalar(5))).toMatch(/not known/);
    expect(await byHand(press('scrollbar', 'ArrowRight'))).toEqual([]);
  });

  it('a spinner sends any number typed within its limits', async () => {
    limits = { lowerLimit: 0, upperLimit: 5 };
    number(1, limits);
    show([node('pv-spinbox', { pv: 'SP' })]);
    expect(row(scalar(2.7)).write).toEqual({ pv: 'SP', value: 2.7 });
    const type = (value: string) => () => {
      fireEvent.change(screen.getByRole('textbox'), { target: { value } });
      fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    };
    expect(await byHand([type('2.7'), type('7')])).toEqual([2.7, 5]);
  });

  it.each([
    ['pv-toggle', 'switch'],
    ['pv-checkbox', 'checkbox'],
  ])('%s sends 0 and 1', async (type, role) => {
    number(1);
    show([node(type, { pv: 'SP' })]);
    const click = () => void fireEvent.click(screen.getByRole(role));
    expect(offered([-1, 0, 0.5, 1, 2])).toEqual([0, 1]);
    expect(await byHand([click, click])).toEqual([0, 1]);
  });

  const button = (props: Record<string, unknown> = {}) =>
    show([node('pv-button', { pv: 'SP', buttonType: 'toggle', ...props })]);
  const click = () => void fireEvent.click(screen.getByRole('button'));

  it('a toggle button with a connected readback sends 0 and 1', async () => {
    number(1);
    service.set('RB', { value: 1 });
    button({ readbackPV: 'RB' });
    expect(offered([-1, 0, 0.5, 1, 2])).toEqual([0, 1]);
    expect(await byHand([click, click])).toEqual([0, 1]);
    // The readback leaves: from now on nothing is offered and nothing written.
    act(() => service.set('RB', { value: 1, connected: false }));
    expect(offered([0, 1])).toEqual([]);
    expect(await byHand([click, click])).toEqual([]);
  });

  it('a toggle button with a disconnected readback sends nothing on every press', async () => {
    number(1);
    service.set('RB', { value: 1, connected: false });
    button({ readbackPV: 'RB' });
    expect(offered([0, 1])).toEqual([]);
    expect(await byHand([click, click, click])).toEqual([]);
  });

  it.each<[string, Partial<PVData> | null, number]>([
    ['no readback', null, 1],
    ['a readback with no value yet', { value: undefined }, 1],
    ['a readback that is a text', { value: 'OFF' }, 0],
    ['a readback that is no number', { value: NaN }, 0],
  ])('a toggle button with %s sends one value on every press', async (_, readback, can) => {
    number(1);
    if (readback !== null) service.set('RB', readback);
    button(readback === null ? {} : { readbackPV: 'RB' });
    expect(offered([0, 1])).toEqual([can]);
    expect(reason(scalar(1 - can))).toMatch(new RegExp(`only ${can}`));
    expect(reason(scalar(2))).toMatch(/0 or 1/);
    expect(await byHand([click, click, click], false)).toEqual([can]);
  });

  it('a toggle button on one bit needs no readback', () => {
    number(8);
    button({ bit: 3 });
    expect(row(scalar(0, [3])).write).toEqual({ pv: 'SP', bit: { index: 3, on: false } });
    expect(row(scalar(8, [3])).write).toEqual({ pv: 'SP', bit: { index: 3, on: true } });
  });
});

describe('named states', () => {
  const kinds: [string, Record<string, unknown>][] = [
    ['pv-enum-combobox', {}],
    ['pv-radio-group', {}],
    ['pv-radio-group', { variant: 'buttons' }],
    ['pv-toggle', {}],
    ['pv-text-input', {}],
  ];
  it.each(kinds)('%s %j refuses a state whose name changed, or is not recorded', (type, props) => {
    enumerated(0, ['OFF', 'ON']);
    show([node(type, { pv: 'SP', ...props })]);
    expect(ask(state(1, 'ON'))).toHaveProperty('row');
    expect(ask(state(1, null))).toHaveProperty('reason');
    expect(ask({ ...state(1, 'ON'), display: undefined })).toHaveProperty('reason');
    act(() => enumerated(0, ['ON', 'OFF']));
    expect(reason(state(1, 'ON'))).toMatch(/now "OFF", recorded as "ON"/);
    act(() => enumerated(0, ['ON']));
    expect(ask(state(1, 'ON'))).toHaveProperty('reason');
  });

  it.each(['pv-slider', 'pv-spinbox', 'pv-scrollbar'])('%s sends no state', (type) => {
    enumerated(0, ['OFF', 'ON']);
    show([node(type, { pv: 'SP' })]);
    expect(reason(state(1, 'ON'))).toMatch(/does not hold a number/);
  });

  it.each<[string, Record<string, unknown>]>([
    ...kinds,
    ['pv-checkbox', {}],
    ['pv-button', { buttonType: 'toggle' }],
  ])('%s %j offers nothing on an enum channel that lists no states', (type, props) => {
    for (const more of [{}, { enumChoices: [] }]) {
      service.set('SP', { value: 0, displayValue: '0', valueKind: 'enum', ...more });
      show([node(type, { pv: 'SP', ...props })]);
      for (const recorded of [scalar(1), state(1, 'ON'), state(1, '1'), text('1')])
        expect(reason(recorded)).toBe('The channel has no states to choose');
      cleanup();
    }
  });

  it('a control offers no value that is no state of its channel', () => {
    enumerated(0, ['Low']);
    show([node('pv-radio-group', { pv: 'SP', customItems: ['Low', 'High'] })]);
    expect(row(state(0, 'Low')).write).toEqual({ pv: 'SP', value: 0 });
    expect(reason(state(1, 'High'))).toBe('The value to write is not a state of the channel');
  });

  it('a page sender, live there for its page, offers nothing on it either', () => {
    const pages = { id: 'T', type: 'tabs', props: { tabs: ['', ''], tabHeight: 0 }, geometry: BOX };
    const sender = { pv: 'SP', items: ['Low', 'High'], selectsPage: { target: 'T' } };
    enumerated(0, ['Low', 'High']);
    show([pages, node('pv-radio-group', sender)]);
    expect(row(state(1, 'High')).write).toEqual({ pv: 'SP', value: 1 });
    act(() => service.set('SP', { value: 0, displayValue: '0', valueKind: 'enum' }));
    expect(reason(state(1, 'High'))).toBe('The channel has no states to choose');
  });

  it('a drop-down sends a repeated name as its index', () => {
    enumerated(0, ['OFF', 'ON', 'ON', '']);
    show([node('pv-enum-combobox', { pv: 'SP' })]);
    expect(row(state(2, 'ON (2)')).write).toEqual({ pv: 'SP', value: 2, chosen: 'ON (2)' });
    // A plain name does not say which of the two it was; an empty one is not listed.
    expect(ask(state(2, 'ON'))).toHaveProperty('reason');
    expect(ask(state(3, ''))).toHaveProperty('reason');
  });

  it('a drop-down with stated items sends an item, never an index of the channel', () => {
    number(1);
    show([node('pv-enum-combobox', { pv: 'SP', customItems: ['1', '5'] })]);
    expect(row(scalar(5)).write).toEqual({ pv: 'SP', value: '5' });
    expect(ask(scalar(3))).toHaveProperty('reason');
    act(() => enumerated(0, ['1', '5']));
    expect(ask(state(1, '5'))).toHaveProperty('reason');
  });

  it('a radio group with stated items checks the name it shows itself', () => {
    enumerated(0, ['A', 'B']);
    show([node('pv-radio-group', { pv: 'SP', customItems: ['Low', 'High'] })]);
    expect(row(state(1, 'High')).write).toEqual({ pv: 'SP', value: 1 });
    expect(ask(state(1, 'B'))).toHaveProperty('reason');
    expect(ask(state(2, 'High'))).toHaveProperty('reason');
  });
});

describe('one bit', () => {
  it('writes only its bit, as the recorded word had it', () => {
    number(0b1000);
    show([node('pv-toggle', { pv: 'SP', bit: 3 })]);
    expect(row(scalar(0b0101, [0, 3])).write).toEqual({ pv: 'SP', bit: { index: 3, on: false } });
    expect(row(scalar(-1, [3])).write).toEqual({ pv: 'SP', bit: { index: 3, on: true } });
  });

  it('refuses a raw that is no word', () => {
    number(0);
    show([node('pv-toggle', { pv: 'SP', bit: 3 })]);
    expect(reason(scalar(2 ** 32, [3]))).toMatch(/word/);
    expect(reason(scalar(-(2 ** 31) - 1, [3]))).toMatch(/word/);
  });

  it('a whole-value control and a bit control never answer for each other', () => {
    number(0);
    show([
      node('pv-toggle', { pv: 'SP', bit: 3 }),
      node('pv-text-input', { pv: 'SP' }, 'whole'),
      // A widget that writes whole values whatever its `bit` says.
      node('pv-spinbox', { pv: 'SP', bit: 3 }, 'spin'),
    ]);
    expect(ask(scalar(8, null))).toHaveProperty('reason');
    expect(ask(scalar(8, [0]))).toHaveProperty('reason');
    expect(ask(scalar(8, [3]), '#whole')).toHaveProperty('reason');
    expect(ask(scalar(8, [3]), '#spin')).toHaveProperty('reason');
    const unsaid = { kind: 'scalar', raw: 8 } as unknown as RecordedSetpoint;
    expect(ask(unsaid)).toHaveProperty('reason');
    expect(ask(unsaid, '#whole')).toHaveProperty('reason');
  });

  it('refuses while the bit it is set to is none, or the word now is not known', () => {
    number(0);
    show([node('pv-toggle', { pv: 'SP', bit: '${CH}' })]);
    expect(ask(scalar(1))).toHaveProperty('reason');
    cleanup();
    number(2 ** 40);
    show([node('pv-toggle', { pv: 'SP', bit: 3 })]);
    expect(ask(scalar(8, [3]))).toHaveProperty('reason');
  });
});

describe('what the row says', () => {
  it("carries the control's own text and warning", () => {
    number(1);
    show([
      node('pv-slider', { pv: 'SP', confirmText: 'Beam will dump.', confirmKind: 'consequence' }),
      node('pv-slider', { pv: 'SP', confirmText: 'Slow.', confirmTitle: 'Move?' }, 'plain'),
    ]);
    expect(row(scalar(2)).write.say).toEqual({ text: 'Beam will dump.', kind: 'consequence' });
    expect(row(scalar(2), '#plain').write.say).toEqual({ text: 'Slow.' });
  });
});

/** The key of the embedded screen's control, once the screen is drawn. */
async function embeddedKey(): Promise<string> {
  return vi.waitFor(() => {
    const entry = registry.entries().find((e) => e.nodeId === 'w');
    if (entry === undefined) throw new Error('not drawn yet');
    return entry.key;
  });
}

describe('a password', () => {
  it('of an embedded control is asked through its row, and cancel answers false', async () => {
    number(1);
    show(
      [node('embedded-display', { file: 'panel.screen.json' }, 'e')],
      [node('pv-slider', { pv: 'SP', writePasswordHash: HASH })]
    );
    const key = await embeddedKey();
    expect(key).not.toBe('#w');
    const offered = row(scalar(2), key);
    expect(asked).toHaveLength(0);
    password = false;
    await act(async () => expect(await offered.askPassword!()).toBe(false));
    password = true;
    await act(async () => expect(await offered.askPassword!()).toBe(true));
    expect(asked).toHaveLength(2);
    // Neither the answer nor the registry's entry shows the hash.
    for (const shown of [offered, registry.get(key)]) {
      expect(JSON.stringify(shown)).not.toContain(HASH.digest);
      expect(JSON.stringify(shown)).not.toContain(HASH.salt);
    }
  });

  it('that cannot be asked for or checked refuses', () => {
    number(1);
    show([node('pv-slider', { pv: 'SP', writePasswordHash: { ...HASH, algorithm: 'none' } })]);
    expect(ask(scalar(2))).toHaveProperty('reason');
    cleanup();
    gate = { ...gate, askPassword: undefined };
    show([node('pv-slider', { pv: 'SP', writePasswordHash: HASH })]);
    expect(ask(scalar(2))).toHaveProperty('reason');
  });
});

/** The writes one act of the operator asks the gate for, as the control words them. */
async function asksFor(gesture: () => void): Promise<WriteRequest[]> {
  const sent: WriteRequest[] = [];
  run.mockImplementation(async (writes: readonly WriteRequest[]) => {
    sent.push(...writes);
    return 'declined' as const;
  });
  await act(async () => gesture());
  run.mockClear();
  return sent;
}

describe('an offer is the write of the control operated by hand', () => {
  const type = (value: string) => () => {
    const field = screen.getByRole('textbox');
    fireEvent.change(field, { target: { value } });
    fireEvent.keyDown(field, { key: 'Enter' });
  };
  const click = (role: string) => () => void fireEvent.click(screen.getByRole(role));

  it.each(['12', '12 abc', 'Infinity', ''])(
    'a text entry on a string channel: "%s"',
    async (raw) => {
      service.set('SP', { value: 'now', displayValue: 'now' });
      show([node('pv-text-input', { pv: 'SP' })]);
      const { write } = row(text(raw));
      expect(await asksFor(type(raw))).toEqual([expect.objectContaining(write)]);
    }
  );

  it.each<[string, Record<string, unknown>]>([
    ['its units shown', { showUnits: true }],
    ['a base', { entryBase: 'hex' }],
    ['a binary format', { format: 'binary' }],
    ['limits of its own', { minValue: 0, maxValue: 5 }],
  ])('a text entry on a string channel, with %s', async (_what, props) => {
    service.set('SP', { value: 'now', displayValue: 'now', units: 'mA' });
    show([node('pv-text-input', { pv: 'SP', ...props })]);
    const { write } = row(text('12'));
    expect(write).toEqual({ pv: 'SP', value: '12' });
    expect(await asksFor(type('12'))).toEqual([expect.objectContaining(write)]);
  });

  it.each([
    [0, state(1, 'ON')],
    [1, state(0, 'OFF')],
  ])('a check box with two stated values, on an enum channel at %d', async (now, recorded) => {
    enumerated(now, ['OFF', 'ON']);
    show([node('pv-checkbox', { pv: 'SP', onValue: 'ON', offValue: '0' })]);
    const { write } = row(recorded);
    expect(await asksFor(click('checkbox'))).toEqual([expect.objectContaining(write)]);
  });

  it.each<[string, Partial<PVData>, RecordedSetpoint]>([
    ['number', { value: 2 }, scalar(5)],
    ['number', { value: 5 }, scalar(2)],
    ['string', { value: '2', displayValue: '2' }, text('5')],
  ])('a check box with two stated values, on a %s channel', async (_what, now, recorded) => {
    service.set('SP', now);
    show([node('pv-checkbox', { pv: 'SP', onValue: '5', offValue: '2' })]);
    const { write } = row(recorded);
    expect(await asksFor(click('checkbox'))).toEqual([expect.objectContaining(write)]);
  });

  it('a toggle button on one bit of a signed word', async () => {
    number(0);
    show([node('pv-button', { pv: 'SP', buttonType: 'toggle', bit: 31, signedWord: true })]);
    const { write } = row(scalar(-(2 ** 31), [31]));
    expect(await asksFor(click('button'))).toEqual([expect.objectContaining(write)]);
  });
});

describe('a control on one bit of an enum channel', () => {
  const STATES = ['A', 'B', 'C'];
  const onBit = (raw: number, bit: number): RecordedSetpoint => ({
    ...state(raw, STATES[raw]!),
    bits: [bit],
  });
  const CONTROLS: [string, string, Record<string, unknown>][] = [
    ['pv-toggle', 'switch', {}],
    ['pv-checkbox', 'checkbox', {}],
    ['pv-button', 'button', { buttonType: 'toggle' }],
    ['pv-button', 'button', { buttonType: 'toggle', signedWord: true }],
  ];
  const control = (type: string, bit: number, props: Record<string, unknown>) =>
    show([node(type, { pv: 'SP', bit, ...props })]);

  it.each(CONTROLS)(
    '%s (%s) %j offers its bit, as its click writes it',
    async (type, role, props) => {
      enumerated(0, STATES);
      control(type, 1, props);
      const { write } = row(onBit(2, 1));
      expect(write).toMatchObject({ pv: 'SP', bit: { index: 1, on: true } });
      const sent = await asksFor(() => void fireEvent.click(screen.getByRole(role)));
      expect(sent).toEqual([expect.objectContaining(write)]);
    }
  );

  it('offers no bit of a value that is no word, a control that switches a page either', () => {
    service.set('SP', { value: 2 ** 33 });
    show([node('pv-toggle', { pv: 'SP', bit: 1, selectsPage: { target: 'T', offset: 0 } })]);
    expect(ask(scalar(2, [1]))).toHaveProperty('reason', expect.stringContaining('one bit of it'));
  });

  it.each(CONTROLS)('%s (%s) %j offers a bit that needs the others first', (type, _role, props) => {
    // From 1 this bit alone leads to 3, no state: the control is inert.
    enumerated(1, STATES);
    control(type, 1, props);
    expect(row(onBit(2, 1)).write).toMatchObject({ pv: 'SP', bit: { index: 1, on: true } });
    cleanup();
    control(type, 1, { ...props, enabled: false });
    expect(ask(onBit(2, 1))).toHaveProperty('reason');
  });
});

describe('a toggle button with a readback of its own', () => {
  const button = (props: Record<string, unknown>) =>
    show([node('pv-button', { pv: 'SP', buttonType: 'toggle', ...props })]);

  it.each([
    ['alone', {}],
    ['that also switches a page', { selectsPage: { target: 'T', page: 1 } }],
  ])('%s offers nothing while that is not connected', (_what, props) => {
    number(1);
    service.set('RB', { value: 1, connected: false });
    button({ readbackPV: 'RB', ...props });
    for (const raw of [0, 1]) expect(reason(scalar(raw))).toMatch(/state is not known/);
    act(() => service.set('RB', { value: 1 }));
    expect(row(scalar(0)).write).toEqual({ pv: 'SP', value: 0 });
  });

  it('offers only 1 while its local readback was never written: it shows off', async () => {
    number(0);
    button({ readbackPV: 'loc://shown' });
    expect(ask(scalar(0))).toHaveProperty('reason');
    const { write } = row(scalar(1));
    const sent = await asksFor(() => void fireEvent.click(screen.getByRole('button')));
    expect(sent).toEqual([expect.objectContaining(write)]);
  });
});

describe('what a control writes today', () => {
  it('a text entry keeps its own limits, and types in its base', () => {
    number(1);
    show([
      node('pv-text-input', { pv: 'SP', minValue: 0, maxValue: 10 }),
      node('pv-text-input', { pv: 'SP', entryBase: 'hex' }, 'hex'),
      node('pv-text-input', { pv: 'SP', format: 'binary' }, 'bin'),
    ]);
    expect(row(scalar(10)).write).toEqual({ pv: 'SP', value: 10 });
    expect(reason(scalar(11))).toMatch(/Out of range: 0 to 10/);
    expect(row(scalar(-1), '#hex').write).toEqual({ pv: 'SP', value: -1 });
    expect(row(scalar(255), '#hex').write).toEqual({ pv: 'SP', value: 255 });
    // No text in this base is read as it.
    expect(ask(scalar(1.5), '#hex')).toHaveProperty('reason');
    expect(ask(scalar(2 ** 31), '#hex')).toHaveProperty('reason');
    expect(row(scalar(101), '#bin').write).toEqual({ pv: 'SP', value: 101 });
  });

  it('a text entry sends no text that ends with the units it shows', () => {
    service.set('SP', { value: 'a', displayValue: 'a', units: 'mA' });
    show([node('pv-text-input', { pv: 'SP', showUnits: true })]);
    expect(ask(text('5 mA'))).toHaveProperty('reason');
    expect(row(text('5')).write).toEqual({ pv: 'SP', value: '5' });
  });

  it('a check box with two stated values sends those, in the form its channel takes', () => {
    const show2 = () => show([node('pv-checkbox', { pv: 'SP', onValue: '5', offValue: '2' })]);
    number(2);
    show2();
    expect(offered([0, 1, 2, 5])).toEqual([2, 5]);
    cleanup();
    service.set('SP', { value: '2', displayValue: '2' });
    show2();
    expect(row(text('5')).write).toEqual({ pv: 'SP', value: '5' });
    expect(ask(text('1'))).toHaveProperty('reason');
    cleanup();
    enumerated(0, ['Closed', 'Open']);
    show([node('pv-checkbox', { pv: 'SP', onValue: 'Open', offValue: '0' })]);
    expect(row(state(1, 'Open')).write).toEqual({ pv: 'SP', value: 'Open' });
    expect(row(state(0, 'Closed')).write).toEqual({ pv: 'SP', value: '0' });
  });

  it('a toggle button on one bit keeps its signed word', () => {
    number(0);
    show([node('pv-button', { pv: 'SP', buttonType: 'toggle', bit: 31, signedWord: true })]);
    expect(row(scalar(-(2 ** 31), [31])).write).toEqual({
      pv: 'SP',
      bit: { index: 31, on: true, signed: true },
    });
  });

  it('a toggle button whose press writes nothing offers nothing', () => {
    number(0);
    service.set('RB', { value: 1 });
    show([
      node('pv-button', { pv: 'SP', readbackPV: 'RB', buttonType: 'toggle', writesOnPress: false }),
    ]);
    expect(ask(scalar(1))).toHaveProperty('reason');
  });

  it('a button group offers only the states it draws', () => {
    enumerated(0, ['A', 'B', 'C']);
    show([
      node('pv-radio-group', { pv: 'SP', firstState: 1, lastState: 1 }),
      node('pv-radio-group', { pv: 'SP', variant: 'buttons', firstState: 1 }, 'b'),
    ]);
    expect(row(state(1, 'B')).write).toEqual({ pv: 'SP', value: 1 });
    expect(ask(state(2, 'C'))).toHaveProperty('reason');
    expect(row(state(2, 'C'), '#b').write).toEqual({ pv: 'SP', value: 2 });
    expect(ask(state(0, 'A'), '#b')).toHaveProperty('reason');
  });

  it('a drop-down offers no state its mask channel leaves out', () => {
    enumerated(0, ['A', 'B', 'C']);
    service.set('MASK', { value: 0b011 });
    show([node('pv-enum-combobox', { pv: 'SP', offeredStatesChannel: 'MASK' })]);
    expect(row(state(1, 'B')).write).toEqual({ pv: 'SP', value: 'B' });
    expect(ask(state(2, 'C'))).toHaveProperty('reason');
  });

  it('a page sender writes its channel, and stays silent where its write is stopped', () => {
    enumerated(0, ['OFF', 'ON']);
    const pages = { selectsPage: { target: 'T', offset: 0 } };
    const senders = ['pv-enum-combobox', 'pv-radio-group'];
    show(senders.map((type) => node(type, { pv: 'SP', ...pages }, type)));
    for (const type of senders) expect(ask(state(1, 'ON'), `#${type}`)).toHaveProperty('row');
    // A channel of no stated kind: a click there only switches the page.
    act(() => service.set('SP', { value: 0, enumChoices: ['OFF', 'ON'], valueKind: undefined }));
    for (const type of senders) expect(ask(state(1, 'ON'), `#${type}`)).toHaveProperty('reason');
    cleanup();
    enumerated(0, ['OFF', 'ON']);
    writes = { disabled: true, reason: 'Writes are off' };
    show(senders.map((type) => node(type, { pv: 'SP', ...pages }, type)));
    for (const type of senders) expect(ask(state(1, 'ON'), `#${type}`)).toHaveProperty('reason');
  });

  it.each<[string, Partial<PVData>]>([
    ['served not writable', { value: 1, writable: false } as Partial<PVData>],
    ['of no stated kind', { value: 1, valueKind: undefined }],
    ['that holds an array', { value: [1, 2] as unknown as number, valueKind: 'waveform' }],
  ])('no control offers a value for a channel %s', (_what, data) => {
    service.set('SP', data);
    show([
      node('pv-text-input', { pv: 'SP' }, 'a'),
      node('pv-slider', { pv: 'SP' }, 'b'),
      node('pv-toggle', { pv: 'SP' }, 'c'),
      node('pv-enum-combobox', { pv: 'SP', customItems: ['1'] }, 'd'),
      node('pv-radio-group', { pv: 'SP', customItems: ['0', '1'] }, 'e'),
    ]);
    for (const key of ['#a', '#b', '#c', '#d', '#e']) {
      expect(ask(scalar(1), key)).toHaveProperty('reason');
    }
  });

  it('a table and a camera region have no offer', () => {
    service.set('W', { value: [1, 2] as unknown as number, valueKind: 'waveform' });
    const roi = ['X', 'Y', 'WIDTH', 'HEIGHT'];
    show([
      node('waveform-table', { pv: 'W', editable: true }, 't'),
      node('live-image', { roiWriteChannels: roi, roiWriteType: 'xywh' }, 'i'),
    ]);
    expect(registry.get('#t')?.channels[0]?.write).toBe('setpoint');
    for (const key of ['#t', '#i']) expect(registry.restoreOffer(key)).toBeUndefined();
  });

  it('a control in a hover display has none: it takes no input', async () => {
    number(1);
    show(
      [node('text-label', { text: 'over me', hoverDisplay: { file: 'pop.json' } })],
      [node('pv-text-input', { pv: 'SP' }, 'in')]
    );
    // jsdom lays nothing out: say where the label is, and move onto it.
    const label = document.querySelector('[data-node-id="w"]')!;
    vi.spyOn(label, 'getBoundingClientRect').mockReturnValue({
      left: 10,
      top: 10,
      right: 130,
      bottom: 40,
    } as DOMRect);
    fireEvent.mouseEnter(label);
    fireEvent.mouseMove(label, { clientX: 20, clientY: 20 });
    await waitFor(() =>
      expect(document.querySelector('[data-canopy-hover-display] [data-node-id="in"]')).toBeTruthy()
    );
    expect(registry.get('/hover:w#in')?.channels[0]?.write).toBe('setpoint');
    expect(registry.restoreOffer('/hover:w#in')).toBeUndefined();
  });
});

describe('a digit wheel', () => {
  const wheel = (props: Record<string, unknown> = {}) =>
    show([node('pv-spinbox', { pv: 'SP', digitStepping: 'per-digit', ...props })]);
  const LIMITS = { lowerLimit: -5, upperLimit: 5, precision: 2 };

  it.each(['per-digit', 'selected-digit'])('(%s) offers what its digits show exactly', (steps) => {
    number(1, LIMITS);
    wheel({ digitStepping: steps });
    for (const raw of [0, 1.25, -3.5, 5, -5]) {
      expect(row(scalar(raw)).write).toEqual({ pv: 'SP', value: raw });
    }
    // Never rounded: 0.1 + 0.2 is not 0.3.
    for (const raw of [1.255, 0.1 + 0.2, 1e-7]) expect(reason(scalar(raw))).toMatch(/digits/);
    expect(row(scalar(0.3)).write).toEqual({ pv: 'SP', value: 0.3 });
  });

  it('with digits enough offers 0.1 + 0.2 as it is', () => {
    number(0, LIMITS);
    wheel({ integerDigits: 1, decimalDigits: 17 });
    expect(row(scalar(0.1 + 0.2)).write).toEqual({ pv: 'SP', value: 0.1 + 0.2 });
  });

  it('refuses a number with more digits than it has before the point', () => {
    number(1, { precision: 1 });
    wheel({ integerDigits: 2 });
    expect(row(scalar(99.9)).write).toEqual({ pv: 'SP', value: 99.9 });
    for (const raw of [100, -100, 1e21, 99.96]) expect(reason(scalar(raw))).toMatch(/digits/);
  });

  it('never clamps: it refuses a value outside the limits of its channel, or its own', () => {
    number(1, LIMITS);
    wheel();
    expect(reason(scalar(5.01))).toMatch(/above/);
    expect(reason(scalar(-5.01))).toMatch(/below/);
    cleanup();
    wheel({ limitsFromPV: false, minValue: 0, maxValue: 2 });
    expect(row(scalar(2)).write).toEqual({ pv: 'SP', value: 2 });
    expect(reason(scalar(2.01))).toMatch(/above/);
    expect(reason(scalar(-0.01))).toMatch(/below/);
  });

  it.each([
    ['its low limit above its high one', { limitsFromPV: false, minValue: 2, maxValue: 0 }],
    ['a limit missing', { limitsFromPV: false, minValue: 0 }],
  ])('offers nothing with %s', (_what, props) => {
    number(1, LIMITS);
    wheel(props);
    expect(reason(scalar(1))).toMatch(/no range/);
  });

  it('offers nothing while it shows stars', () => {
    number(1234, { precision: 0 });
    const { container } = wheel({ integerDigits: 2 });
    expect(container.querySelector('[data-digit="0"]')?.textContent).toBe('*');
    expect(reason(scalar(12))).toMatch(/does not show/);
    act(() => number(34, { precision: 0 }));
    expect(row(scalar(12)).write).toEqual({ pv: 'SP', value: 12 });
  });

  it.each<[string, Partial<PVData>, RecordedSetpoint]>([
    ['is disconnected', { value: 1, connected: false }, scalar(1)],
    ['holds a state', { value: 0, enumChoices: ['OFF', 'ON'] }, state(1, 'ON')],
    ['holds a text', { value: '1', displayValue: '1' }, text('1')],
    ['holds an array', { value: [1] as unknown as number, valueKind: 'waveform' }, scalar(1)],
    ['states no kind', { value: 1, valueKind: undefined }, scalar(1)],
  ])('offers nothing on a channel that %s', (_what, data, recorded) => {
    service.set('SP', data);
    wheel();
    expect(ask(recorded)).toHaveProperty('reason');
  });

  it('typed into by hand sends the write it offers', async () => {
    number(1, LIMITS);
    wheel();
    const { write } = row(scalar(2.75));
    fireEvent.doubleClick(screen.getByRole('group'));
    const sent = await asksFor(() => {
      const field = screen.getByRole('textbox');
      fireEvent.change(field, { target: { value: '2.75' } });
      fireEvent.keyDown(field, { key: 'Enter' });
    });
    expect(sent).toEqual([expect.objectContaining(write)]);
  });

  it('with an apply button offers the write its button makes, past a draft', async () => {
    number(1, LIMITS);
    const { container } = wheel({ writeOn: 'apply' });
    const { write } = row(scalar(2));
    expect(write).toEqual({ pv: 'SP', value: 2 });
    fireEvent.click(screen.getByRole('button', { name: 'Increase digit 1' }));
    expect(container.querySelector('[data-draft]')).not.toBeNull();
    expect(row(scalar(3)).write).toEqual({ pv: 'SP', value: 3 });
    const apply = screen.getByRole('button', { name: 'APPLY' });
    const sent = await asksFor(() => {
      fireEvent.mouseDown(apply);
      fireEvent.click(apply);
    });
    expect(sent).toEqual([expect.objectContaining(write)]);
  });
});
