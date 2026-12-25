// The record's `display` of a channel is the text its widget draws for it.
// Every Screen IR type the viewer maps is drawn on two values of one channel.
// The text that differs between the two drawings is what the widget draws of
// the value, and the record built from each drawing must hold that text. Each
// type is listed below with the settings in which it draws text of its value,
// or with none; a type that is not listed fails, and so does one listed with
// none that draws some.

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { LiveRegistry, registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { irMapManifest } from '../render/irMap.js';
import { ScreenRenderer } from '../render/ScreenRenderer.js';
import { buildRecord } from './buildRecord.js';

const CHANNEL = 'SIM:VALUE';

/** Two samples of one channel; its own text differs from any widget's formatting. */
interface Samples {
  readonly what: string;
  readonly values: readonly [number | string, number | string];
  readonly extra?: Partial<PVData>;
}

const NUMBERS: Samples = { what: 'a number', values: [1.26, 2.38] };
const ON_OFF: Samples = { what: 'a number, zero or not', values: [0, 1] };
const STATES: Samples = {
  what: 'an enum',
  values: [1, 2],
  extra: { valueKind: 'enum', enumChoices: ['Zero', 'One', 'Two'] },
};
const TEXTS: Samples = {
  what: 'a string',
  values: ['one', 'two'],
  extra: { valueKind: 'string' },
};
const ALL_SAMPLES = [NUMBERS, ON_OFF, STATES, TEXTS];

function sample(samples: Samples, at: 0 | 1): PVData {
  const value = samples.values[at];
  return {
    value,
    displayValue: `channel text ${value}`,
    severity: 0,
    connected: true,
    timestamp: 1,
    units: 'mm',
    precision: 3,
    lowerLimit: 0,
    upperLimit: 0,
    valueKind: 'scalar',
    ...samples.extra,
  } as PVData;
}

/** Serves `data` on the channel, and nothing on any other; `deliver` changes the data. */
function serving(data: PVData): PVService & { deliver: (next: PVData) => void } {
  let now = data;
  const listeners = new Set<PVListener>();
  const of = (name: string) => (name === CHANNEL ? now : DISCONNECTED_PV);
  return {
    deliver: (next) => {
      now = next;
      for (const listener of listeners) listener(next);
    },
    subscribe: (name: string, listener: PVListener) => {
      if (name === CHANNEL) listeners.add(listener);
      listener(of(name));
      return () => listeners.delete(listener);
    },
    getSnapshot: of,
    put: () => {},
    connect: () => {},
    disconnect: () => {},
    isConnected: true,
  };
}

/** The channel in every prop that names one, and every setting that asks for text. */
const EVERY: Readonly<Record<string, unknown>> = {
  pv: CHANNEL,
  readbackPV: CHANNEL,
  channels: [CHANNEL],
  curves: [{ pv: CHANNEL, channels: [CHANNEL], y_channel: CHANNEL, x_channel: CHANNEL }],
  format: 'decimal',
  precision: 1,
  precisionFromPV: false,
  showUnits: true,
  showValue: true,
  showScale: true,
  limitsFromPV: false,
  min: 0,
  max: 5,
  minValue: 0,
  maxValue: 5,
  items: ['zero', 'one', 'two'],
  itemsFromPV: false,
  labels: ['b0', 'b1'],
  label: 'Label',
  text: 'Text',
  title: 'Title',
};

interface Setting {
  readonly what: string;
  readonly props?: Readonly<Record<string, unknown>>;
  readonly samples?: Samples;
  /** The value the channel holds first, for a widget that acts on a change. */
  readonly first?: number | string;
  /** It draws nothing of the value, and its record says so. */
  readonly drawsNothing?: true;
}

const LED_STATES = [
  { value: 1, label: 'Ready', color: '#00ff00' },
  { value: 2, label: '', color: '#ffff00' },
];

const CHOICES = { macroName: 'NAME', choices: ['zero', 'one', 'two'] };
const INDEXES: Samples = { what: 'an index', values: [1, 2] };

const BUTTON: readonly Setting[] = [{ what: 'a state label', props: { labelType: 'pvState' } }];

/** The settings in which each type draws text of its channel's value. */
const DRAWS: Readonly<Record<string, readonly Setting[]>> = {
  'absolute-canvas': [],
  'analog-clock': [],
  arc: [],
  ellipse: [],
  'embedded-display': [],
  frame: [],
  group: [],
  'group-box': [],
  'image-view': [],
  line: [],
  'live-image': [],
  'macro-chooser': [
    {
      what: 'a value that changed',
      props: { ...CHOICES, valueChannel: CHANNEL },
      samples: TEXTS,
      first: 'zero',
    },
    {
      what: 'a changed value it does not offer',
      props: { ...CHOICES, choices: ['zero'], valueChannel: CHANNEL },
      samples: TEXTS,
      first: 'zero',
    },
    {
      what: 'an index that changed',
      props: { ...CHOICES, indexChannel: CHANNEL },
      samples: INDEXES,
      first: 0,
    },
    {
      what: 'the value it started with',
      props: { ...CHOICES, valueChannel: CHANNEL },
      samples: TEXTS,
      drawsNothing: true,
    },
    {
      what: 'the index it started with',
      props: { ...CHOICES, indexChannel: CHANNEL },
      samples: INDEXES,
      drawsNothing: true,
    },
    {
      what: 'the name of its macro',
      props: { ...CHOICES, nameChannel: CHANNEL },
      samples: TEXTS,
      first: 'zero',
      drawsNothing: true,
    },
    {
      what: 'the channel whose states it offers',
      props: { ...CHOICES, entry: 'channel', pv: CHANNEL },
      samples: STATES,
      first: 0,
      drawsNothing: true,
    },
    {
      what: 'typed text beside a value',
      props: { ...CHOICES, entry: 'typed', valueChannel: CHANNEL },
      samples: TEXTS,
      first: 'zero',
      drawsNothing: true,
    },
    {
      what: 'typed text beside an index',
      props: { ...CHOICES, entry: 'typed', indexChannel: CHANNEL },
      samples: INDEXES,
      first: 0,
      drawsNothing: true,
    },
  ],
  polygon: [],
  'pv-array-plot': [],
  'pv-button': [
    ...BUTTON,
    {
      what: 'a caption per state',
      props: { buttonType: 'toggle', onLabel: 'Open', offLabel: 'Closed' },
      samples: ON_OFF,
    },
    { what: 'a caption for one state', props: { onLabel: 'Open', offLabel: '' }, samples: ON_OFF },
  ],
  'pv-byte-led': [],
  'pv-checkbox': [],
  'pv-enum-combobox': [
    { what: 'a number' },
    { what: 'an enum', samples: STATES },
    { what: 'stated items', props: { customItems: ['1.26', '2.38'] } },
  ],
  'pv-gauge': [],
  'pv-label': [
    { what: 'a number' },
    { what: 'an enum', samples: STATES },
    { what: 'a string', samples: TEXTS },
    { what: 'exponential form', props: { format: 'exponential' } },
  ],
  'pv-led': [],
  'pv-meter': [{ what: 'its value' }],
  'pv-multi-state-led': [
    { what: 'a label per state', props: { states: LED_STATES }, samples: STATES },
    { what: 'a fallback label', props: { states: LED_STATES }, samples: ON_OFF },
  ],
  'pv-progress-bar': [],
  'pv-radio-group': [
    { what: 'radio buttons', samples: STATES },
    { what: 'buttons', props: { variant: 'buttons' }, samples: STATES },
    { what: 'Phoebus radio buttons', props: { variant: 'radio' }, samples: STATES },
    { what: 'a state not offered', props: { firstState: 0, lastState: 1 }, samples: STATES },
  ],
  'pv-scrollbar': [],
  'pv-slider': [
    { what: 'its value' },
    { what: 'upright', props: { orientation: 'vertical' } },
    { what: 'beside a scale', props: { scalePosition: 'leading' } },
  ],
  'pv-spinbox': [
    { what: 'its value' },
    { what: 'a digit wheel', props: { digitStepping: 'per-digit', decimalDigits: 1 } },
  ],
  'pv-table': [{ what: 'a number' }, { what: 'an enum', samples: STATES }],
  'pv-tabs': [],
  'pv-tank': [{ what: 'its value' }],
  'pv-text-input': [
    { what: 'a number' },
    { what: 'an enum', samples: STATES },
    { what: 'a string', samples: TEXTS },
  ],
  'pv-thermometer': [],
  'pv-toggle': [],
  'qwidget-container': [],
  rectangle: [],
  'regular-button': BUTTON,
  'related-display-button': BUTTON,
  'scroll-area': [],
  'shell-command-button': BUTTON,
  'strip-chart': [],
  tabs: [],
  'text-label': [],
  'waterfall-plot': [],
  'waveform-plot': [],
  'waveform-table': [
    { what: 'one number' },
    { what: 'a member channel', props: { pv: 'loc://composed', elementChannels: [CHANNEL] } },
  ],
  'xy-plot': [],
};

const NOT_VALUE_TEXT =
  'style, option, .cds--popover-content, .echarts-for-react, [data-digit-grid]';

/**
 * The texts on the screen: each text node, each entry's text, the option a
 * list shows, and each marked choice's label. The digits of a wheel, one text node each, are one text,
 * without its arrows and plus sign.
 */
function textsOf(root: HTMLElement): string[] {
  const texts = [...root.querySelectorAll('[data-digit-grid]')].map((wheel) =>
    (wheel.textContent ?? '').replace(/[▲▼+]/g, '')
  );
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode;
    // Carbon's slider tooltip shows only under the pointer; the text a plot
    // draws is its axis labels, which follow the range of its data.
    if (text.parentElement?.closest(NOT_VALUE_TEXT)) continue;
    if (text.textContent !== null && text.textContent !== '') texts.push(text.textContent);
  }
  for (const input of root.querySelectorAll('input')) {
    if (input.type === 'text' || input.type === 'number') texts.push(input.value);
    if (input.type === 'radio' && input.checked) texts.push(input.labels?.[0]?.textContent ?? '');
  }
  for (const list of root.querySelectorAll('select')) {
    texts.push(list.selectedOptions[0]?.textContent ?? '');
  }
  for (const marked of root.querySelectorAll(
    'button[aria-checked="true"], button[aria-pressed="true"], div[role="radio"][aria-checked="true"]'
  )) {
    texts.push(marked.textContent ?? '');
  }
  return texts;
}

/** `texts` without the ones of `others`, each taken once. */
function without(texts: readonly string[], others: readonly string[]): string[] {
  const rest = [...others];
  return texts.filter((text) => {
    const at = rest.indexOf(text);
    if (at < 0) return true;
    rest.splice(at, 1);
    return false;
  });
}

interface Drawing {
  readonly texts: readonly string[];
  /** The record's `display` of the channel, or undefined when it lists none. */
  readonly display: string | undefined;
}

async function draw(
  type: string,
  props: Readonly<Record<string, unknown>>,
  data: PVData,
  first: PVData = data
): Promise<Drawing> {
  const service = serving(first);
  const registry = new LiveRegistry();
  const node = (id: string, nodeType: string, more: object): WidgetNode =>
    ({
      id,
      type: nodeType,
      props: {},
      geometry: { x: 0, y: 0, width: 200, height: 100 },
      ...more,
    }) as unknown as WidgetNode;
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
    root: node('root', 'absolute-canvas', { children: [node('n', type, { props })] }),
  };
  const view = render(
    <PVServiceProvider service={service}>
      <ScreenRenderer screen={screen} liveRegistry={registry} />
    </PVServiceProvider>
  );
  // A plot sets itself up after its first render: unmounted before, it throws.
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  if (first !== data) {
    await act(async () => service.deliver(data));
  }
  const texts = textsOf(view.container);
  const record = buildRecord({
    origin: 'headless',
    screenStatus: 'drawn',
    valueSource: 'live',
    badge: null,
    screen: { category: 'library', id: 's', rev: null, macros: {}, document: screen },
    nodes: registry.entries(),
    channel: (name) => (name === CHANNEL ? data : undefined),
    baseline: () => undefined,
    openedAt: '2026-01-01T00:00:00.000Z',
    writes: [],
    now: new Date('2026-01-01T00:00:00.000Z'),
  });
  const display = record.widgets
    .find((widget) => widget.key === '#n')
    ?.channels.find((channel) => channel.name === CHANNEL)?.display;
  cleanup();
  return { texts, display };
}

/** What two drawings show of the value, and what their records say it shows. */
async function compare(
  type: string,
  props: Readonly<Record<string, unknown>>,
  samples: Samples,
  first?: number | string
) {
  const before =
    first === undefined ? undefined : sample({ ...samples, values: [first, first] }, 0);
  const a = await draw(type, props, sample(samples, 0), before);
  const b = await draw(type, props, sample(samples, 1), before);
  return {
    drawn: [without(a.texts, b.texts).join(' '), without(b.texts, a.texts).join(' ')],
    recorded: [a.display, b.display],
  };
}

beforeAll(() => registerBuiltinWidgets());
afterEach(cleanup);

const TYPES = Object.keys(irMapManifest());

describe('the text a widget draws for its value', () => {
  it('is stated here for every type', () => {
    expect(Object.keys(DRAWS).sort()).toEqual([...TYPES].sort());
  });

  it.each(
    Object.entries(DRAWS).flatMap(([type, settings]) =>
      settings.map((setting) => [type, setting.what, setting] as const)
    )
  )('of %s with %s is the one its record holds', async (type, _what, setting) => {
    const { drawn, recorded } = await compare(
      type,
      { ...EVERY, ...setting.props },
      setting.samples ?? NUMBERS,
      setting.first
    );
    if (setting.drawsNothing) expect(drawn).toEqual(['', '']);
    else expect(drawn).not.toEqual(['', '']);
    expect(recorded).toEqual(drawn);
  });

  it.each(TYPES.flatMap((type) => ALL_SAMPLES.map((s) => [type, s.what, s] as const)))(
    'of %s on %s is the one its record holds, or none',
    async (type, _what, samples) => {
      const { drawn, recorded } = await compare(type, EVERY, samples);
      if (drawn.every((text) => text === '')) return;
      expect(DRAWS[type]).not.toEqual([]);
      expect(recorded).toEqual(drawn);
    }
  );
});
