// Per-widget-type render coverage: every IR type in the runtime map renders
// against MockPVService without crashing; unregistered/unknown types become
// labeled placeholders; a crashing component is contained to its own box.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { DISCONNECTED_PV, MockPVService } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets, widgetRegistry } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';

let service: MockPVService;

beforeAll(() => {
  registerBuiltinWidgets();
});

beforeEach(() => {
  service = new MockPVService();
  service.connect();
});

afterEach(() => {
  cleanup();
  service.disconnect();
});

function wrap(children: ReactNode) {
  return <PVServiceProvider service={service}>{children}</PVServiceProvider>;
}

function screenWith(node: Omit<WidgetNode, 'id' | 'geometry'>): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'one-widget',
    metadata: { title: 't', source: { type: 'hand-authored' }, size: { width: 300, height: 100 } },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 300, height: 100 },
      children: [
        { id: 'w-x', geometry: { x: 10, y: 10, width: 120, height: 30 }, ...node } as WidgetNode,
      ],
    },
  };
}

// [IR type, props] — one per mapped-and-registered runtime widget type.
const RENDERABLE: [string, Record<string, PropertyValue>][] = [
  ['text-label', { text: 'hello' }],
  ['pv-label', { pv: 'DEV:RB', precision: 2 }],
  ['pv-text-input', { pv: 'DEV:SP' }],
  ['pv-spinbox', { pv: 'DEV:SP', increment: 0.5 }],
  ['pv-scrollbar', { pv: 'DEV:SP', orientation: 'vertical' }],
  ['pv-tank', { pv: 'DEV:LVL', minValue: 0, maxValue: 10 }],
  ['pv-thermometer', { pv: 'DEV:T', minValue: 0, maxValue: 10 }],
  ['strip-chart', { traces: [{ pv: 'DEV:RB', name: 'rb' }], timeRange: 60 }],
  ['pv-button', { pv: 'DEV:CMD', label: 'Fire', pressValue: 1 }],
  ['regular-button', { label: 'Plain' }],
  ['related-display-button', { file: 'other.screen.json', label: 'Open it' }],
  ['shell-command-button', { command: 'ls', label: 'Run it' }],
  ['qwidget-container', {}],
  ['pv-radio-group', { pv: 'DEV:MODE' }],
  ['waveform-plot', { title: 'Trace', curves: [{ y_channel: 'DEV:WF', color: '#f00' }] }],
  ['xy-plot', { curves: [{ x_channel: 'DEV:X', y_channel: 'DEV:Y' }] }],
  ['pv-array-plot', { mode: 'bar', curves: [{ name: 'X', y_channels: ['DEV:A', 'DEV:B'] }] }],
  ['pv-checkbox', { pv: 'DEV:ENABLE', label: 'Enable' }],
  ['pv-enum-combobox', { pv: 'DEV:MODE' }],
  ['pv-slider', { pv: 'DEV:SP', min: 0, max: 10 }],
  ['pv-progress-bar', { pv: 'DEV:PROG', min: 0, max: 100 }],
  ['pv-byte-led', { pv: 'DEV:BITS', numBits: 8 }],
  ['pv-led', { pv: 'DEV:STATE' }],
  ['pv-multi-state-led', { pv: 'DEV:STATE', states: [{ value: 0, label: 'Off', color: '#000' }] }],
  ['pv-toggle', { pv: 'DEV:ON' }],
  ['pv-meter', { pv: 'DEV:PRESSURE' }],
  ['image-view', { src: 'nonexistent.png' }],
  ['rectangle', { fill: true, fillColor: '#123123' }],
  [
    'polygon',
    {
      points: [
        { x: 0, y: 10 },
        { x: 5, y: 0 },
        { x: 10, y: 10 },
      ],
      fill: true,
    },
  ],
  ['ellipse', { lineColor: '#aaaaaa' }],
  ['arc', { startAngle: 0, spanAngle: 180 }],
  ['line', { arrowEnd: true }],
  ['group', {}],
  ['group-box', { title: 'Grouped' }],
  ['frame', {}],
  ['scroll-area', {}],
  ['tabs', {}],
];

// Identity-mapped IR types whose catalog widgets have no registered
// component on this branch — they must degrade to labeled placeholders.
// (pv-gauge is also exercised below with a deliberately crashing component
// registered for it; pv-meter, pv-spinbox, pv-tank and pv-thermometer
// graduated to their Carbon components and render for real now.)
const PLACEHOLDER_TYPES = ['pv-gauge'];

describe('per-widget-type rendering', () => {
  it.each(RENDERABLE)('renders %s without error box', (type, props) => {
    const { container } = render(wrap(<ScreenRenderer screen={screenWith({ type, props })} />));
    expect(container.querySelectorAll('[data-testid="widget-error"]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-testid="widget-placeholder"]')).toHaveLength(0);
  });

  it.each(PLACEHOLDER_TYPES.map((t) => [t]))(
    'renders %s as a labeled placeholder (no registered component)',
    (type) => {
      render(wrap(<ScreenRenderer screen={screenWith({ type, props: { pv: 'DEV:X' } })} />));
      const box = screen.getByTestId('widget-placeholder');
      expect(box.textContent).toContain(type);
    }
  );

  it('drawings and containers are pointer-transparent; controls stay interactive', () => {
    // EDM graphics never intercept clicks: converted screens draw frame/underline
    // lines OVER buttons (document order = z-order), so drawing wrappers must be
    // hit-transparent or the topmost line swallows every tab-button click.
    const wrapperOf = (type: string, props: Record<string, PropertyValue>) => {
      const { container } = render(wrap(<ScreenRenderer screen={screenWith({ type, props })} />));
      const wrapper = [...container.querySelectorAll('div')].find(
        (d) => d.style.left === '10px' && d.style.top === '10px'
      ) as HTMLElement;
      cleanup();
      return wrapper;
    };
    expect(wrapperOf('line', { arrowEnd: false }).style.pointerEvents).toBe('none');
    expect(wrapperOf('rectangle', {}).style.pointerEvents).toBe('none');
    expect(wrapperOf('text-label', { text: 'x' }).style.pointerEvents).toBe('none');
    expect(wrapperOf('group', {}).style.pointerEvents).toBe('none');
    expect(wrapperOf('pv-button', { pv: 'DEV:CMD', label: 'Go' }).style.pointerEvents).toBe('auto');
    expect(wrapperOf('pv-text-input', { pv: 'DEV:SP' }).style.pointerEvents).toBe('auto');
  });

  it('renders a channel-less pv-label using its static text', () => {
    // `text` set, no `pv` → show the text, not `---`.
    render(
      wrap(<ScreenRenderer screen={screenWith({ type: 'pv-label', props: { text: 'Hello' } })} />)
    );
    expect(screen.getByText('Hello')).toBeTruthy();
  });

  /** A screen with one placeholder-bound node in a width x height box. */
  const placeholderScreen = (
    type: string,
    props: Record<string, PropertyValue>,
    width = 120,
    height = 40
  ): ScreenJSON => {
    const doc = screenWith({ type, props });
    const node: WidgetNode = { id: 'w-x', type, props, geometry: { x: 10, y: 10, width, height } };
    return { ...doc, root: { ...doc.root, children: [node] } };
  };

  it('renders unknown-widget as "Not converted", labeled with the original class', () => {
    render(
      wrap(
        <ScreenRenderer
          screen={placeholderScreen('unknown-widget', {
            originalClass: 'activeXYZClass',
            originalProps: { a: 1 },
          })}
        />
      )
    );
    const box = screen.getByTestId('widget-placeholder');
    expect(box.textContent).toBe('Not convertedactiveXYZClass');
    expect(box.title).toBe('Not converted: activeXYZClass');
  });

  it('renders a never-seen IR type as "Unknown widget", labeled with the type', () => {
    render(wrap(<ScreenRenderer screen={placeholderScreen('martian-widget', {})} />));
    const box = screen.getByTestId('widget-placeholder');
    expect(box.textContent).toBe('Unknown widgetmartian-widget');
    expect(box.title).toBe('Unknown widget: martian-widget');
  });

  it('a placeholder too low for two lines shows the class on one clipped line', () => {
    const doc = placeholderScreen(
      'unknown-widget',
      { originalClass: 'wmSignalPropagator', originalProps: {} },
      25,
      25
    );
    render(wrap(<ScreenRenderer screen={doc} />));
    const box = screen.getByTestId('widget-placeholder');
    const lines = box.querySelectorAll('span');
    expect(lines).toHaveLength(1);
    expect(lines[0].textContent).toBe('wmSignalPropagator');
    expect(lines[0].style.whiteSpace).toBe('nowrap');
    expect(lines[0].style.textOverflow).toBe('ellipsis');
    expect(box.title).toBe('Not converted: wmSignalPropagator');
  });

  it('resolves image-view src through resolveAsset', () => {
    const { container } = render(
      wrap(
        <ScreenRenderer
          screen={screenWith({ type: 'image-view', props: { src: 'images/beamline.png' } })}
          resolveAsset={(ref) => `https://assets.example/screens/${ref}`}
        />
      )
    );
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toBe('https://assets.example/screens/images/beamline.png');
    // alt keeps the original filename, not the resolved URL.
    expect(img?.getAttribute('alt')).toBe('images/beamline.png');
  });

  it('uses the image-view src verbatim without resolveAsset', () => {
    const { container } = render(
      wrap(<ScreenRenderer screen={screenWith({ type: 'image-view', props: { src: 'x.png' } })} />)
    );
    expect(container.querySelector('img')?.getAttribute('src')).toBe('x.png');
  });

  it('contains a crashing widget component to its own error box', () => {
    // pv-gauge identity-maps to the catalog type PVGauge, unregistered by the
    // builtins — register a bomb for it, scoped to this test's registry use.
    widgetRegistry.register({
      type: 'PVGauge',
      label: 'Gauge (bomb)',
      category: 'indicator',
      icon: 'x',
      defaultLayout: { x: 0, y: 0, width: 10, height: 10 },
      defaultProps: {},
      component: () => {
        throw new Error('boom');
      },
      propsSchema: [],
    });

    const doc = screenWith({ type: 'pv-gauge', props: { pv: 'DEV:LVL' } });
    (doc.root.children as WidgetNode[]).push({
      id: 'w-ok',
      type: 'text-label',
      props: { text: 'survivor' },
      geometry: { x: 10, y: 60, width: 100, height: 20 },
    });

    render(wrap(<ScreenRenderer screen={doc} />));

    const errorBox = screen.getByTestId('widget-error');
    expect(errorBox.textContent).toContain('boom');
    // The sibling keeps rendering — containment is per-widget.
    expect(screen.getByText('survivor')).toBeTruthy();
  });
});

// Fixture mode: a stub service serves fixed scalars per name; a disconnected
// name keeps the client's empty value (0), which must still draw as a gap.
class ScalarStubService implements PVService {
  readonly isConnected = true;
  private readonly values: Record<string, number | null>;
  constructor(values: Record<string, number | null>) {
    this.values = values;
  }
  private data(name: string): PVData {
    const v = this.values[name];
    return v === null || v === undefined
      ? { ...DISCONNECTED_PV, value: 0 }
      : { ...DISCONNECTED_PV, connected: true, value: v };
  }
  subscribe(name: string, listener: PVListener): () => void {
    listener(this.data(name));
    return () => {};
  }
  put(): void {}
  getSnapshot(name: string): PVData | undefined {
    return this.data(name);
  }
  connect(): void {}
  disconnect(): void {}
}

describe('pv-array-plot through ScreenRenderer (fixture mode)', () => {
  it.each(['bar', 'line'])('draws %s values with null gaps for disconnected channels', (mode) => {
    const stub = new ScalarStubService({
      'SR:BPM:1:X': 2e-6,
      'SR:BPM:2:X': null,
      'SR:BPM:3:X': -1e-6,
    });
    const node = {
      type: 'pv-array-plot',
      props: {
        title: 'Orbit X',
        mode,
        scale: 1e6,
        yAxes: [{ label: 'um' }],
        curves: [{ name: 'X', y_channels: ['${S}:BPM:1:X', '${S}:BPM:2:X', '${S}:BPM:3:X'] }],
      },
    };
    const { container } = render(
      <PVServiceProvider service={stub}>
        <ScreenRenderer screen={screenWith(node)} macros={{ S: 'SR' }} />
      </PVServiceProvider>
    );
    expect(container.querySelectorAll('[data-testid="widget-placeholder"]')).toHaveLength(0);
    const root = container.querySelector('[data-plot-values]');
    expect(root).not.toBeNull();
    const values = JSON.parse(root!.getAttribute('data-plot-values')!) as Record<
      string,
      (number | null)[]
    >;
    expect(Object.keys(values)).toEqual(['X']);
    expect(values.X).toHaveLength(3);
    expect(values.X![0]).toBeCloseTo(2);
    expect(values.X![1]).toBeNull();
    expect(values.X![2]).toBeCloseTo(-1);
  });
});
