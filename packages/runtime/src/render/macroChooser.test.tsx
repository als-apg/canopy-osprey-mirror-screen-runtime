// The macro chooser (caQtDM's caReplaceMacro), rendered end to end: its start
// selection, the choices that replace a macro of the top screen and reload
// it, its bound channels (acting only on a change after their first value),
// and the rules that make it inert.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type {
  MacroValues,
  PropertyValue,
  Rule,
  ScreenJSON,
  WidgetNode,
} from '@slaclab/canopy-screen-ir';
import type { FormulaSubscriber } from '../formula.js';
import { FormulaSubscriberContext } from '../formula.js';
import { ActionHostContext } from '../actions/ActionHostContext.js';
import { ScreenRenderer } from './ScreenRenderer.js';

beforeAll(() => {
  registerBuiltinWidgets();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A service whose channels a test sets; a channel never set never connects. */
class Channels implements PVService {
  readonly isConnected = true;
  readonly puts: string[] = [];
  private readonly data = new Map<string, PVData>();
  private readonly listeners = new Map<string, Set<PVListener>>();
  readonly subscribed: string[] = [];

  set(pv: string, value: number | string, enumChoices?: string[]): void {
    const data: PVData = {
      ...DISCONNECTED_PV,
      connected: true,
      value,
      ...(enumChoices ? { enumChoices } : {}),
      valueKind: enumChoices ? 'enum' : typeof value === 'number' ? 'scalar' : 'string',
    };
    this.data.set(pv, data);
    for (const l of this.listeners.get(pv) ?? []) l(data);
  }
  subscribe(pv: string, listener: PVListener): () => void {
    this.subscribed.push(pv);
    // A local channel's declaration (`loc://name?type=&init=`) gives its first value.
    const local = /^(loc:\/\/[^?]+)\?.*\binit=([^&]*)/.exec(pv);
    if (local && !this.data.has(local[1]!)) this.set(local[1]!, decodeURIComponent(local[2]!));
    let set = this.listeners.get(pv);
    if (!set) this.listeners.set(pv, (set = new Set()));
    set.add(listener);
    const data = this.data.get(pv);
    if (data) listener(data);
    return () => set.delete(listener);
  }
  put(pv: string, value: number | string | boolean): void {
    this.puts.push(`${pv}=${String(value)}`);
    if (pv.startsWith('loc://')) this.set(pv, typeof value === 'boolean' ? Number(value) : value);
  }
  getSnapshot(pv: string): PVData | undefined {
    return this.data.get(pv);
  }
  connect(): void {}
  disconnect(): void {}
}

/** A Formula Engine that never answers: a rule over it has no current result. */
const SILENT: FormulaSubscriber = { subscribe: () => () => {} };

const LIST = ['', 'hello', 'hello again', 'hello once more', 'ok'];

function chooser(props: Record<string, unknown>, extra: Partial<WidgetNode> = {}): WidgetNode {
  return {
    id: 'mc',
    type: 'macro-chooser',
    props: {
      macroName: 'NAME',
      entry: 'list',
      choices: LIST,
      reloadOnChange: true,
      addsMissingMacro: false,
      ...props,
    } as Record<string, PropertyValue>,
    geometry: { x: 10, y: 10, width: 160, height: 24 },
    ...extra,
  };
}

/** A button reloading the screen (`reload_display`). */
function reloadButton(extra: Record<string, unknown> = {}): WidgetNode {
  return {
    id: 'rl',
    type: 'regular-button',
    props: {
      label: 'Reload',
      actions: [{ type: 'reload_display' }],
      ...extra,
    } as Record<string, PropertyValue>,
    geometry: { x: 10, y: 60, width: 100, height: 30 },
  };
}

function doc(
  children: WidgetNode[],
  extra: Partial<ScreenJSON> = {},
  declared: ScreenJSON['macros'] = []
): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'chooser',
    metadata: {
      title: 'chooser',
      source: { type: 'caqtdm-converter' },
      size: { width: 400, height: 300 },
    },
    macros: declared,
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 400, height: 300 },
      children,
    },
    ...extra,
  };
}

function makeHost() {
  return {
    resolveManifest: () => null,
    navigate: vi.fn(),
    openWindow: vi.fn(),
    close: vi.fn(),
    showError: vi.fn(),
    reload: vi.fn<(macros?: MacroValues) => void>(),
  };
}

function show(
  screenDoc: ScreenJSON,
  opts: {
    macros?: MacroValues;
    service?: Channels;
    subscriber?: FormulaSubscriber;
    resolveScreen?: (ref: string) => Promise<ScreenJSON>;
  } = {}
) {
  const service = opts.service ?? new Channels();
  const host = makeHost();
  const tree = (
    <PVServiceProvider service={service}>
      <ActionHostContext.Provider value={host}>
        <ScreenRenderer
          screen={screenDoc}
          {...(opts.macros ? { macros: opts.macros } : {})}
          {...(opts.resolveScreen ? { resolveScreen: opts.resolveScreen } : {})}
        />
      </ActionHostContext.Provider>
    </PVServiceProvider>
  );
  render(
    opts.subscriber ? (
      <FormulaSubscriberContext.Provider value={opts.subscriber}>
        {tree}
      </FormulaSubscriberContext.Provider>
    ) : (
      tree
    )
  );
  return { host, service };
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

function select(): HTMLSelectElement {
  return document.querySelector<HTMLSelectElement>('[data-node-id="mc"] select')!;
}
function options(): string[] {
  return Array.from(select().options).map((o) => o.textContent ?? '');
}
function selectedText(): string {
  const s = select();
  return s.options[s.selectedIndex]?.textContent ?? '';
}
/**
 * Inert as any control that writes nothing (ND-115): the host's frame or the
 * lost cue marks it, so it keeps its full colours, never the browser's faded
 * disabled look; it says it is inert, and a press or a key changes nothing.
 */
function expectInert() {
  const s = select();
  expect(s.disabled, 'not the faded native disabled look').toBe(false);
  expect(s.getAttribute('aria-disabled')).toBe('true');
  expect(fireEvent.mouseDown(s), 'a press opens no list').toBe(false);
  expect(fireEvent.keyDown(s, { key: 'ArrowDown' }), 'a key moves no choice').toBe(false);
}
async function pick(index: number) {
  fireEvent.change(select(), { target: { value: String(index) } });
  await flush();
}
async function clickReload() {
  fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
  await flush();
}

describe('macro-chooser: the start selection', () => {
  it('is the passed value, and never reloads', async () => {
    const { host } = show(doc([chooser({})]), { macros: { NAME: 'hello again' } });
    await flush();
    expect(options()).toEqual(LIST);
    expect(selectedText()).toBe('hello again');
    expect(host.reload).not.toHaveBeenCalled();
  });

  it('appends a passed value the list lacks', async () => {
    const { host } = show(doc([chooser({})]), { macros: { NAME: 'elsewhere' } });
    await flush();
    expect(options()).toEqual([...LIST, 'elsewhere']);
    expect(selectedText()).toBe('elsewhere');
    expect(host.reload).not.toHaveBeenCalled();
  });

  it('is the blank entry when macroName was not passed, nothing appended', async () => {
    const { host } = show(doc([chooser({})]));
    await flush();
    expect(options()).toEqual(LIST);
    expect(select().selectedIndex).toBe(0);
    expect(host.reload).not.toHaveBeenCalled();
  });

  it('ignores a declared default: the key is not had', async () => {
    const { host } = show(
      doc([chooser({}), reloadButton()], {}, [{ name: 'NAME', default: 'ok' }])
    );
    await flush();
    expect(select().selectedIndex).toBe(0);
    expect(options()).toEqual(LIST);
    // Not had and not added: a choice replaces nothing and reloads nothing.
    await pick(2);
    expect(host.reload).not.toHaveBeenCalled();
    await clickReload();
    expect(host.reload).toHaveBeenCalledWith({});
  });
});

describe('macro-chooser: a choice', () => {
  it('with reloadOnChange reloads at once with the value, a space included', async () => {
    const { host } = show(doc([chooser({})]), { macros: { NAME: 'hello' } });
    await flush();
    await pick(2);
    expect(host.reload).toHaveBeenCalledTimes(1);
    expect(host.reload).toHaveBeenCalledWith({ NAME: 'hello again' });
  });

  it('of the blank entry never reloads', async () => {
    const { host } = show(doc([chooser({})]), { macros: { NAME: 'hello' } });
    await flush();
    await pick(0);
    expect(host.reload).not.toHaveBeenCalled();
  });

  it('without reloadOnChange waits for a reload_display, which reloads with it', async () => {
    const { host } = show(doc([chooser({ reloadOnChange: false }), reloadButton()]), {
      macros: { NAME: 'hello' },
    });
    await flush();
    await pick(4);
    expect(host.reload).not.toHaveBeenCalled();
    await clickReload();
    expect(host.reload).toHaveBeenCalledWith({ NAME: 'ok' });
  });

  it('of a key the screen lacks replaces nothing without addsMissingMacro', async () => {
    const { host } = show(doc([chooser({ macroName: 'DEV' }), reloadButton()]), {
      macros: { NAME: 'hello' },
    });
    await flush();
    await pick(1);
    expect(host.reload).not.toHaveBeenCalled();
    await clickReload();
    expect(host.reload).toHaveBeenCalledWith({});
  });

  it('of a key the screen lacks adds it with addsMissingMacro', async () => {
    const { host } = show(doc([chooser({ macroName: 'DEV', addsMissingMacro: true })]));
    await flush();
    await pick(3);
    expect(host.reload).toHaveBeenCalledWith({ DEV: 'hello once more' });
  });

  it('of a passed key that is empty replaces it', async () => {
    const { host } = show(doc([chooser({})]), { macros: { NAME: '' } });
    await flush();
    await pick(1);
    expect(host.reload).toHaveBeenCalledWith({ NAME: 'hello' });
  });
});

describe('macro-chooser: entries', () => {
  it('channel offers the enum states and reloads above index 0', async () => {
    const service = new Channels();
    service.set('CHOOSER:mode', 0, ['FAST', 'SLOW', 'OFF']);
    const { host } = show(doc([chooser({ entry: 'channel', pv: 'CHOOSER:mode', choices: [] })]), {
      macros: { NAME: 'SLOW' },
      service,
    });
    await flush();
    expect(options()).toEqual(['FAST', 'SLOW', 'OFF']);
    expect(selectedText()).toBe('SLOW');
    await pick(2);
    expect(host.reload).toHaveBeenCalledWith({ NAME: 'OFF' });
    host.reload.mockClear();
    await pick(0);
    expect(host.reload).not.toHaveBeenCalled();
    // The chooser writes no channel.
    expect(service.puts).toEqual([]);
  });

  it('typed commits on Enter and reloads with the text', async () => {
    const { host } = show(doc([chooser({ entry: 'typed', choices: [] })]), {
      macros: { NAME: 'A' },
    });
    await flush();
    const input = document.querySelector<HTMLInputElement>('[data-node-id="mc"] input')!;
    expect(input.value).toBe('A');
    fireEvent.change(input, { target: { value: 'hello again' } });
    await flush();
    expect(host.reload).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    await flush();
    expect(host.reload).toHaveBeenCalledWith({ NAME: 'hello again' });
  });

  it('typed, inert: read-only at full colours, Enter commits nothing', async () => {
    const { host } = show(doc([chooser({ entry: 'typed', choices: [], enabled: false })]), {
      macros: { NAME: 'A' },
    });
    await flush();
    const input = document.querySelector<HTMLInputElement>('[data-node-id="mc"] input')!;
    expect(input.disabled, 'not the faded native disabled look').toBe(false);
    expect(input.readOnly).toBe(true);
    expect(input.getAttribute('aria-disabled')).toBe('true');
    fireEvent.keyDown(input, { key: 'Enter' });
    await flush();
    expect(host.reload).not.toHaveBeenCalled();
  });
});

describe('macro-chooser: bound channels', () => {
  it('valueChannel: the first value is no choice; a change selects, appends or replaces its append', async () => {
    const service = new Channels();
    service.set('SIM:VALUE', 'hello again');
    const { host } = show(doc([chooser({ valueChannel: 'SIM:VALUE' })]), {
      macros: { NAME: 'hello' },
      service,
    });
    await flush();
    expect(selectedText()).toBe('hello');
    expect(host.reload).not.toHaveBeenCalled();

    act(() => service.set('SIM:VALUE', 'ok'));
    await flush();
    expect(selectedText()).toBe('ok');
    expect(options()).toEqual(LIST);
    expect(host.reload).toHaveBeenLastCalledWith({ NAME: 'ok' });

    act(() => service.set('SIM:VALUE', 'new one'));
    await flush();
    expect(options()).toEqual([...LIST, 'new one']);
    expect(selectedText()).toBe('new one');
    expect(host.reload).toHaveBeenLastCalledWith({ NAME: 'new one' });

    act(() => service.set('SIM:VALUE', 'newer'));
    await flush();
    expect(options()).toEqual([...LIST, 'newer']);
    expect(host.reload).toHaveBeenLastCalledWith({ NAME: 'newer' });
    expect(host.reload).toHaveBeenCalledTimes(3);
  });

  it('indexChannel: a change to i selects entry i and reloads above 0', async () => {
    const service = new Channels();
    service.set('SIM:INDEX', 4);
    const { host } = show(doc([chooser({ indexChannel: 'SIM:INDEX' })]), {
      macros: { NAME: 'hello' },
      service,
    });
    await flush();
    expect(selectedText()).toBe('hello');
    expect(host.reload).not.toHaveBeenCalled();
    act(() => service.set('SIM:INDEX', 2));
    await flush();
    expect(host.reload).toHaveBeenCalledWith({ NAME: 'hello again' });
    act(() => service.set('SIM:INDEX', 0));
    await flush();
    expect(host.reload).toHaveBeenCalledTimes(1);
    // Out of range: nothing.
    act(() => service.set('SIM:INDEX', 99));
    await flush();
    expect(host.reload).toHaveBeenCalledTimes(1);
  });

  it('nameChannel sets the key and never reloads', async () => {
    const service = new Channels();
    service.set('SIM:NAME', '');
    const { host } = show(doc([chooser({ nameChannel: 'SIM:NAME', addsMissingMacro: true })]), {
      macros: { NAME: 'hello' },
      service,
    });
    await flush();
    act(() => service.set('SIM:NAME', 'OTHER'));
    await flush();
    expect(host.reload).not.toHaveBeenCalled();
    await pick(1);
    expect(host.reload).toHaveBeenCalledWith({ OTHER: 'hello' });
  });

  it('a formula:// bound channel is refused with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { service, host } = show(doc([chooser({ indexChannel: 'formula://pick' })]), {
      macros: { NAME: 'hello' },
    });
    await flush();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("indexChannel 'formula://pick'"));
    expect(service.subscribed).not.toContain('formula://pick');
    expect(host.reload).not.toHaveBeenCalled();
  });

  it('a screen with a wired empty line edit starts without reloading, its macros unchanged', async () => {
    const edit: WidgetNode = {
      id: 'edit',
      type: 'pv-text-input',
      props: { pv: 'loc://valueEdit', writeOnEnter: true },
      geometry: { x: 200, y: 10, width: 120, height: 24 },
    };
    const { host } = show(
      doc([chooser({ valueChannel: 'loc://valueEdit' }), edit, reloadButton()], {
        localChannels: ['loc://valueEdit?type=str&init='],
      }),
      { macros: { NAME: 'hello' } }
    );
    await flush();
    await flush();
    expect(host.reload).not.toHaveBeenCalled();
    expect(selectedText()).toBe('hello');
    await clickReload();
    expect(host.reload).toHaveBeenCalledWith({});
    host.reload.mockClear();
    // The line edit is a writer as today: committing its text is a value change.
    const field = document.querySelector<HTMLInputElement>('[data-node-id="edit"] input')!;
    fireEvent.change(field, { target: { value: 'hello again' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await flush();
    await flush();
    expect(selectedText()).toBe('hello again');
    expect(host.reload).toHaveBeenCalledWith({ NAME: 'hello again' });
  });
});

describe('macro-chooser: inert', () => {
  const unansweredEnabled: Rule = {
    id: 'r-1',
    name: 'gate',
    targetProperty: 'enabled',
    pvs: [{ name: 'DEV:GATE', trigger: true }],
    conditions: [{ expression: '{0} == 0', value: true }],
    default: false,
  };

  it('an indexChannel change under an unanswered enabled rule neither reloads nor stores', async () => {
    const service = new Channels();
    service.set('SIM:INDEX', 0);
    const { host } = show(
      doc([
        chooser(
          { indexChannel: 'SIM:INDEX', reloadOnChange: true },
          { rules: [unansweredEnabled] }
        ),
        reloadButton(),
      ]),
      { macros: { NAME: 'hello' }, service, subscriber: SILENT }
    );
    await flush();
    const wrapper = document.querySelector('[data-node-id="mc"]')!;
    expect(wrapper.getAttribute('aria-disabled')).toBe('true');
    expectInert();
    act(() => service.set('SIM:INDEX', 2));
    await flush();
    act(() => service.set('SIM:INDEX', 3));
    await flush();
    expect(host.reload).not.toHaveBeenCalled();
    await clickReload();
    expect(host.reload).toHaveBeenCalledWith({});
  });

  it('enabled: false disables it', async () => {
    show(doc([chooser({ enabled: false })]), { macros: { NAME: 'hello' } });
    await flush();
    expectInert();
  });

  it('an unanswered visible rule: not drawn, no list to choose from', async () => {
    const unansweredVisible: Rule = { ...unansweredEnabled, targetProperty: 'visible' };
    show(doc([chooser({}, { rules: [unansweredVisible] })]), {
      macros: { NAME: 'hello' },
      subscriber: SILENT,
    });
    await flush();
    expect(document.querySelector('[data-node-id="mc"] select')).toBeNull();
  });
});

// caQtDM reloads the window unchanged when a caReplaceMacro's key is not one
// of the window's macros and defineInexistentMacro is off
// (replacemacro.h:150-155, caqtdm_lib.cpp:1312-1351): the choice does
// nothing. Here such a chooser is framed read-only and says why.
describe('macro-chooser: nothing to replace', () => {
  const node = () => document.querySelector<HTMLElement>('[data-node-id="mc"]')!;
  const framed = () => node().querySelector('[data-canopy-read-only]') !== null;

  it('a key the screen lacks: framed, inert, the hover names the key', async () => {
    show(doc([chooser({ macroName: 'DEV' })]), { macros: { NAME: 'hello' } });
    await flush();
    expect(framed()).toBe(true);
    expect(node().getAttribute('aria-disabled')).toBe('true');
    expect(node().title).toBe('Nothing to replace here: the screen has no macro DEV');
    expectInert();
  });

  it('a bare screen frames it', async () => {
    show(doc([chooser({})]));
    await flush();
    expect(framed()).toBe(true);
    expect(node().title).toBe('Nothing to replace here: the screen has no macro NAME');
  });

  it('a key the screen has: no frame, it acts', async () => {
    show(doc([chooser({})]), { macros: { NAME: 'hello' } });
    await flush();
    expect(framed()).toBe(false);
    expect(node().hasAttribute('aria-disabled')).toBe(false);
    expect(select().disabled).toBe(false);
  });

  it('addsMissingMacro on a bare screen: no frame, it adds its key (ND-114)', async () => {
    const { host } = show(doc([chooser({ addsMissingMacro: true })]));
    await flush();
    expect(framed()).toBe(false);
    await pick(1);
    expect(host.reload).toHaveBeenCalledWith({ NAME: 'hello' });
  });

  it('a nameChannel that names a key the screen has lifts the frame', async () => {
    const service = new Channels();
    service.set('SIM:NAME', 'DEV');
    const { host } = show(doc([chooser({ macroName: 'DEV', nameChannel: 'SIM:NAME' })]), {
      macros: { NAME: 'hello' },
      service,
    });
    await flush();
    expect(framed()).toBe(true);
    act(() => service.set('SIM:NAME', 'NAME'));
    await flush();
    expect(framed()).toBe(false);
    await pick(2);
    expect(host.reload).toHaveBeenCalledWith({ NAME: 'hello again' });
  });

  it('enabled: false keeps its own reason, framed', async () => {
    show(doc([chooser({ enabled: false })]), { macros: { NAME: 'hello' } });
    await flush();
    expect(framed()).toBe(true);
    expect(node().title).not.toContain('Nothing to replace');
  });
});

describe('macro-chooser: one store per top screen', () => {
  it('a chooser inside an embed replaces the top screen macro', async () => {
    const child = doc([chooser({ reloadOnChange: false })]);
    const embed: WidgetNode = {
      id: 'emb',
      type: 'embedded-display',
      props: { file: 'child.json' },
      geometry: { x: 0, y: 100, width: 300, height: 100 },
    };
    const { host } = show(doc([embed, reloadButton()]), {
      macros: { NAME: 'hello' },
      resolveScreen: () => Promise.resolve(child),
    });
    await flush();
    await flush();
    await pick(4);
    expect(host.reload).not.toHaveBeenCalled();
    await clickReload();
    expect(host.reload).toHaveBeenCalledWith({ NAME: 'ok' });
  });
});

describe('the typed chooser as a field', () => {
  it('has the one thin border of the entries, the same on every side, framed or not', () => {
    for (const props of [{ macroName: 'NAME' }, { macroName: 'NO_SUCH_KEY' }]) {
      cleanup();
      const { container } = render(
        <PVServiceProvider service={new Channels()}>
          <ScreenRenderer
            screen={doc([chooser({ entry: 'typed', choices: [], ...props })])}
            macros={{ NAME: 'a' }}
          />
        </PVServiceProvider>
      );
      const framed = container.querySelector('[data-canopy-read-only]') !== null;
      expect(framed).toBe(props.macroName === 'NO_SUCH_KEY');
      const { style } = container.querySelector<HTMLElement>('[data-macro-chooser="typed"]')!;
      for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
        expect(style[`border${side}Width`], side).toBe('1px');
        expect(style[`border${side}Style`], side).toBe('solid');
      }
      // One colour for all four sides, the entries' own.
      expect(style.borderColor).toBe('var(--cds-border-strong, #8d8d8d)');
    }
  });
});
