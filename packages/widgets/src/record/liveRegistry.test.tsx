// The live registry: a small screen is mounted under a host that reports its
// nodes the way the renderer does (a node's facts, its handle around its
// widget and the nodes under it), and the registry is read back. Covered: the
// host facts under the widget key, the password as a fact only, the text a
// widget shows (formatted, never typed or staged, none while disconnected),
// the active page of a tab container and its switch, two tab containers under
// their own keys, entries leaving on unmount, a widget hiding itself and the
// nodes under it, a node its rules hide, a node of an embedded screen under
// its instance key, and each channel's write kind and bit.
import type React from 'react';
import { useContext, useMemo } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService } from '../writeGate/types.js';
import type { StagingStore } from '../staging/staging.js';
import type { LiveChannel, LiveRegistry as Registry, LiveRuleArm } from './liveRegistry.js';

let pvState: Record<string, { connected: boolean; value: number | string; units?: string }> = {};

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: (address && pvState[address]?.connected) || false,
    value: address ? pvState[address]?.value : undefined,
    displayValue: address ? String(pvState[address]?.value ?? '') : '',
    units: address ? (pvState[address]?.units ?? '') : '',
    severity: 0,
    precision: 0,
    enumChoices: undefined,
    put: vi.fn(),
  }),
}));

const W = await import('../pv-wrappers/CarbonWidgets.js');
const { TabPages } = await import('../shared/TabPages.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const { Staging, createStagingStore } = await import('../staging/staging.js');
const L = await import('./liveRegistry.js');

const Display = W.CarbonPVTextDisplay as React.FC<WidgetRendererProps>;
const Input = W.CarbonPVTextInput as React.FC<WidgetRendererProps>;
const Button = W.CarbonPVButton as React.FC<WidgetRendererProps>;

let registry: Registry;
beforeEach(() => {
  registry = new L.LiveRegistry();
  pvState = {
    'SIM:RB': { connected: true, value: 1.23456, units: 'mm' },
    'SIM:SP': { connected: true, value: 1 },
    'SIM:OFF': { connected: false, value: 0 },
    'SIM:VIS': { connected: true, value: 0 },
  };
});
afterEach(cleanup);

const widget = (props: Record<string, unknown>) =>
  ({
    id: 'w',
    layout: { x: 0, y: 0, width: 120, height: 24 },
    props,
    isSelected: false,
    isEditing: false,
  }) as unknown as WidgetRendererProps;

interface NodeProps {
  id: string;
  /** The screen instance the node belongs to; '' for the top screen. */
  instance?: string;
  type?: string;
  visible?: boolean;
  rules?: LiveRuleArm[];
  channels?: LiveChannel[];
  password?: boolean;
  children?: ReactNode;
}

/** A node as the renderer mounts it: its facts reported, its handle around what it draws. */
function Node({
  id,
  instance = '',
  type = 'group',
  visible = true,
  rules = [],
  channels = [],
  password = false,
  children,
}: NodeProps) {
  const parent = useContext(L.LiveNodeContext);
  const key = `${instance}#${id}`;
  const handle = useMemo(() => ({ registry, key }), [key]);
  L.useLiveNode(handle, {
    nodeId: id,
    type,
    parent: parent?.key ?? null,
    rules,
    channels,
    visible,
    password,
  });
  // A node its rules hide keeps its own report and draws nothing under it.
  return (
    <L.LiveNodeContext.Provider value={handle}>
      {visible ? children : null}
    </L.LiveNodeContext.Provider>
  );
}

/** A widget that hides itself. */
function SelfHidden({ children }: { children?: ReactNode }) {
  L.useLiveHidden(true);
  return <>{children}</>;
}

const entry = (key: string) => registry.get(key);
const keys = () =>
  registry
    .entries()
    .map((e) => e.key)
    .sort();

describe('host facts', () => {
  it('reports a mounted node under its widget key with its facts', () => {
    const rules = [
      { prop: 'visible', arm: 1 },
      { prop: 'foregroundColor', arm: null },
    ];
    const channels: LiveChannel[] = [{ prop: 'pv', name: 'SIM:SP', write: 'setpoint' }];
    render(
      <Node id="root" type="absolute-canvas">
        <Node id="sp" type="text-entry" rules={rules} channels={channels} password />
      </Node>
    );
    expect(keys()).toEqual(['#root', '#sp']);
    expect(entry('#sp')).toEqual({
      key: '#sp',
      nodeId: 'sp',
      type: 'text-entry',
      parent: '#root',
      rules,
      channels,
      visible: true,
      password: true,
      display: {},
      tab: null,
      draws: true,
    });
    expect(entry('#root')!.parent).toBeNull();
  });

  it('holds the password as a fact only', () => {
    render(<Node id="n" password />);
    const text = JSON.stringify(registry.entries());
    expect(entry('#n')!.password).toBe(true);
    expect(text).not.toMatch(/hash|secret|salt/i);
  });

  it('tells its subscribers of a change and keeps one snapshot until then', () => {
    const heard = vi.fn();
    const off = registry.subscribe(heard);
    render(<Node id="n" />);
    expect(heard).toHaveBeenCalled();
    const first = registry.entries();
    expect(registry.entries()).toBe(first);
    heard.mockClear();
    off();
    cleanup();
    expect(heard).not.toHaveBeenCalled();
    expect(registry.entries()).not.toBe(first);
  });
});

describe('displayed text', () => {
  it('is the text the widget formats from the channel value', () => {
    render(
      <Node id="rb">
        <Display {...widget({ pvName: 'SIM:RB', precision: 2, precisionFromPV: false })} />
      </Node>
    );
    const shown = document.querySelector('.carbon-pv-display__value')?.textContent;
    expect(entry('#rb')!.display).toEqual({ 'SIM:RB': '1.23 mm' });
    expect(shown).toContain('1.23 mm');
  });

  it('is absent for a channel that is not connected', () => {
    render(
      <Node id="off">
        <Display {...widget({ pvName: 'SIM:OFF' })} />
      </Node>
    );
    expect(entry('#off')!.display).toEqual({});
  });

  it('follows a new value', () => {
    const view = render(
      <Node id="rb">
        <Display {...widget({ pvName: 'SIM:SP' })} />
      </Node>
    );
    expect(entry('#rb')!.display).toEqual({ 'SIM:SP': '1' });
    pvState['SIM:SP'] = { connected: true, value: 7 };
    view.rerender(
      <Node id="rb">
        <Display {...widget({ pvName: 'SIM:SP' })} />
      </Node>
    );
    expect(entry('#rb')!.display).toEqual({ 'SIM:SP': '7' });
  });

  it('of an entry is never the text being typed', () => {
    render(
      <Node id="sp">
        <Input {...widget({ pvName: 'SIM:SP' })} />
      </Node>
    );
    const input = document.querySelector('input') as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '42' } });
    expect(input.value).toBe('42');
    expect(entry('#sp')!.display).toEqual({ 'SIM:SP': '1' });
  });

  it('of an entry is never a staged value', async () => {
    const store: StagingStore = createStagingStore();
    const gate: WriteGateService = { confirmWrites: () => false, run: async () => [] };
    render(
      <WriteGate.Provider value={gate}>
        <Staging.Provider value={store}>
          <Node id="sp">
            <Input {...widget({ pvName: 'SIM:SP', stage: 'view' })} />
          </Node>
        </Staging.Provider>
      </WriteGate.Provider>
    );
    const input = document.querySelector('input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '2.50' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(store.list('view')).toHaveLength(1);
    expect(input.value).toBe('2.50');
    expect(entry('#sp')!.display).toEqual({ 'SIM:SP': '1' });
    expect(JSON.stringify(registry.entries())).not.toContain('2.5');
  });

  it('leaves with the widget', () => {
    const view = render(
      <Node id="rb">
        <Display {...widget({ pvName: 'SIM:SP' })} />
      </Node>
    );
    view.rerender(<Node id="rb" />);
    expect(entry('#rb')!.display).toEqual({});
  });
});

function Tabs({ id, pages }: { id: string; pages: string[] }) {
  return (
    <Node id={id} type="group">
      <TabPages titles={pages.map((p) => `${id}:${p}`)} width={200} height={100} props={{}}>
        {pages.map((p) => (
          <Node key={p} id={p} />
        ))}
      </TabPages>
    </Node>
  );
}

describe('tab containers', () => {
  it('report the page shown; a switch updates it and the mounted pages', () => {
    render(<Tabs id="t" pages={['a', 'b']} />);
    expect(entry('#t')!.tab).toBe(0);
    expect(keys()).toEqual(['#a', '#t']);
    fireEvent.click(screen.getByText('t:b'));
    expect(entry('#t')!.tab).toBe(1);
    expect(keys()).toEqual(['#b', '#t']);
    expect(entry('#b')!.parent).toBe('#t');
  });

  it('keep their own keys', () => {
    render(
      <Node id="root">
        <Tabs id="t1" pages={['a1', 'b1']} />
        <Tabs id="t2" pages={['a2', 'b2']} />
      </Node>
    );
    fireEvent.click(screen.getByText('t2:b2'));
    expect(entry('#t1')!.tab).toBe(0);
    expect(entry('#t2')!.tab).toBe(1);
    expect(keys()).toEqual(['#a1', '#b2', '#root', '#t1', '#t2']);
  });
});

describe('unmount', () => {
  it('removes the entries of the nodes that unmount', () => {
    const view = render(
      <Node id="root">
        <Node id="a" />
        <Node id="b" />
      </Node>
    );
    view.rerender(
      <Node id="root">
        <Node id="a" />
      </Node>
    );
    expect(keys()).toEqual(['#a', '#root']);
    view.unmount();
    expect(registry.entries()).toEqual([]);
  });
});

describe('draws', () => {
  it('is false for a button its visibility channel hides, true when it shows', () => {
    const view = render(
      <Node id="btn">
        <Button {...widget({ controlPV: 'SIM:SP', visibilityPV: 'SIM:VIS', label: 'Go' })} />
      </Node>
    );
    expect(document.querySelector('button')).toBeNull();
    expect(entry('#btn')!.draws).toBe(false);
    pvState['SIM:VIS'] = { connected: true, value: 1 };
    view.rerender(
      <Node id="btn">
        <Button {...widget({ controlPV: 'SIM:SP', visibilityPV: 'SIM:VIS', label: 'Go' })} />
      </Node>
    );
    expect(document.querySelector('button')).not.toBeNull();
    expect(entry('#btn')!.draws).toBe(true);
  });

  it('is false for an invisible button', () => {
    render(
      <Node id="btn">
        <Button {...widget({ controlPV: 'SIM:SP', invisible: true })} />
      </Node>
    );
    expect(entry('#btn')!.draws).toBe(false);
  });

  it('is false under an enclosing node that hides itself', () => {
    render(
      <Node id="outer">
        <SelfHidden>
          <Node id="inner">
            <Node id="leaf" />
          </Node>
        </SelfHidden>
      </Node>
    );
    expect(entry('#outer')!.draws).toBe(false);
    expect(entry('#inner')!.draws).toBe(false);
    expect(entry('#leaf')!.draws).toBe(false);
  });

  it('is false for a node its rules hide, whose children are not mounted', () => {
    render(
      <Node id="root">
        <Node id="hidden" visible={false} rules={[{ prop: 'visible', arm: 0 }]}>
          <Node id="child" />
        </Node>
        <Node id="shown" />
      </Node>
    );
    expect(entry('#hidden')!.draws).toBe(false);
    expect(entry('#child')).toBeUndefined();
    expect(entry('#shown')!.draws).toBe(true);
  });
});

describe('embedded screens', () => {
  it('report their nodes under the instance key, enclosed by the embed', () => {
    render(
      <Node id="root">
        <Node id="emb" type="embedded-display">
          <Node id="root" instance="/0:emb">
            <Node id="rb" instance="/0:emb">
              <Display {...widget({ pvName: 'SIM:SP' })} />
            </Node>
          </Node>
        </Node>
      </Node>
    );
    expect(keys()).toEqual(['#emb', '#root', '/0:emb#rb', '/0:emb#root']);
    expect(entry('/0:emb#root')!.parent).toBe('#emb');
    expect(entry('/0:emb#rb')!.nodeId).toBe('rb');
    expect(entry('/0:emb#rb')!.display).toEqual({ 'SIM:SP': '1' });
  });
});

describe('liveChannels', () => {
  const sources = [
    { prop: 'pv', name: 'SIM:SP' },
    { prop: 'readback_pv', name: 'SIM:RB' },
  ];

  it('gives a toggle button its control channel as a setpoint, its readback none', () => {
    const channels = L.liveChannels(
      sources,
      {
        type: 'PVButton',
        props: { controlPV: 'SIM:SP', readbackPV: 'SIM:RB', buttonType: 'toggle' },
      },
      {}
    );
    expect(channels).toEqual([
      { prop: 'pv', name: 'SIM:SP', write: 'setpoint' },
      { prop: 'readback_pv', name: 'SIM:RB', write: null },
    ]);
  });

  it('gives a push button its control channel as a command', () => {
    const channels = L.liveChannels(
      sources,
      { type: 'PVButton', props: { controlPV: 'SIM:SP', readbackPV: 'SIM:RB' } },
      {}
    );
    expect(channels[0]!.write).toBe('command');
  });

  it('gives the bit on the written channel only', () => {
    const channels = L.liveChannels(
      sources,
      { type: 'PVCheckbox', props: { pvName: 'SIM:SP', bit: 3 } },
      {}
    );
    expect(channels).toEqual([
      { prop: 'pv', name: 'SIM:SP', write: 'setpoint', bit: 3 },
      { prop: 'readback_pv', name: 'SIM:RB', write: null },
    ]);
  });

  it('adds the channels of write_pv actions as commands', () => {
    const channels = L.liveChannels(
      [{ prop: 'pv', name: 'SIM:RB' }],
      { type: 'PVTextDisplay', props: { pvName: 'SIM:RB' } },
      {
        actions: [
          { type: 'write_pv', pvName: 'SIM:CMD', value: '1' },
          { type: 'write_pv', pvName: 'SIM:RB', value: '0' },
        ],
      }
    );
    expect(channels).toEqual([
      { prop: 'pv', name: 'SIM:RB', write: 'command' },
      { prop: 'actions', name: 'SIM:CMD', write: 'command' },
    ]);
  });

  it('writes nothing for a node with no widget', () => {
    expect(L.liveChannels([{ prop: 'file', name: 'X' }], undefined, {})).toEqual([
      { prop: 'file', name: 'X', write: null },
    ]);
  });
});
