// The screen record's list of writers holds every widget that writes, and
// each names the channels it writes. Every registered widget type is mounted
// with a channel in each prop that can name one; the channels it hands to the
// write hooks must be the ones the record lists as written, and no others.
// The sources are read too: every use of a write hook takes its options from
// `writerOptions`, whose types are the record's list. A new writer that is
// not on the list fails here.
import { createElement } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type * as One from '../writeGate/useGatedWrite.js';
import type * as Many from '../writeGate/useGatedWrites.js';
import { widgetRegistry } from '../registry/WidgetRegistry.js';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { registerBuiltinWidgets } from '../registry/registerBuiltins.js';
import { ALL_WIDGET_TYPES } from '../types.js';
import type { WidgetType } from '../types.js';
import { WRITER_TYPES } from './writeKind.js';
import { liveChannels } from './liveRegistry.js';

/** The channels handed to a write hook since the last mount. */
const handed = new Set<string>();

vi.mock('@slaclab/canopy-react', async (original) => ({
  ...(await original<object>()),
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: address !== undefined,
    value: 1,
    displayValue: '1',
    units: '',
    severity: 0,
    precision: 0,
    enumChoices: ['Off', 'On'],
    put: vi.fn(),
  }),
}));
vi.mock('../writeGate/useGatedWrite.js', async (original) => {
  const real = await original<typeof One>();
  const useGatedWrite: typeof real.useGatedWrite = (pv, options) => {
    if (pv.address !== '') handed.add(pv.address);
    return real.useGatedWrite(pv, options);
  };
  return { ...real, useGatedWrite };
});
vi.mock('../writeGate/useGatedWrites.js', async (original) => {
  const real = await original<typeof Many>();
  const useGatedWrites: typeof real.useGatedWrites = (pvs, options) => {
    for (const pv of pvs) if (pv.address !== '') handed.add(pv.address);
    return real.useGatedWrites(pvs, options);
  };
  return { ...real, useGatedWrites };
});

/** One channel in every prop that names one, and what makes the conditional writers write. */
const EVERY_CHANNEL: Readonly<Record<string, unknown>> = {
  pvName: 'SIM:pvName',
  controlPV: 'SIM:controlPV',
  readbackPV: 'SIM:readbackPV',
  colorPV: 'SIM:colorPV',
  visibilityPV: 'SIM:visibilityPV',
  pv: 'SIM:pv',
  widthChannel: 'SIM:width',
  heightChannel: 'SIM:height',
  roiReadChannels: ['SIM:r0', 'SIM:r1', 'SIM:r2', 'SIM:r3'],
  roiWriteChannels: ['SIM:w0', 'SIM:w1', 'SIM:w2', 'SIM:w3'],
  roiWriteType: 'corners',
  channels: ['SIM:t0', 'SIM:t1'],
  editable: true,
};

/** The channels the screen record lists as written by a widget. */
function recorded(type: WidgetType, props: Readonly<Record<string, unknown>>): string[] {
  const sources = Object.entries(props).flatMap(([prop, value]) =>
    (Array.isArray(value) ? (value as unknown[]) : [value])
      .filter((name): name is string => typeof name === 'string' && name.startsWith('SIM:'))
      .map((name) => ({ prop, name }))
  );
  return liveChannels(sources, { type, props }, {})
    .filter((channel) => channel.write !== null)
    .map((channel) => channel.name)
    .sort();
}

function mount(type: WidgetType, props: Readonly<Record<string, unknown>>): string[] {
  const definition = widgetRegistry.get(type);
  if (!definition) throw new Error(`${type} is not registered`);
  const rendered = {
    id: 'w',
    layout: { x: 0, y: 0, width: 200, height: 100 },
    props,
    isSelected: false,
    isEditing: false,
  } as unknown as WidgetRendererProps;
  render(createElement(definition.component, rendered));
  return [...handed].sort();
}

beforeAll(() => registerBuiltinWidgets());
beforeEach(() => handed.clear());
afterEach(cleanup);

describe('the writers the record knows', () => {
  it.each(ALL_WIDGET_TYPES.filter((type) => widgetRegistryHas(type)))(
    '%s hands the write hooks the channels the record lists as written',
    (type) => {
      expect(mount(type, EVERY_CHANNEL)).toEqual(recorded(type, EVERY_CHANNEL));
      expect(handed.size > 0).toBe((WRITER_TYPES as readonly string[]).includes(type));
    }
  );

  it('every writer is among the mounted types', () => {
    expect(WRITER_TYPES.filter((type) => !widgetRegistryHas(type))).toEqual([]);
  });

  it.each([
    ['PVSpinbox', 'a per-digit wheel', { digitStepping: 'per-digit' }, ['SIM:pvName']],
    [
      'PVSpinbox',
      'a wheel with Apply',
      { digitStepping: 'per-digit', writeOn: 'apply' },
      ['SIM:pvName'],
    ],
    ['PVDropdown', 'stated items', { customItems: ['a', 'b'] }, ['SIM:pvName']],
    ['PVDropdown', 'a page switch', { selectsPage: { target: 'tabs' } }, ['SIM:pvName']],
    ['PVRadioGroup', 'a page switch', { selectsPage: { target: 'tabs' } }, ['SIM:pvName']],
    ['PVRadioGroup', 'buttons', { variant: 'buttons' }, ['SIM:pvName']],
    ['PVButton', 'a page switch', { selectsPage: { target: 'tabs', page: 1 } }, ['SIM:controlPV']],
    ['LiveImage', 'a region', {}, ['SIM:w0', 'SIM:w1', 'SIM:w2', 'SIM:w3']],
  ] as const)('%s with %s writes its channel', (type, _what, extra, expected) => {
    const props = { ...EVERY_CHANNEL, ...extra };
    expect(mount(type, props)).toEqual(expected);
    expect(recorded(type, props)).toEqual(expected);
  });

  it.each([
    ['WaveformTable', 'not editable', { editable: false }],
    ['LiveImage', 'no region type', { roiWriteType: 'none' }],
    ['LiveImage', 'a region with too few channels', { roiWriteChannels: ['SIM:w0'] }],
    ['LiveImage', 'scan mode', { rowChannel: 'SIM:row' }],
  ] as const)('%s with %s is not recorded as a writer', (type, _what, extra) => {
    expect(recorded(type, { ...EVERY_CHANNEL, ...extra })).toEqual([]);
  });
});

function widgetRegistryHas(type: WidgetType): boolean {
  registerBuiltinWidgets();
  return widgetRegistry.get(type) !== undefined;
}

describe('the sources', () => {
  const sources = Object.entries(
    import.meta.glob(['../**/*.ts', '../**/*.tsx', '!../**/*.test.*', '!../writeGate/**'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as unknown as Record<string, string>
  );
  const uses = (text: string, call: RegExp) => [...text.matchAll(call)];

  it('take the options of every write hook from writerOptions', () => {
    const hooks = sources.filter(([, text]) => uses(text, /\buseGatedWrites?\(/g).length > 0);
    expect(hooks.length).toBeGreaterThan(0);
    for (const [file, text] of hooks) {
      expect([file, uses(text, /\bwriterOptions\(/g).length]).toEqual([
        file,
        uses(text, /\buseGatedWrites?\(/g).length,
      ]);
    }
    const direct = sources.filter(([, text]) => /\bgatedWriteOptions\(/.test(text));
    expect(direct.map(([file]) => file)).toEqual(['../pv-wrappers/widgetCommon.ts']);
  });

  it('name every writer of the list, and only those', () => {
    const named = new Set(
      sources.flatMap(([, text]) => uses(text, /\bwriterOptions\(\s*'(\w+)'/g).map((m) => m[1]))
    );
    expect([...named].sort()).toEqual([...WRITER_TYPES].sort());
  });
});
