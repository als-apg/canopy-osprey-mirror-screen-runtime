// A lost control that also writes nothing carries the lost cue alone (ND-105,
// ND-115): the read-only frame beside the cue would fuse with its
// dashes into one ragged band, and the control would read as read-only, not
// lost. One rule for every writer type. When the channel comes back while
// the control still writes nothing, the frame returns and the cue goes.

import { act } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { FormulaError, FormulaSubscriberContext } from '../formula.js';
import type { FormulaSubscriber } from '../formula.js';
import { ScreenRenderer } from './ScreenRenderer.js';
import { cueOutline } from '../../test/cue.js';

beforeAll(() => registerBuiltinWidgets());
afterEach(() => cleanup());

/** One channel, lost until `connect()`. */
class OneChannel implements PVService {
  readonly isConnected = true;
  private up = false;
  private readonly listeners = new Set<PVListener>();
  private data(): PVData {
    return this.up ? { ...DISCONNECTED_PV, connected: true, value: 1 } : { ...DISCONNECTED_PV };
  }
  subscribe(_name: string, listener: PVListener): () => void {
    this.listeners.add(listener);
    listener(this.data());
    return () => this.listeners.delete(listener);
  }
  put(): void {}
  getSnapshot(): PVData | undefined {
    return this.data();
  }
  connect(): void {}
  disconnect(): void {}
  bringUp(): void {
    this.up = true;
    for (const l of this.listeners) l(this.data());
  }
}

/** Every writer type, each with the props that make it write nothing. */
const WRITERS: [type: string, props: Record<string, PropertyValue>][] = [
  ['pv-text-input', { pv: 'M:A', enabled: false }],
  ['pv-spinbox', { pv: 'M:A', enabled: false }],
  ['pv-slider', { pv: 'M:A', enabled: false }],
  ['pv-scrollbar', { pv: 'M:A', enabled: false }],
  ['pv-enum-combobox', { pv: 'M:A', enabled: false }],
  ['pv-radio-group', { pv: 'M:A', enabled: false }],
  ['pv-checkbox', { pv: 'M:A', enabled: false }],
  ['pv-toggle', { pv: 'M:A', enabled: false }],
  // A caQtDM button drawn read-only, not faded (ND-105).
  ['pv-button', { pv: 'M:A', pressValue: 1, label: 'Go', enabled: false }],
  // A table whose writes are blocked (ND-11).
  ['waveform-table', { pv: 'M:A', writesBlockedReason: 'Writes blocked here' }],
];

function draw(type: string, props: Record<string, PropertyValue>, service: OneChannel) {
  const screen: ScreenJSON = {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 's',
    metadata: {
      title: 't',
      source: { type: 'caqtdm-converter' },
      size: { width: 300, height: 200 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 300, height: 200 },
      children: [
        { id: 'w', type, props, geometry: { x: 10, y: 10, width: 120, height: 60 } } as WidgetNode,
      ],
    },
  };
  const { container } = render(
    <PVServiceProvider service={service}>
      <ScreenRenderer screen={screen} />
    </PVServiceProvider>
  );
  return container.querySelector<HTMLElement>('[data-node-id="w"]')!;
}

const frameOf = (node: HTMLElement) => node.querySelector(':scope > [data-canopy-read-only]');

describe('a lost control that writes nothing: the lost cue alone, for every writer type', () => {
  for (const [type, props] of WRITERS) {
    it(`${type}: lost, the cue and no frame; back while it writes nothing, the frame and no cue`, () => {
      const service = new OneChannel();
      const node = draw(type, props, service);
      expect(node.getAttribute('data-pv-state')).toBe('disconnected');
      expect(cueOutline(node), 'lost: the cue').toContain('dashed');
      expect(frameOf(node), 'lost: no read-only frame').toBeNull();
      act(() => service.bringUp());
      expect(node.getAttribute('data-pv-state')).toBe('connected');
      expect(cueOutline(node), 'back: no cue').toBe('');
      expect(frameOf(node), 'back, still writing nothing: the frame').not.toBeNull();
    });
  }
});

/** A Formula Engine whose every formula fails: its inputs are lost. */
const FAILING: FormulaSubscriber = {
  subscribe: (_spec, options) => {
    options.onError?.(new FormulaError('input_disconnected', 'input M:IN disconnected', true));
    return () => {};
  },
};

/** The entries as a caQtDM screen has them, all lost: a writer, then ones that write nothing. */
const ENTRIES: Record<string, Record<string, PropertyValue>> = {
  writer: { pv: 'M:A' },
  denied: { pv: 'M:A', enabled: false },
  'denied-formula': { pv: 'formula://sum', enabled: false },
  'writer-formula': { pv: 'formula://sum' },
};

function drawEntries(): (id: string) => HTMLElement {
  const screen: ScreenJSON = {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 's',
    metadata: {
      title: 't',
      source: { type: 'caqtdm-converter' },
      size: { width: 300, height: 200 },
    },
    macros: [],
    formulas: [{ name: 'sum', kind: 'scalar', expression: '{0} + 1', bindings: { '0': 'M:IN' } }],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 300, height: 200 },
      children: Object.entries(ENTRIES).map(([id, props], i) => ({
        id,
        type: 'pv-text-input',
        props: { ...props, foregroundColor: '#000000', backgroundColor: '#ffffff', fontSize: 16 },
        geometry: { x: 10, y: 10 + i * 30, width: 86, height: 22 },
      })) as WidgetNode[],
    },
  };
  const { container } = render(
    <PVServiceProvider service={new OneChannel()}>
      <FormulaSubscriberContext.Provider value={FAILING}>
        <ScreenRenderer screen={screen} />
      </FormulaSubscriberContext.Provider>
    </PVServiceProvider>
  );
  return (id) => container.querySelector<HTMLElement>(`[data-node-id="${id}"]`)!;
}

/**
 * What paints a node's widget and cue: every drawn element's tag, own classes
 * and styles, and its text. Carbon's classes are left out: they also say
 * whether a field is disabled or read-only.
 */
function paint(node: HTMLElement): string[] {
  return [...node.querySelectorAll<HTMLElement>('*')]
    .filter((e) => e.closest('[hidden]') === null)
    .map((e) => {
      const classes = [...e.classList].filter((c) => !c.startsWith('cds--')).join(' ');
      const value = e instanceof HTMLInputElement ? `"${e.value}"` : '';
      return `${e.tagName} .${classes} {${e.style.cssText}} ${value}`;
    });
}

describe('a lost entry looks the same whether or not it writes, on a channel or a formula', () => {
  const lostWriter = (nodeOf: (id: string) => HTMLElement) => {
    const writer = nodeOf('writer');
    // The lost look: the entry's own white outline inside the dashed cue.
    expect(writer.querySelector<HTMLElement>('.carbon-pv-input')!.style.borderWidth).toBe('2px');
    expect(cueOutline(writer)).toContain('dashed');
    return paint(writer);
  };
  for (const id of ['denied', 'denied-formula', 'writer-formula']) {
    it(`${id}: painted as the lost writable entry`, () => {
      const nodeOf = drawEntries();
      const lost = lostWriter(nodeOf);
      expect(nodeOf(id).getAttribute('data-pv-state')).toBe('disconnected');
      expect(frameOf(nodeOf(id))).toBeNull();
      expect(paint(nodeOf(id))).toEqual(lost);
    });
  }
});
