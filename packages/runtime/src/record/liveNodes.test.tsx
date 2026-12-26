// What the renderer reports to the live registry for the screen record: the
// channels each node writes, a node that waits for its `visible` rule, a
// table composed of other channels, and the channels of a node's actions.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import {
  LiveRegistry,
  actionWriteTargets,
  registerBuiltinWidgets,
} from '@slaclab/canopy-screen-widgets';
import type { ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import type { RuntimeAction } from '../actions/staged.js';
import { readNodeActions } from '../actions/staged.js';
import {
  FormulaSubscriberContext,
  setFormulaStartTimeoutMs,
  formulaStartTimeoutMs,
} from '../formula.js';
import type { FormulaSubscribeOptions, FormulaSubscriber } from '../formula.js';
import { hasWrite } from '../render/nodeWrites.js';
import { ScreenRenderer } from '../render/ScreenRenderer.js';

const START = formulaStartTimeoutMs();
let service: MockPVService;
let registry: LiveRegistry;

beforeAll(() => registerBuiltinWidgets());
beforeEach(() => {
  service = new MockPVService();
  service.connect();
  registry = new LiveRegistry();
});
afterEach(() => {
  cleanup();
  service.disconnect();
  setFormulaStartTimeoutMs(START);
});

function node(id: string, type: string, props: object, more: Partial<WidgetNode> = {}): WidgetNode {
  return {
    id,
    type,
    props,
    geometry: { x: 0, y: 0, width: 200, height: 100 },
    ...more,
  } as WidgetNode;
}

function show(nodes: WidgetNode[], formulas: FormulaSubscriber | null = null) {
  const screen: ScreenJSON = {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 's',
    metadata: {
      title: 's',
      source: { type: 'hand-authored' },
      size: { width: 400, height: 300 },
    },
    macros: [],
    root: node('root', 'absolute-canvas', {}, { children: nodes }),
  };
  render(
    <PVServiceProvider service={service}>
      <FormulaSubscriberContext.Provider value={formulas}>
        <ScreenRenderer screen={screen} liveRegistry={registry} />
      </FormulaSubscriberContext.Provider>
    </PVServiceProvider>
  );
}

const written = (id: string) =>
  registry
    .get(`#${id}`)!
    .channels.filter((channel) => channel.write !== null)
    .map(({ prop, name, write }) => [prop, name, write]);

describe('the channels a node writes', () => {
  it('an editable table sets its array channel, another table none', () => {
    show([
      node('edit', 'waveform-table', { pv: 'SIM:WAVE', editable: true }),
      node('read', 'waveform-table', { pv: 'SIM:WAVE' }),
    ]);
    expect(written('edit')).toEqual([['pv', 'SIM:WAVE', 'setpoint']]);
    expect(written('read')).toEqual([]);
  });

  it('a camera whose drag writes a region sets its four channels, not its image', () => {
    const region = ['SIM:X1', 'SIM:Y1', 'SIM:X2', 'SIM:Y2'];
    show([
      node('cam', 'live-image', {
        pv: 'SIM:IMG',
        roiWriteType: 'corners',
        roiWriteChannels: region,
      }),
    ]);
    expect(written('cam').map(([, name, write]) => [name, write])).toEqual(
      region.map((name) => [name, 'setpoint'])
    );
  });

  it('a page switch with a channel sets that channel; a digit wheel sets its own', () => {
    show([
      node('switch', 'pv-enum-combobox', {
        pv: 'SIM:PAGE',
        selectsPage: { target: 'tabs' },
      }),
      node('wheel', 'pv-spinbox', { pv: 'SIM:SP', digitStepping: 'per-digit' }),
    ]);
    expect(written('switch')).toEqual([['pv', 'SIM:PAGE', 'setpoint']]);
    expect(written('wheel')).toEqual([['pv', 'SIM:SP', 'setpoint']]);
  });

  it('a table composed of other channels lists those, not the name it composes', () => {
    show([
      node('t', 'waveform-table', {
        pv: 'loc://composed',
        elementChannels: ['SIM:A', 'SIM:B'],
      }),
    ]);
    const names = registry.get('#t')!.channels.map((channel) => channel.name);
    expect(names).not.toContain('loc://composed');
    expect(names).toEqual(expect.arrayContaining(['SIM:A', 'SIM:B']));
  });
});

describe('a node that waits for its visible rule', () => {
  it('is not recorded as drawn while it is an outline, and is once the rule answers', async () => {
    setFormulaStartTimeoutMs(5);
    const asked: FormulaSubscribeOptions[] = [];
    const formulas: FormulaSubscriber = {
      subscribe: (_spec, options) => {
        asked.push(options);
        return () => {};
      },
    };
    const rule = {
      id: 'r',
      name: 'visibility',
      targetProperty: 'visible',
      pvs: [{ name: 'SIM:VIS', trigger: true }],
      conditions: [{ expression: '{0} == 0', value: false }],
      default: true,
    };
    show([node('t', 'text-update', { pv: 'SIM:RB' }, { rules: [rule] })], formulas);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(registry.get('#t')!.draws).toBe(false);
    act(() => asked.forEach((options) => options.onResult(-1)));
    expect(registry.get('#t')!.draws).toBe(true);
  });
});

describe('the channels of actions', () => {
  // Every action type the runtime runs, with the channels it names and writes.
  // The compiler asks for a line here for a new type.
  const EVERY: { [T in RuntimeAction['type']]: { action: object; writes: string[] } } = {
    write_pv: { action: { pvName: 'A', value: 1 }, writes: ['A'] },
    restore_values: { action: { set: 's', pvs: ['A', 'B'] }, writes: ['A', 'B'] },
    save_values: { action: { set: 's', pvs: ['A'] }, writes: [] },
    // Writes what the entries of its scope staged; each entry is a writer itself.
    apply_staged: { action: { scope: 's' }, writes: [] },
    clear_staged: { action: { scope: 's' }, writes: [] },
    // Asks the plan queue to take a plan; the screen writes no channel.
    queue_plan: { action: { plan: 'p' }, writes: [] },
    wait: { action: { seconds: 1 }, writes: [] },
    // A program or a display: what it writes is not the screen's.
    open_display: { action: { file: 'x' }, writes: [] },
    close_display: { action: {}, writes: [] },
    reload_display: { action: {}, writes: [] },
    print_display: { action: {}, writes: [] },
    maximize_display: { action: {}, writes: [] },
    open_file: { action: { file: 'x' }, writes: [] },
    open_webpage: { action: { url: 'x' }, writes: [] },
    execute: { action: { command: 'x' }, writes: [] },
    run_script: { action: { file: 'x' }, writes: [] },
  };

  it.each(Object.entries(EVERY))('%s', (type, { action, writes }) => {
    const props = { actions: [{ type, ...action }] };
    expect(actionWriteTargets(props).map((target) => target.channel)).toEqual(writes);
    if (writes.length > 0) expect(hasWrite(readNodeActions(props))).toBe(true);
  });
});
