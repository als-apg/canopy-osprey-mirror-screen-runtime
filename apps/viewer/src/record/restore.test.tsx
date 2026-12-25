// Restoring a record's setpoints as the operator does it: the host hands over
// a source with the screen, the page asks the host for its values, and the
// click writes what the controls on the screen offer. Page, renderer,
// widgets, write gate and dialog are the real ones; the write backend only
// notes what it is sent.

import { StrictMode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DISCONNECTED_PV, LocalPVService } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService, WriteOutcome } from '@slaclab/canopy-client';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import '../test/memoryStorage.js';
import type { Manifest } from '../api.js';
import { loadConfig } from '../config.js';
import { EmbedThemeContext } from '../pages/EmbedPage.js';
import { ScreenPage } from '../pages/ScreenPage.js';
import { resetScreenDocuments } from '../screenDocuments.js';
import { ServicesContext } from '../services.js';
import type { ViewerServices } from '../services.js';
import { NAVIGATE_MESSAGE } from '../workspace/host/useHostNavigation.js';
import { WorkspacePage } from '../workspace/WorkspacePage.js';
import type { WriteBackend } from '../writeGate/gate.js';
import { ZoomProvider } from '../ZoomContext.js';
import type { ScreenTarget } from '../screenActions/types.js';
import { BIT_PAUSE_S } from './restore.js';

const BASE = 'http://host/lib';
const SOURCE = '1-entry-7';
const CONFIG = { recordRestore: { path: 'record-restore' } };

const MANIFEST: Manifest = {
  screens: ['top', 'panel'].map((id) => ({
    id,
    kind: 'ir' as const,
    title: id,
    category: 'lib',
    path: `screens/${id}.screen.json`,
  })),
};

interface TestNode {
  id: string;
  type: string;
  props: Record<string, unknown>;
  geometry: object;
  children?: TestNode[];
}
const node = (
  type: string,
  props: Record<string, unknown>,
  id: string,
  children?: TestNode[]
): TestNode => ({
  id,
  type,
  props,
  geometry: { x: 10, y: 10, width: 120, height: 30 },
  ...(children ? { children } : {}),
});
const doc = (id: string, children: TestNode[]) => ({
  schemaVersion: '1.1',
  kind: 'screen',
  id,
  metadata: { title: id, source: { type: 'hand-authored' }, size: { width: 400, height: 300 } },
  macros: [],
  root: { ...node('absolute-canvas', {}, 'root', children) },
});

/** The password is 1234. */
const HASH = {
  algorithm: 'sha-256',
  salt: '012bc6799943663ba590f80a501991b8',
  digest: '83dec332b79b0643a902f6720757b62eea0482a9ea87a5453bb4b5389c52e0f3',
};

let docs: Record<string, object>;
let reply: unknown;
let replyStatus: number;
let asked: string[];
let data: Map<string, PVData>;
let listeners: Map<string, Set<PVListener>>;
let binding: string | null;
let link: boolean;
let sent: [string, unknown, string | null | undefined][];
/** What the machine does with a write; by default the channel follows it at once. */
let onSubmit: (pv: string, value: unknown) => WriteOutcome['outcome'];
let services: ViewerServices;

function set(pv: string, value: number | string, more: Partial<PVData> = {}): void {
  const next = {
    ...DISCONNECTED_PV,
    connected: true,
    // As a live source states it.
    valueKind:
      more.enumChoices !== undefined ? 'enum' : typeof value === 'string' ? 'string' : 'scalar',
    value,
    displayValue: String(value),
    ...more,
  } as PVData;
  data.set(pv, next);
  for (const listener of [...(listeners.get(pv) ?? [])]) listener(next);
}

/** A reply of the host for the screen `lib/top`. */
function values(channels: Record<string, unknown>, more: object = {}) {
  return {
    source: SOURCE,
    target: { label: 'VA', binding: 'va@1' },
    screen: { category: 'lib', id: 'top' },
    macros: {},
    values: channels,
    truncated: false,
    ...more,
  };
}
const scalar = (raw: unknown, bits: number[] | null = null) => ({
  kind: 'scalar',
  raw,
  display: String(raw),
  bits,
});

beforeAll(() => registerBuiltinWidgets());

beforeEach(() => {
  delete window.__canopy;
  resetScreenDocuments();
  sessionStorage.clear();
  localStorage.clear();
  docs = {};
  reply = values({});
  replyStatus = 200;
  asked = [];
  data = new Map();
  listeners = new Map();
  binding = 'va@1';
  link = true;
  sent = [];
  onSubmit = (pv, value) => {
    set(pv, value as number);
    return 'confirmed';
  };
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('record-restore')) {
        asked.push(url);
        return new Response(JSON.stringify(reply), { status: replyStatus });
      }
      const id = /\/screens\/(\w+)\.screen\.json/.exec(url)?.[1];
      return new Response(JSON.stringify(id === undefined ? MANIFEST : docs[id]), { status: 200 });
    })
  );
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const pv: PVService = {
    subscribe(name, listener) {
      const held = listeners.get(name) ?? new Set();
      listeners.set(name, held.add(listener));
      listener(data.get(name) ?? DISCONNECTED_PV);
      return () => held.delete(listener);
    },
    put: () => {
      throw new Error('a write went past the gate');
    },
    getSnapshot: (name) => data.get(name),
    connect: () => {},
    disconnect: () => {},
    isConnected: true,
  };
  const writes: WriteBackend = {
    heartbeat: () => ({ seen: true, binding }),
    linkUp: () => link,
    submit: async (name, value, options) => {
      sent.push([name, value, options.binding]);
      const outcome = onSubmit(name, value);
      // The answer takes a moment, as over the network.
      await new Promise((resolve) => setTimeout(resolve, 20));
      return {
        outcome,
        row: outcome as WriteOutcome['row'],
        code: null,
        status: null,
        detail: outcome,
        coalesced: false,
      };
    },
    onHeartbeat: () => () => {},
    confirmWrites: () => true,
    machineLabel: () => 'VA',
    currentValue: (name) => data.get(name)?.value,
  };
  const locals = new LocalPVService();
  locals.connect();
  services = {
    pv,
    formulas: null,
    locals,
    valueSource: 'live',
    writes,
    screenScope: () => ({ pv, formulas: null, locals }),
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete window.__canopy;
});

const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

function open(query = `_canopyRestore=${SOURCE}`, config: object = CONFIG) {
  return render(
    <StrictMode>
      <ServicesContext.Provider value={services}>
        <MemoryRouter initialEntries={[`/s/lib/top?${query}`]}>
          <ScreenPage screensBaseUrl={BASE} chrome category="lib" id="top" config={config} />
        </MemoryRouter>
      </ServicesContext.Provider>
    </StrictMode>
  );
}

const bar = () => screen.queryByTestId('canopy-restore-bar');
const button = () => screen.queryByTestId<HTMLButtonElement>('canopy-restore');
const says = (text: string) => waitFor(() => expect(bar()?.textContent).toContain(text));
const drawn = () => waitFor(() => expect(button()?.disabled).toBe(false));

/** The rows of the open dialog: those to write, and those listed with a reason. */
const rows = () =>
  screen
    .queryAllByTestId('canopy-write-select')
    .map((box) => document.querySelector(`label[for="${box.id}"]`)?.textContent);
const unwritten = () =>
  screen
    .queryAllByTestId('canopy-write-not-restorable')
    .map((row) => [...row.querySelectorAll('td')].slice(1).map((cell) => cell.textContent));

/** Show `children` with the host's `answer`, and press Restore setpoints. */
async function press(children: TestNode[], channels: Record<string, unknown>, more?: object) {
  docs.top = doc('top', children);
  reply = values(channels, more);
  open();
  await drawn();
  fireEvent.click(button()!);
  await flush();
}
async function confirm() {
  fireEvent.click(screen.getByTestId('canopy-write-confirm'));
  // In short steps, so that the page draws what changes between two writes.
  for (let i = 0; i < 20; i++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  }
}

describe('the restore bar', () => {
  it('names the source and target and waits for the screen; nothing runs without the click', async () => {
    docs.top = doc('top', [node('pv-slider', { pv: 'A' }, 'a')]);
    set('A', 1);
    reply = values({ A: scalar(5) });
    open();
    await says(`Setpoints recorded in ${SOURCE} on VA`);
    expect(button()!.disabled).toBe(window.__canopy?.screenStatus !== 'drawn');
    await drawn();
    expect(window.__canopy?.screenStatus).toBe('drawn');
    expect(new URL(asked[0]!).pathname).toBe(`/record-restore/${SOURCE}`);
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(rows()).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('is there only with the route and a source', async () => {
    docs.top = doc('top', [node('pv-slider', { pv: 'A' }, 'a')]);
    set('A', 1);
    open(`_canopyRestore=${SOURCE}`, {});
    await waitFor(() => expect(window.__canopy?.screenStatus).toBe('drawn'));
    expect(bar()).toBeNull();
    cleanup();
    open('');
    await waitFor(() => expect(window.__canopy?.screenStatus).toBe('drawn'));
    expect(bar()).toBeNull();
    expect(asked).toEqual([]);
  });

  it.each([
    [{ target: { label: 'Ring', binding: 'sr@4' }, refused: 'other_target' }, 'recorded on Ring'],
    [{ target: null, refused: 'not_live' }, 'did not come from a live target'],
    [{ target: { label: 'VA', binding: 'va@1' }, refused: 'draft_screen' }, 'draft screen, on VA'],
    [{ refused: 'not_found' }, 'was not found'],
    [{ refused: 7 }, 'no usable answer'],
  ])('shows the refusal %j', async (answer, text) => {
    docs.top = doc('top', []);
    reply = { source: SOURCE, ...answer };
    open();
    await says(text);
    expect(button()).toBeNull();
  });

  it.each([
    ['of another source', { source: '2-entry-7' }, 'no usable answer'],
    ['without a target', { target: null }, 'no usable answer'],
    ['that does not say whether it was cut', { truncated: null }, 'no usable answer'],
    ['of another screen', { screen: { category: 'lib', id: 'x' } }, 'on the screen lib/x'],
    ['with other macros', { macros: { P: 'X' } }, 'other macros'],
    ['with no setpoint', { values: {} }, 'no setpoint'],
  ])('offers nothing for a reply %s', async (_what, more, text) => {
    docs.top = doc('top', [node('pv-slider', { pv: 'A' }, 'a')]);
    reply = values({ A: scalar(5) }, more);
    open();
    await says(text);
    expect(button()).toBeNull();
  });

  it('says why the host could not answer', async () => {
    docs.top = doc('top', []);
    reply = { detail: { code: 'logbook_down', detail: 'The logbook does not answer' } };
    replyStatus = 502;
    open();
    await says('The logbook does not answer');
    expect(button()).toBeNull();
  });

  it('is in a workspace tab too, and each opening by the host asks again', async () => {
    docs.top = doc('top', [node('pv-slider', { pv: 'A' }, 'a')]);
    set('A', 1);
    reply = values({ A: scalar(5) });
    const frame = document.body.appendChild(document.createElement('iframe'));
    vi.spyOn(window, 'parent', 'get').mockReturnValue(
      frame.contentWindow as Window & typeof globalThis
    );
    render(
      <ServicesContext.Provider value={services}>
        <MemoryRouter initialEntries={['/embed/lib/panel']}>
          <ZoomProvider>
            <EmbedThemeContext.Provider
              value={{ mode: 'dark', id: 'dark', anchorRef: { current: null } }}
            >
              <WorkspacePage screensBaseUrl={BASE} config={CONFIG} />
            </EmbedThemeContext.Provider>
          </ZoomProvider>
        </MemoryRouter>
      </ServicesContext.Provider>
    );
    docs.panel = doc('panel', []);
    const navigate = () =>
      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            data: { type: NAVIGATE_MESSAGE, url: `/embed/lib/top?_canopyRestore=${SOURCE}` },
            source: frame.contentWindow,
            origin: window.location.origin,
          })
        );
      });
    await flush();
    navigate();
    await drawn();
    expect(asked).toHaveLength(1);
    navigate();
    await waitFor(() => expect(asked).toHaveLength(2));
    await drawn();
    fireEvent.click(button()!);
    await waitFor(() => expect(rows()).toEqual(['Write A']));
    expect(sent).toEqual([]);
    frame.remove();
  });
});

describe('the rows', () => {
  it('write a whole value through the control on it, one row for two controls', async () => {
    set('A', 1);
    await press([node('pv-slider', { pv: 'A' }, 'a'), node('pv-text-input', { pv: 'A' }, 'b')], {
      A: scalar(5),
    });
    expect(rows()).toEqual(['Write A']);
    expect(unwritten()).toEqual([]);
    expect(sent).toEqual([]);
    await confirm();
    expect(sent).toEqual([['A', 5, 'va@1']]);
  });

  it('take the next control on the channel when the first cannot write the value', async () => {
    set('A', 1);
    await press(
      [
        node('pv-slider', { pv: 'A', minValue: 0, maxValue: 3 }, 'a'),
        node('pv-text-input', { pv: 'A', confirmText: 'Beam will dump.' }, 'b'),
      ],
      { A: scalar(5) }
    );
    expect(rows()).toEqual(['Write A']);
    expect(screen.getByTestId('canopy-write-row-text').textContent).toContain('Beam will dump.');
  });

  it('list every channel no control offers, and never write it', async () => {
    for (const pv of ['OFF', 'HIDDEN', 'CMD', 'READ', 'NAN', 'A']) set(pv, 1);
    set('HIDE', 0);
    await press(
      [
        node('pv-slider', { pv: 'A' }, 'a'),
        node('pv-slider', { pv: 'OFF', enabled: false }, 'off'),
        node('pv-button', { pv: 'HIDDEN', buttonType: 'toggle', visibilityPV: 'HIDE' }, 'hidden'),
        node('pv-button', { pv: 'CMD', pressValue: '1' }, 'cmd'),
        node('pv-label', { pv: 'READ' }, 'read'),
        node('pv-slider', { pv: 'NAN' }, 'nan'),
        node('pv-slider', { pv: 'LOST' }, 'lost'),
      ],
      {
        A: scalar(5),
        OFF: scalar(0),
        HIDDEN: scalar(0),
        CMD: scalar(0),
        READ: scalar(0),
        ABSENT: scalar(0),
        NAN: scalar('NaN'),
        LOST: scalar(0),
        ODD: { kind: 'waveform', raw: [1], bits: null },
        NOBITS: scalar(1, []),
      }
    );
    expect(rows()).toEqual(['Write A']);
    expect(unwritten()).toEqual([
      ['OFF', expect.stringContaining('Disabled')],
      ['HIDDEN', expect.stringContaining('not shown')],
      ['CMD', expect.stringContaining('No control on this screen sets the whole value')],
      ['READ', expect.stringContaining('No control')],
      ['ABSENT', expect.stringContaining('No control')],
      ['NAN', expect.stringContaining('no value that can be written')],
      ['LOST', expect.stringContaining('not connected')],
      ['ODD', expect.stringContaining('cannot be read')],
      ['NOBITS', expect.stringContaining('cannot be read')],
    ]);
    await confirm();
    expect(sent.map(([pv]) => pv)).toEqual(['A']);
  });

  it('with nothing to write only show the list', async () => {
    set('A', 1);
    await press([node('pv-label', { pv: 'A' }, 'a')], { A: scalar(5) }, { truncated: true });
    expect(unwritten()).toHaveLength(1);
    expect(screen.getByTestId('canopy-write-notice').textContent).toContain('cut');
    expect(screen.getByTestId<HTMLButtonElement>('canopy-write-confirm').disabled).toBe(true);
  });

  it('leave out what the operator deselects', async () => {
    set('A', 1);
    set('B', 1);
    await press([node('pv-slider', { pv: 'A' }, 'a'), node('pv-slider', { pv: 'B' }, 'b')], {
      A: scalar(5),
      B: scalar(6),
    });
    fireEvent.click(screen.getAllByTestId('canopy-write-select')[0]!);
    await confirm();
    expect(sent.map(([pv, value]) => [pv, value])).toEqual([['B', 6]]);
  });
});

describe('bits', () => {
  const BIT1 = node('pv-toggle', { pv: 'W', bit: 1 }, 'b1');
  const BIT2 = node('pv-toggle', { pv: 'W', bit: 2 }, 'b2');

  it('are written one by one, and the word keeps its other bits', async () => {
    set('W', 0b1000);
    await press([BIT1, node('pv-text-input', { pv: 'W' }, 'whole')], { W: scalar(0b0011, [1]) });
    expect(rows()).toEqual(['Write W bit 1']);
    await confirm();
    expect(sent.map(([pv, value]) => [pv, value])).toEqual([['W', 0b1010]]);
  });

  it('are never restored as a whole value, nor a whole value as bits', async () => {
    set('W', 0);
    set('V', 0);
    await press(
      [
        node('pv-text-input', { pv: 'W' }, 'whole'),
        node('pv-toggle', { pv: 'V', bit: 1 }, 'v1'),
        node('pv-button', { pv: 'W', bit: 3, pressValue: '1' }, 'press'),
      ],
      { W: scalar(0b1010, [1, 3]), V: scalar(2) }
    );
    expect(rows()).toEqual([]);
    expect(unwritten().map(([name]) => name)).toEqual(['W bit 1', 'W bit 3', 'V']);
  });

  it('of one channel wait until it shows the bit before', async () => {
    set('W', 0);
    // The channel follows a write a little later than the write's answer.
    onSubmit = (pv, value) => {
      setTimeout(() => act(() => set(pv, value as number)), 200);
      return 'confirmed';
    };
    await press([BIT1, BIT2], { W: scalar(0b110, [1, 2]) });
    expect(rows()).toEqual(['Write W bit 1', 'Write W bit 2']);
    await confirm();
    expect(sent.map(([, value]) => value)).toEqual([0b010]);
    await waitFor(() => expect(sent.map(([, value]) => value)).toEqual([0b010, 0b110]), {
      timeout: BIT_PAUSE_S * 1000 + 1000,
    });
    await waitFor(() => expect(data.get('W')?.value).toBe(0b110));
  });

  it('stop when the channel does not show the bit before: the next word would undo it', async () => {
    set('W', 0);
    onSubmit = () => 'confirmed';
    await press([BIT1, BIT2], { W: scalar(0b110, [1, 2]) });
    await confirm();
    await waitFor(
      () =>
        expect(screen.getByTestId('canopy-write-toast').textContent).toContain(
          'does not show the bit'
        ),
      { timeout: BIT_PAUSE_S * 1000 + 1000 }
    );
    expect(sent.map(([, value]) => value)).toEqual([0b010]);
  });
});

describe('a bit of an enum channel', () => {
  const BIT = node('pv-toggle', { pv: 'W', bit: 1 }, 'b1');
  const RECORDED = { kind: 'enum', raw: 2, display: 'C', bits: [1] };

  it('is written where the channel then holds one of its states', async () => {
    set('W', 0, { enumChoices: ['A', 'B', 'C'] });
    await press([BIT], { W: RECORDED });
    expect(rows()).toEqual(['Write W bit 1']);
    await confirm();
    expect(sent.map(([pv, value]) => [pv, value])).toEqual([['W', 2]]);
  });

  it.each([
    ['its value', () => set('W', 1, { enumChoices: ['A', 'B', 'C'] })],
    ['its states', () => set('W', 0, { enumChoices: ['A', 'B'] })],
    ['the number of its states', () => set('W', 0, { enumChoices: ['A', 'B', 'C', 'D'] })],
  ])('is not written once %s changed under the dialog', async (_what, change) => {
    set('W', 0, { enumChoices: ['A', 'B', 'C'] });
    await press([BIT], { W: RECORDED });
    act(change);
    await confirm();
    expect(sent).toEqual([]);
  });
});

describe('a reload while the gate asks', () => {
  const again = node(
    'regular-button',
    { label: 'Again', actions: [{ type: 'reload_display' }] },
    'again'
  );
  const own = () => fireEvent.click(screen.getByText('Again'));
  let screenNow: ScreenTarget | null = null;
  const operator = () => act(() => screenNow!.reload!());
  const prompts = () => screen.queryAllByTestId('canopy-password-dialog').length;
  const settle = async () => {
    for (let i = 0; i < 10; i++) await flush();
  };
  const show = async (children: TestNode[], query = '') => {
    docs.top = doc('top', children);
    render(
      <ServicesContext.Provider value={services}>
        <MemoryRouter initialEntries={[`/s/lib/top?${query}`]}>
          <ScreenPage
            screensBaseUrl={BASE}
            chrome
            category="lib"
            id="top"
            config={CONFIG}
            onScreen={(target) => (screenNow = target)}
          />
        </MemoryRouter>
      </ServicesContext.Provider>
    );
    await waitFor(() => expect(window.__canopy?.screenStatus).toBe('drawn'));
  };
  describe.each([
    ["the screen's own", own],
    ["the operator's", operator],
  ])('%s', (whose, reload) => {
    it.each([
      ['a control', 'password'],
      ['a control', 'dialog'],
      ['an action', 'password'],
      ['an action', 'dialog'],
    ])('closes the prompt of %s (%s) and writes nothing', async (what, how) => {
      services.writes!.confirmWrites = () => how === 'dialog';
      set('A', 0);
      const password = how === 'password' ? { writePasswordHash: HASH } : {};
      const write = { type: 'write_pv', pvName: 'A', value: 1 };
      await show([
        again,
        node('pv-toggle', { pv: 'A', ...password }, 's'),
        node('regular-button', { label: 'Go', actions: [write], ...password }, 'go'),
      ]);
      const click = () =>
        fireEvent.click(what === 'a control' ? screen.getByRole('switch') : screen.getByText('Go'));
      const dialogs = () => prompts() + screen.queryAllByTestId('canopy-write-dialog').length;
      click();
      await flush();
      expect(dialogs()).toBe(1);
      reload();
      await settle();
      expect(dialogs()).toBe(0);
      expect(sent).toEqual([]);
      // The screen drawn anew asks again.
      await waitFor(() => expect(window.__canopy?.screenStatus).toBe('drawn'));
      click();
      await flush();
      expect(dialogs()).toBe(1);
      expect(sent).toEqual([]);
    });

    it('leaves the dialog of a write an action list makes after its own reload', async () => {
      services.writes!.confirmWrites = () => true;
      set('A', 0);
      const list = [{ type: 'reload_display' }, { type: 'write_pv', pvName: 'A', value: 1 }];
      await show([node('regular-button', { label: 'Go', actions: list }, 'go')]);
      const first = document.querySelector('[data-node-id="go"]');
      fireEvent.click(screen.getByText('Go'));
      await settle();
      expect(document.querySelector('[data-node-id="go"]')).not.toBe(first);
      expect(screen.getByTestId('canopy-write-dialog')).toBeTruthy();
      expect(sent).toEqual([]);
      if (whose === "the operator's") {
        // A later reload closes it as any other.
        reload();
        await settle();
        expect(screen.queryByTestId('canopy-write-dialog')).toBeNull();
        expect(sent).toEqual([]);
      } else {
        await confirm();
        expect(sent.map(([pv, value]) => [pv, value])).toEqual([['A', 1]]);
      }
    });

    it('closes the prompt of a restore, opens no other and no dialog', async () => {
      set('A', 1);
      set('B', 1);
      reply = values({ A: scalar(5), B: scalar(6) });
      const locked = (pv: string) => node('pv-slider', { pv, writePasswordHash: HASH }, pv);
      await show([again, locked('A'), locked('B')], `_canopyRestore=${SOURCE}`);
      await drawn();
      fireEvent.click(button()!);
      await flush();
      expect(prompts()).toBe(1);
      reload();
      await settle();
      expect(prompts()).toBe(0);
      expect(screen.queryByTestId('canopy-write-dialog')).toBeNull();
      expect(sent).toEqual([]);
    });

    it('closes the dialog of a restore', async () => {
      set('A', 1);
      reply = values({ A: scalar(5) });
      await show([again, node('pv-slider', { pv: 'A' }, 'a')], `_canopyRestore=${SOURCE}`);
      await drawn();
      fireEvent.click(button()!);
      await flush();
      expect(rows()).toEqual(['Write A']);
      reload();
      await settle();
      expect(screen.queryByTestId('canopy-write-dialog')).toBeNull();
      expect(sent).toEqual([]);
    });
  });
});

describe('what changes after the reply', () => {
  const A = node('pv-slider', { pv: 'A' }, 'a');
  const B = node('pv-slider', { pv: 'B' }, 'b');

  it.each([
    ['another target', () => (binding = 'sr@1'), 'not the target now'],
    ['no binding', () => (binding = null), 'not known'],
    ['a bare state name', () => (binding = 'va'), 'not known'],
    ['a link that is down', () => (link = false), 'not known'],
  ])('refuses the click with %s', async (_what, change, text) => {
    docs.top = doc('top', [A]);
    set('A', 1);
    reply = values({ A: scalar(5) });
    open();
    await drawn();
    change();
    fireEvent.click(button()!);
    await says(text);
    expect(rows()).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('refuses a record without a binding of its own', async () => {
    set('A', 1);
    await press([A], { A: scalar(5) }, { target: { label: 'VA', binding: null } });
    await says('not the target now');
    expect(sent).toEqual([]);
  });

  it('takes the same target in another generation', async () => {
    set('A', 1);
    binding = 'va@9';
    await press([A], { A: scalar(5) });
    await confirm();
    expect(sent).toEqual([['A', 5, 'va@9']]);
  });

  it('stops when the binding changes while the dialog is open, its generation included', async () => {
    set('A', 1);
    await press([A], { A: scalar(5) });
    binding = 'va@2';
    await confirm();
    expect(sent).toEqual([]);
  });

  it('stops before the write whose control no longer offers it', async () => {
    set('A', 1);
    set('B', 1);
    onSubmit = (pv, value) => {
      set(pv, value as number);
      // The next channel is lost while the first is written.
      set('B', 1, { connected: false });
      return 'confirmed';
    };
    await press([A, B], { A: scalar(5), B: scalar(6) });
    await confirm();
    expect(sent.map(([pv]) => pv)).toEqual(['A']);
    expect(screen.getByTestId('canopy-write-toast').textContent).toContain('B: not sent');
  });

  it('stops after a write that is not confirmed', async () => {
    set('A', 1);
    set('B', 1);
    onSubmit = () => 'mismatch';
    await press([A, B], { A: scalar(5), B: scalar(6) });
    await confirm();
    expect(sent.map(([pv]) => pv)).toEqual(['A']);
  });
});

describe('passwords', () => {
  const locked = (pv: string) => node('pv-slider', { pv, writePasswordHash: HASH }, pv);
  const prompts = () => screen.queryAllByTestId('canopy-password-dialog').length;

  it('are asked one after another before the dialog; a cancelled one is not written', async () => {
    set('A', 1);
    set('B', 1);
    await press([locked('A'), locked('B')], { A: scalar(5), B: scalar(6) });
    expect(prompts()).toBe(1);
    expect(button()!.disabled).toBe(true);
    expect(rows()).toEqual([]);
    fireEvent.click(screen.getByTestId('canopy-password-cancel'));
    await flush();
    expect(prompts()).toBe(1);
    expect(rows()).toEqual([]);
    fireEvent.change(screen.getByTestId('canopy-password-input'), { target: { value: '1234' } });
    fireEvent.click(screen.getByTestId('canopy-password-submit'));
    await flush();
    expect(prompts()).toBe(0);
    expect(rows()).toEqual(['Write B']);
    expect(unwritten()).toEqual([['A', expect.stringContaining('password was not given')]]);
    await confirm();
    expect(sent.map(([pv, value]) => [pv, value])).toEqual([['B', 6]]);
    await drawn();
  });

  it.each(['confirmed', 'cancelled', 'stopped'])(
    'given to a %s restore are asked again by the next write by hand',
    async (end) => {
      set('A', 0);
      await press([node('pv-toggle', { pv: 'A', writePasswordHash: HASH }, 'switch')], {
        A: scalar(1),
      });
      if (end === 'stopped') binding = 'va@2';
      // The channel does not follow: nothing draws the switch again.
      fireEvent.change(screen.getByTestId('canopy-password-input'), { target: { value: '1234' } });
      fireEvent.click(screen.getByTestId('canopy-password-submit'));
      await flush();
      expect(rows()).toEqual(end === 'stopped' ? [] : ['Write A']);
      if (end === 'confirmed') await confirm();
      if (end === 'cancelled') fireEvent.click(screen.getByTestId('canopy-write-decline'));
      await flush();
      expect(prompts()).toBe(0);
      const before = sent.length;
      fireEvent.click(screen.getByRole('switch'));
      await flush();
      expect(prompts()).toBe(1);
      expect(sent).toHaveLength(before);
    }
  );

  describe('and a page sender', () => {
    /** How often each channel is kept now. */
    let kept: Map<string, number>;
    const held = () => [...kept].filter(([, n]) => n !== 0).map(([pv]) => pv);
    const sender = (writePasswordHash?: object) =>
      node(
        'pv-radio-group',
        { pv: 'E', selectsPage: { target: 'pages', offset: 0 }, writePasswordHash },
        'sender'
      );
    const pages = node('tabs', { tabs: ['One', 'Two'] }, 'pages', [
      node('text-label', { text: 'page one' }, 'p1'),
      node('text-label', { text: 'page two' }, 'p2'),
    ]);
    const give = async () => {
      fireEvent.change(screen.getByTestId('canopy-password-input'), { target: { value: '1234' } });
      fireEvent.click(screen.getByTestId('canopy-password-submit'));
      await flush();
    };
    const choose = async (at: number) => {
      fireEvent.click(screen.getAllByRole('radio')[at]!);
      await flush();
    };
    beforeEach(() => {
      kept = new Map();
      services.writes!.keep = (pv) => {
        kept.set(pv, (kept.get(pv) ?? 0) + 1);
        let ended = false;
        return () => {
          if (!ended) kept.set(pv, kept.get(pv)! - 1);
          ended = true;
        };
      };
      set('A', 1);
      set('E', 0, { enumChoices: ['OFF', 'ON'], displayValue: 'OFF' });
    });

    it.each(['confirmed', 'cancelled', 'stopped', 'refused'])(
      'keep no channel and no password after a %s restore',
      async (end) => {
        // The channel does not follow: nothing draws the control again.
        onSubmit = () => 'confirmed';
        await press([pages, sender(HASH)], {
          E: { kind: 'enum', raw: 1, display: 'ON', bits: null },
        });
        expect(held()).toEqual([]);
        if (end === 'refused') {
          fireEvent.click(screen.getByTestId('canopy-password-cancel'));
          await flush();
          fireEvent.click(screen.getByTestId('canopy-write-decline'));
        } else {
          if (end === 'stopped') binding = 'va@2';
          await give();
          if (end === 'confirmed' || end === 'cancelled') expect(held()).toEqual(['E']);
          if (end === 'confirmed') await confirm();
          if (end === 'cancelled') fireEvent.click(screen.getByTestId('canopy-write-decline'));
        }
        await flush();
        expect(held()).toEqual([]);
        const before = sent.length;
        await choose(1);
        expect(prompts()).toBe(1);
        expect(held()).toEqual(['E']);
        expect(sent).toHaveLength(before);
        fireEvent.click(screen.getByTestId('canopy-password-cancel'));
        await flush();
        expect(held()).toEqual([]);
      }
    );

    it.each(['confirmed', 'cancelled'])(
      'asked for under the open dialog leave the %s restore as it is',
      async (end) => {
        await press([pages, sender(HASH), node('pv-slider', { pv: 'A' }, 'a')], { A: scalar(5) });
        expect(rows()).toEqual(['Write A']);
        await choose(1);
        expect(prompts()).toBe(1);
        expect(held().sort()).toEqual(['A', 'E']);
        if (end === 'confirmed') await confirm();
        else fireEvent.click(screen.getByTestId('canopy-write-decline'));
        await flush();
        expect(sent.map(([pv]) => pv)).toEqual(end === 'confirmed' ? ['A'] : []);
        expect(held()).toEqual(['E']);
        // The sender's own write comes after it, with a dialog of its own.
        await give();
        expect(rows()).toEqual([]);
        await confirm();
        expect(sent.at(-1)!.slice(0, 2)).toEqual(['E', 1]);
        expect(held()).toEqual([]);
        await choose(0);
        expect(prompts()).toBe(1);
      }
    );
  });

  it('end in no dialog when the target changed meanwhile', async () => {
    set('A', 1);
    await press([locked('A')], { A: scalar(5) });
    binding = 'va@2';
    fireEvent.change(screen.getByTestId('canopy-password-input'), { target: { value: '1234' } });
    fireEvent.click(screen.getByTestId('canopy-password-submit'));
    await says('The target changed');
    expect(rows()).toEqual([]);
    expect(sent).toEqual([]);
  });
});

describe('the rules of a write', () => {
  const A = node('pv-slider', { pv: 'A' }, 'a');
  const B = node('pv-slider', { pv: 'B' }, 'b');
  const lose = (pv: string) => act(() => set(pv, 1, { connected: false }));
  const deselect = (at: number) =>
    void fireEvent.click(screen.getAllByTestId('canopy-write-select')[at]!);
  beforeEach(() => {
    // The gate asks the connection itself, as on a page with a live source.
    services.writes!.connected = (pv) => data.get(pv)?.connected === true;
    services.writes!.writable = (pv) =>
      (data.get(pv) as { writable?: boolean } | undefined)?.writable ?? null;
    set('A', 1);
    set('B', 1);
  });

  it('a channel lost under the open dialog stops the whole run before its first write', async () => {
    await press([A, B], { A: scalar(5), B: scalar(6) });
    lose('B');
    await confirm();
    expect(sent).toEqual([]);
    expect(screen.getByTestId('canopy-write-toast').textContent).toContain('not connected');
  });

  it('a deselected one stops nothing', async () => {
    await press([A, B], { A: scalar(5), B: scalar(6) });
    deselect(1);
    lose('B');
    await confirm();
    expect(sent.map(([pv, value]) => [pv, value])).toEqual([['A', 5]]);
  });

  it('lists what no write may reach: not writable, of no stated kind, an array', async () => {
    const wave = [1, 2, 3] as unknown as number;
    set('RO', 1, { writable: false } as Partial<PVData>);
    set('KINDLESS', 1, { valueKind: undefined });
    set('WAVE', wave, { valueKind: 'waveform' });
    const entry = (pv: string) => node('pv-text-input', { pv }, pv);
    await press(
      [
        A,
        entry('RO'),
        entry('KINDLESS'),
        entry('WAVE'),
        node('waveform-table', { pv: 'WAVE', editable: true }, 'table'),
      ],
      { A: scalar(5), RO: scalar(2), KINDLESS: scalar(2), WAVE: scalar(2) }
    );
    expect(rows()).toEqual(['Write A']);
    expect(unwritten().map(([pv]) => pv)).toEqual(['RO', 'KINDLESS', 'WAVE']);
    await confirm();
    expect(sent.map(([pv]) => pv)).toEqual(['A']);
  });

  it.each([
    ['its elements', { kind: 'waveform', raw: [1, 2, 3], bits: null }],
    ['an array called a scalar', { kind: 'scalar', raw: [1, 2, 3], bits: null }],
    ['what a write changed', { array: { length: 3, changed: [], more: 0 } }],
  ])('writes no array, whole or in part, for a value that is %s', async (_what, value) => {
    set('WAVE', [1, 2, 3] as unknown as number, { valueKind: 'waveform' });
    await press([A, node('waveform-table', { pv: 'WAVE', editable: true }, 'table')], {
      A: scalar(5),
      WAVE: value,
    });
    expect(rows()).toEqual(['Write A']);
    expect(unwritten()).toEqual([['WAVE', expect.stringContaining('cannot be read')]]);
    await confirm();
    expect(sent.map(([pv]) => pv)).toEqual(['A']);
  });

  it.each(['waveform', 'image'])('says that an array (%s) is not restored', async (kind) => {
    set('WAVE', [1, 2, 3] as unknown as number, { valueKind: 'waveform' });
    await press([A, node('waveform-table', { pv: 'WAVE', editable: true }, 'table')], {
      A: scalar(5),
      WAVE: { kind },
    });
    expect(rows()).toEqual(['Write A']);
    expect(unwritten()).toEqual([['WAVE', expect.stringContaining('An array is not restored')]]);
    await confirm();
    expect(sent.map(([pv]) => pv)).toEqual(['A']);
  });

  it('with arrays only shows the list, and nothing to confirm', async () => {
    set('WAVE', [1, 2, 3] as unknown as number, { valueKind: 'waveform' });
    await press([node('waveform-table', { pv: 'WAVE', editable: true }, 'table')], {
      WAVE: { kind: 'waveform' },
    });
    expect(rows()).toEqual([]);
    expect(unwritten()).toEqual([['WAVE', expect.stringContaining('An array is not restored')]]);
    expect(screen.getByTestId<HTMLButtonElement>('canopy-write-confirm').disabled).toBe(true);
    fireEvent.click(screen.getByTestId('canopy-write-confirm'));
    await flush();
    expect(sent).toEqual([]);
  });

  it('a page sender writes its channel and switches no page', async () => {
    set('E', 0, { enumChoices: ['OFF', 'ON'], displayValue: 'OFF' });
    const pages = node('tabs', { tabs: ['One', 'Two'] }, 'pages', [
      node('text-label', { text: 'page one' }, 'p1'),
      node('text-label', { text: 'page two' }, 'p2'),
    ]);
    await press(
      [
        pages,
        node('pv-radio-group', { pv: 'E', selectsPage: { target: 'pages', offset: 0 } }, 'sender'),
      ],
      { E: { kind: 'enum', raw: 1, display: 'ON', bits: null } }
    );
    await confirm();
    expect(sent.map(([pv, value]) => [pv, value])).toEqual([['E', 1]]);
    expect(screen.getByText('page one')).toBeTruthy();
  });
});

describe('the macros the screen is drawn with', () => {
  // A chooser that waits for the reload, a button that reloads, a setpoint on the macro.
  const CHOICES = ['1', '2'];
  const screenOf = () => [
    node('pv-slider', { pv: 'S$(P):SP' }, 'sp'),
    node(
      'macro-chooser',
      {
        macroName: 'P',
        entry: 'list',
        choices: CHOICES,
        reloadOnChange: true,
        addsMissingMacro: false,
      },
      'chooser'
    ),
    node('regular-button', { label: 'Again', actions: [{ type: 'reload_display' }] }, 'again'),
  ];
  const openAt = async (macros: object, channel: string) => {
    docs.top = doc('top', screenOf());
    set('S1:SP', 1);
    set('S2:SP', 1);
    reply = values({ [channel]: scalar(5) }, { macros });
    open(`P=1&_canopyRestore=${SOURCE}`);
    await waitFor(() => expect(window.__canopy?.screenStatus).toBe('drawn'));
  };
  const choose = async (choice: string) => {
    const select = document.querySelector<HTMLSelectElement>('[data-node-id="chooser"] select')!;
    fireEvent.change(select, { target: { value: String(CHOICES.indexOf(choice)) } });
    await flush();
  };

  it('restores a record of the same ones', async () => {
    await openAt({ P: '1' }, 'S1:SP');
    await drawn();
    fireEvent.click(button()!);
    await flush();
    await confirm();
    expect(sent.map(([pv, value]) => [pv, value])).toEqual([['S1:SP', 5]]);
  });

  it('refuses a record of the ones it had before it reloaded itself with others', async () => {
    await openAt({ P: '1' }, 'S1:SP');
    await drawn();
    await choose('2');
    await says('other macros');
    expect(button()).toBeNull();
    expect(sent).toEqual([]);
  });

  it('restores on the screen drawn anew after a reload with the same ones', async () => {
    await openAt({ P: '1' }, 'S1:SP');
    await drawn();
    fireEvent.click(screen.getByRole('button', { name: 'Again' }));
    await flush();
    await drawn();
    fireEvent.click(button()!);
    await flush();
    await confirm();
    expect(sent.map(([pv, value]) => [pv, value])).toEqual([['S1:SP', 5]]);
  });

  it.each([
    ['with the same macros', () => fireEvent.click(screen.getByText('Again'))],
    ['with others', () => choose('2')],
  ])('writes nothing once the screen reloads itself %s under the dialog', async (_what, reload) => {
    await openAt({ P: '1' }, 'S1:SP');
    await drawn();
    fireEvent.click(button()!);
    await flush();
    expect(rows()).toEqual(['Write S1:SP']);
    await reload();
    await flush();
    if (screen.queryByTestId('canopy-write-confirm') !== null) await confirm();
    expect(sent).toEqual([]);
  });

  it('stops part-way when the screen reloads itself between two writes', async () => {
    docs.top = doc('top', [...screenOf(), node('pv-slider', { pv: 'B' }, 'b')]);
    set('S1:SP', 1);
    set('B', 1);
    reply = values({ 'S1:SP': scalar(5), B: scalar(6) }, { macros: { P: '1' } });
    onSubmit = (pv, value) => {
      set(pv, value as number);
      fireEvent.click(screen.getByText('Again'));
      return 'confirmed';
    };
    open(`P=1&_canopyRestore=${SOURCE}`);
    await drawn();
    fireEvent.click(button()!);
    await flush();
    await confirm();
    expect(sent.map(([pv]) => pv)).toEqual(['S1:SP']);
  });
});

describe('config', () => {
  it('keeps the route only with a path', async () => {
    const served = (config: object) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify(config)))
      );
      return loadConfig('http://host/');
    };
    expect((await served(CONFIG)).recordRestore).toEqual(CONFIG.recordRestore);
    expect(await served({ recordRestore: { path: '' } })).not.toHaveProperty('recordRestore');
  });
});
