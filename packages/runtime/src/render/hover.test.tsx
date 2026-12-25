// Clickable-area affordances: a node carrying `props.actions` shows a pointer
// cursor and, while hovered, a translucent accent fill, an accent outline and
// its optional `hoverLabel`; any node may draw a resting outline
// (`outlineColor` / `outlineWidth`), which a rule can bind to live data.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type {
  FormulaDeclaration,
  PropertyValue,
  Rule,
  ScreenJSON,
  WidgetNode,
} from '@slaclab/canopy-screen-ir';
import type { FormulaScalarValue, FormulaSpec, FormulaSubscribeOptions } from '../formula.js';
import { FormulaSubscriberContext } from '../formula.js';
import { ActionHostContext } from '../actions/ActionHostContext.js';
import type { ActionHost } from '../actions/ActionHostContext.js';
import { FormulaError } from '../formula.js';
import { ScreenRenderer } from './ScreenRenderer.js';
import { cueOutline } from '../../test/cue.js';
import { HoverDetailsContext } from './hoverDetails.js';
import { pointerOff, pointerOn } from '../../test/pointer.js';

class StubSubscriber {
  readonly subscriptions: { spec: FormulaSpec; options: FormulaSubscribeOptions }[] = [];

  subscribe(spec: FormulaSpec, options: FormulaSubscribeOptions): () => void {
    this.subscriptions.push({ spec, options });
    return () => {};
  }

  push(value: FormulaScalarValue): void {
    act(() => {
      for (const s of this.subscriptions) s.options.onResult(value);
    });
  }

  fail(error: Error): void {
    act(() => {
      for (const s of this.subscriptions) s.options.onError?.(error);
    });
  }
}

let service: MockPVService;
let stub: StubSubscriber;

beforeAll(() => {
  registerBuiltinWidgets();
});

beforeEach(() => {
  service = new MockPVService();
  service.connect();
  stub = new StubSubscriber();
});

afterEach(() => {
  cleanup();
  service.disconnect();
  vi.restoreAllMocks();
});

function makeHost() {
  return {
    resolveManifest: vi.fn<ActionHost['resolveManifest']>(() => '/view/booster'),
    navigate: vi.fn<ActionHost['navigate']>(),
    openWindow: vi.fn<ActionHost['openWindow']>(),
    close: vi.fn<ActionHost['close']>(),
    showError: vi.fn<ActionHost['showError']>(),
  } satisfies ActionHost;
}

function doc(children: WidgetNode[], formulas?: FormulaDeclaration[]): ScreenJSON {
  return {
    ...(formulas ? { formulas } : {}),
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'hover',
    metadata: {
      title: 'hover',
      source: { type: 'hand-authored' },
      size: { width: 400, height: 300 },
    },
    macros: [{ name: 'SECTION', default: 'Booster' }],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 400, height: 300 },
      children,
    },
  };
}

const OPEN_BOOSTER = [{ type: 'open_display', file: 'booster.screen.json', target: 'replace' }];

function area(props: Record<string, unknown>, rules?: Rule[]): WidgetNode {
  return {
    id: 'area',
    type: 'rectangle',
    props: props as Record<string, PropertyValue>,
    geometry: { x: 20, y: 30, width: 200, height: 100 },
    ...(rules ? { rules } : {}),
  };
}

function renderDoc(
  children: WidgetNode[],
  host: ActionHost = makeHost(),
  options: { formulas?: FormulaDeclaration[]; detailsShown?: boolean } = {}
) {
  const result = render(
    <PVServiceProvider service={service}>
      <FormulaSubscriberContext.Provider value={stub}>
        <ActionHostContext.Provider value={host}>
          <HoverDetailsContext.Provider value={{ shown: options.detailsShown ?? true }}>
            <ScreenRenderer screen={doc(children, options.formulas)} />
          </HoverDetailsContext.Provider>
        </ActionHostContext.Provider>
      </FormulaSubscriberContext.Provider>
    </PVServiceProvider>
  );
  const wrapper = result.container.querySelector<HTMLElement>('[data-node-id="area"]')!;
  return { ...result, wrapper };
}

/** The node as drawn now: one with a `visible` rule is drawn once the rule answers. */
const areaNode = () => document.querySelector<HTMLElement>('[data-node-id="area"]')!;

const hoverLayer = (wrapper: HTMLElement) =>
  wrapper.querySelector<HTMLElement>('[data-canopy-hover]');

/** The point in the node its label is anchored to. */
const labelMark = (wrapper: HTMLElement) =>
  wrapper.querySelector<HTMLElement>('[data-canopy-hover-label-at]')!;

describe('clickable areas', () => {
  it('give a node with actions a pointer cursor', () => {
    const { wrapper } = renderDoc([area({ actions: OPEN_BOOSTER })]);
    expect(wrapper.style.cursor).toBe('pointer');
    expect(wrapper.style.pointerEvents).toBe('auto');
  });

  it('highlight while hovered: accent fill and outline, inert to the pointer', () => {
    const { wrapper } = renderDoc([area({ actions: OPEN_BOOSTER })]);
    expect(hoverLayer(wrapper)).toBeNull();

    pointerOn(wrapper);
    const layer = hoverLayer(wrapper)!;
    expect(layer).not.toBeNull();
    expect(layer.style.pointerEvents).toBe('none');
    // The default scheme's ActiveText role (index 7) is the accent.
    expect(layer.style.outline).toContain('var(--cr-7, #0f62fe)');
    const fill = layer.querySelector<HTMLElement>('[data-canopy-hover-fill]')!;
    expect(fill.style.background).toContain('var(--cr-7, #0f62fe)');
    expect(Number(fill.style.opacity)).toBeGreaterThan(0);
    expect(Number(fill.style.opacity)).toBeLessThan(0.5);

    pointerOff(wrapper);
    expect(hoverLayer(wrapper)).toBeNull();
  });

  it('show the hoverLabel only while hovered, macros substituted', () => {
    const { wrapper } = renderDoc([
      area({ actions: OPEN_BOOSTER, hoverLabel: 'Open ${SECTION} →' }),
    ]);
    expect(screen.queryByText('Open Booster →')).toBeNull();
    pointerOn(wrapper);
    expect(screen.getByText('Open Booster →')).not.toBeNull();
    pointerOff(wrapper);
    expect(screen.queryByText('Open Booster →')).toBeNull();
  });

  it('anchor the label bottom-left inside the node by default, inert to the pointer', () => {
    const { wrapper } = renderDoc([area({ actions: OPEN_BOOSTER, hoverLabel: 'Open' })]);
    pointerOn(wrapper);
    const layer = hoverLayer(wrapper)!;
    expect(layer.dataset.placement).toBe('bottom-left');
    expect(labelMark(wrapper).style.left).toBe('6px');
    expect(labelMark(wrapper).style.top).toBe('calc(100% - 6px)');
    expect(screen.getByText('Open').style.transform).toBe('translate(0, -100%)');
    expect(screen.getByText('Open').style.pointerEvents).toBe('none');
  });

  it('paint the label in the screen’s one layer, above every node whatever its order', () => {
    const { wrapper, container } = renderDoc([
      area({ actions: OPEN_BOOSTER, hoverLabel: 'Open', rotation: 30 }),
      {
        id: 'later',
        type: 'rectangle',
        props: {},
        geometry: { x: 20, y: 30, width: 200, height: 100 },
      },
    ]);
    pointerOn(wrapper);
    const label = screen.getByText('Open');
    const layer = document.querySelector<HTMLElement>('[data-canopy-hover-labels]')!;
    // In the layer, and in no node, nor in the screen: neither a later sibling
    // nor what turns or clips its own node, nor the screen's own box, reaches it.
    expect(layer.contains(label)).toBe(true);
    expect(label.closest('[data-node-id]')).toBeNull();
    expect(container.querySelector('.canopy-screen')!.contains(layer)).toBe(false);
    expect(layer.style.position).toBe('fixed');
    expect(layer.style.pointerEvents).toBe('none');
    // Upright, whatever turns the node.
    expect(label.style.transform).not.toContain('rotate');
    pointerOff(wrapper);
    expect(layer.childElementCount).toBe(0);
  });

  it('place the label where hoverLabelPlacement says; an unknown value falls back', () => {
    const { wrapper } = renderDoc([
      area({ actions: OPEN_BOOSTER, hoverLabel: 'Open', hoverLabelPlacement: 'center' }),
    ]);
    pointerOn(wrapper);
    expect(labelMark(wrapper).style.left).toBe('50%');
    expect(labelMark(wrapper).style.top).toBe('50%');
    expect(screen.getByText('Open').style.transform).toBe('translate(-50%, -50%)');
    cleanup();
    const odd = renderDoc([
      area({ actions: OPEN_BOOSTER, hoverLabel: 'Open', hoverLabelPlacement: 'middle' }),
    ]).wrapper;
    pointerOn(odd);
    expect(hoverLayer(odd)!.dataset.placement).toBe('bottom-left');
  });

  it.each([
    ['above', { left: '50%', top: '-6px' }, 'translate(-50%, -100%)'],
    ['below', { left: '50%', top: 'calc(100% + 6px)' }, 'translate(-50%, 0)'],
    ['left-of', { left: '-6px', top: '50%' }, 'translate(-100%, -50%)'],
    ['right-of', { left: 'calc(100% + 6px)', top: '50%' }, 'translate(0, -50%)'],
  ] as const)('place the label outside the box: %s', (placement, edge, centred) => {
    const { wrapper } = renderDoc([
      area({ actions: OPEN_BOOSTER, hoverLabel: 'Open', hoverLabelPlacement: placement }),
    ]);
    pointerOn(wrapper);
    expect(hoverLayer(wrapper)!.dataset.placement).toBe(placement);
    const label = screen.getByText('Open');
    // Anchored a gap off the named edge, centred along it.
    for (const [side, value] of Object.entries(edge)) {
      expect(labelMark(wrapper).style.getPropertyValue(side)).toBe(value);
    }
    expect(label.style.transform).toBe(centred);
    expect(label.style.pointerEvents).toBe('none');
  });

  it('label a control that writes without covering it (a hover group of one)', () => {
    const { container } = renderDoc([
      {
        id: 'write',
        type: 'pv-button',
        props: {
          pv: 'DEV:1:Set',
          label: 'Zero',
          pressValue: 0,
          hoverGroups: ['write'],
          hoverLabel: 'writes DEV:1:Set = 0',
          hoverLabelPlacement: 'above',
        },
        geometry: { x: 20, y: 100, width: 80, height: 30 },
      },
    ]);
    const wrapper = container.querySelector<HTMLElement>('[data-node-id="write"]')!;
    expect(screen.queryByText('writes DEV:1:Set = 0')).toBeNull();
    pointerOn(wrapper);
    const label = screen.getByText('writes DEV:1:Set = 0');
    expect(label.style.transform).toBe('translate(-50%, -100%)');
    expect(labelMark(wrapper).style.top).toBe('-6px');
    // The button under the layer is still what a press reaches.
    expect(wrapper.querySelector('button')).not.toBeNull();
    expect(hoverLayer(wrapper)!.style.pointerEvents).toBe('none');
  });

  it('still open their target on click', async () => {
    const host = makeHost();
    const { wrapper } = renderDoc([area({ actions: OPEN_BOOSTER, hoverLabel: 'Open' })], host);
    pointerOn(wrapper);
    fireEvent.click(wrapper);
    await vi.waitFor(() => expect(host.navigate).toHaveBeenCalled());
  });

  it('leave a node without actions or label alone: no cursor, no pointer, no layer', () => {
    const { wrapper } = renderDoc([area({})]);
    expect(wrapper.style.cursor).toBe('');
    expect(wrapper.style.pointerEvents).toBe('none');
    pointerOn(wrapper);
    expect(hoverLayer(wrapper)).toBeNull();
  });

  it('show the label of a node without actions while hovered, with no highlight or cursor', () => {
    const { wrapper } = renderDoc([area({ hoverLabel: 'Booster ${SECTION}' })]);
    expect(wrapper.style.cursor).toBe('');
    expect(screen.queryByText('Booster Booster')).toBeNull();
    pointerOn(wrapper);
    const layer = hoverLayer(wrapper)!;
    expect(layer.style.outline).toBe('');
    expect(layer.querySelector('[data-canopy-hover-fill]')).toBeNull();
    expect(screen.getByText('Booster Booster')).not.toBeNull();
    pointerOff(wrapper);
    expect(screen.queryByText('Booster Booster')).toBeNull();
  });
});

describe('a polygon met on its shape (hitArea: "shape")', () => {
  // A band bent round a corner: its box is 200 x 100, the band 30 wide.
  const BAND = [
    { x: 0, y: 0 },
    { x: 200, y: 0 },
    { x: 200, y: 100 },
    { x: 170, y: 100 },
    { x: 170, y: 30 },
    { x: 0, y: 30 },
  ];

  function shapeArea(props: Record<string, unknown>): WidgetNode {
    return {
      id: 'area',
      type: 'polygon',
      props: { points: BAND, ...props } as Record<string, PropertyValue>,
      geometry: { x: 20, y: 30, width: 200, height: 100 },
    };
  }

  const target = (wrapper: HTMLElement) => wrapper.querySelector<SVGElement>('[data-canopy-hit]');

  it('without hitArea is met on its box', () => {
    const { wrapper } = renderDoc([shapeArea({ actions: OPEN_BOOSTER, hoverLabel: 'Open' })]);
    expect(wrapper.style.pointerEvents).toBe('auto');
    expect(target(wrapper)).toBeNull();
    pointerOn(wrapper);
    expect(hoverLayer(wrapper)!.dataset.canopyHover).toBe('');
    expect(hoverLayer(wrapper)!.style.outline).not.toBe('');
  });

  it('leaves its box to what lies under it; the shape takes the pointer', () => {
    const { wrapper } = renderDoc([shapeArea({ actions: OPEN_BOOSTER, hitArea: 'shape' })]);
    expect(wrapper.style.pointerEvents).toBe('none');
    expect(wrapper.style.cursor).toBe('pointer');
    expect(target(wrapper)!.style.pointerEvents).toBe('all');
  });

  it('highlights the shape itself while hovered, with one label', () => {
    const { wrapper } = renderDoc([
      shapeArea({ actions: OPEN_BOOSTER, hitArea: 'shape', hoverLabel: 'Open ${SECTION} →' }),
    ]);
    expect(hoverLayer(wrapper)).toBeNull();

    fireEvent.mouseOver(target(wrapper)!);
    expect(wrapper.querySelectorAll('[data-canopy-hover]')).toHaveLength(1);
    const layer = hoverLayer(wrapper)!;
    expect(layer.dataset.canopyHover).toBe('shape');
    expect(layer.style.pointerEvents).toBe('none');
    // No box: the layer draws the shape's own points, in the accent.
    expect(layer.style.outline).toBe('');
    const fill = layer.querySelector<SVGElement>('[data-canopy-hover-fill]')!;
    expect(fill.tagName).toBe('polygon');
    expect(fill.getAttribute('points')).toBe('0,0 200,0 200,100 170,100 170,30 0,30');
    expect(fill.getAttribute('fill')).toContain('var(--cr-7, #0f62fe)');
    expect(fill.getAttribute('stroke')).toContain('var(--cr-7, #0f62fe)');
    expect(Number(fill.getAttribute('fill-opacity'))).toBeLessThan(0.5);
    expect(screen.getAllByText('Open Booster →')).toHaveLength(1);
    expect(screen.getByText('Open Booster →').style.pointerEvents).toBe('none');

    fireEvent.mouseOut(target(wrapper)!);
    expect(hoverLayer(wrapper)).toBeNull();
    expect(screen.queryByText('Open Booster →')).toBeNull();
  });

  it('centres the label on a point inside the shape, not on the middle of its box', () => {
    const { wrapper } = renderDoc([
      shapeArea({ actions: OPEN_BOOSTER, hitArea: 'shape', hoverLabel: 'Open' }),
    ]);
    pointerOn(wrapper);
    const label = screen.getByText('Open');
    const x = parseFloat(labelMark(wrapper).style.left);
    const y = parseFloat(labelMark(wrapper).style.top);
    // In the 30-wide band: the top run or the right-hand run.
    expect((y > 0 && y < 30 && x > 0 && x < 200) || (x > 170 && x < 200 && y < 100)).toBe(true);
    expect(label.style.transform).toContain('translate(-50%, -50%)');
  });

  it('centres the label on hoverLabelAt when it names a point', () => {
    const { wrapper } = renderDoc([
      shapeArea({
        actions: OPEN_BOOSTER,
        hitArea: 'shape',
        hoverLabel: 'Open',
        hoverLabelAt: [40, 15],
      }),
    ]);
    pointerOn(wrapper);
    expect(labelMark(wrapper).style.left).toBe('40px');
    expect(labelMark(wrapper).style.top).toBe('15px');
  });

  it('keeps the label upright on a turned node', () => {
    const { wrapper } = renderDoc([
      shapeArea({ actions: OPEN_BOOSTER, hitArea: 'shape', hoverLabel: 'Open', rotation: 40 }),
    ]);
    expect(wrapper.style.transform).toBe('rotate(40deg)');
    pointerOn(wrapper);
    const label = screen.getByText('Open');
    // Drawn in the screen's layer, which nothing turns.
    expect(wrapper.contains(label)).toBe(false);
    expect(label.style.transform).toBe('translate(-50%, -50%)');
  });

  it('highlights an open line along its path, at its hit width', () => {
    const { wrapper } = renderDoc([
      shapeArea({
        actions: OPEN_BOOSTER,
        hitArea: 'shape',
        closed: false,
        hitWidth: 18,
        hoverLabel: 'Open',
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 },
        ],
      }),
    ]);
    expect(target(wrapper)!.style.pointerEvents).toBe('stroke');
    pointerOn(wrapper);
    const fill = hoverLayer(wrapper)!.querySelector<SVGElement>('[data-canopy-hover-fill]')!;
    expect(fill.tagName).toBe('polyline');
    expect(fill.getAttribute('fill')).toBe('none');
    expect(fill.getAttribute('stroke-width')).toBe('18');
    // The label sits half way along the path.
    expect(labelMark(wrapper).style.left).toBe('100px');
    expect(labelMark(wrapper).style.top).toBe('0px');
  });

  it('runs the node actions on a click on the shape', async () => {
    const host = makeHost();
    const { wrapper } = renderDoc([shapeArea({ actions: OPEN_BOOSTER, hitArea: 'shape' })], host);
    fireEvent.click(target(wrapper)!);
    await vi.waitFor(() => expect(host.navigate).toHaveBeenCalledTimes(1));
  });

  it('takes no pointer at all without actions', () => {
    const { wrapper } = renderDoc([shapeArea({ hitArea: 'shape', hoverLabel: 'Open' })]);
    expect(wrapper.style.pointerEvents).toBe('none');
    expect(target(wrapper)).toBeNull();
    pointerOn(wrapper);
    expect(hoverLayer(wrapper)).toBeNull();
  });

  it('is met on its box when its points draw no shape', () => {
    const { wrapper } = renderDoc([
      shapeArea({ actions: OPEN_BOOSTER, hitArea: 'shape', points: BAND.slice(0, 2) }),
    ]);
    expect(wrapper.style.pointerEvents).toBe('auto');
    expect(target(wrapper)).toBeNull();
    pointerOn(wrapper);
    expect(hoverLayer(wrapper)!.dataset.canopyHover).toBe('');
  });

  it('is a polygon prop: another node type keeps its box', () => {
    const { wrapper } = renderDoc([area({ actions: OPEN_BOOSTER, hitArea: 'shape' })]);
    expect(wrapper.style.pointerEvents).toBe('auto');
    pointerOn(wrapper);
    expect(hoverLayer(wrapper)!.dataset.canopyHover).toBe('');
  });
});

describe('resting outline', () => {
  /** The resting outline's layer, drawn after the widget; null when none. */
  const layerOf = (wrapper: HTMLElement) =>
    wrapper.querySelector<HTMLElement>(':scope > [data-outline-resting]');
  /** The outline the resting layer draws; '' when there is none. */
  const restingOf = (wrapper: HTMLElement) => layerOf(wrapper)?.style.outline ?? '';

  it('draws outlineColor inside the box at outlineWidth (default 2)', () => {
    const { wrapper } = renderDoc([area({ outlineColor: '#24a148' })]);
    expect(restingOf(wrapper)).toBe('2px solid #24a148');
    expect(layerOf(wrapper)!.style.outlineOffset).toBe('-2px');
    // A layer over the widget, not the node's own outline.
    expect(wrapper.style.outline).toBe('');
    cleanup();
    const wide = renderDoc([area({ outlineColor: '#24a148', outlineWidth: 4 })]).wrapper;
    expect(restingOf(wide)).toBe('4px solid #24a148');
    expect(layerOf(wide)!.style.outlineOffset).toBe('-4px');
  });

  it('resolves a ColorRole outline against the theme', () => {
    const { wrapper } = renderDoc([
      area({ outlineColor: { $role: 'MINOR', fallback: '#f1c21b' } }),
    ]);
    expect(restingOf(wrapper)).toContain('var(--cr-2, #f1c21b)');
  });

  it('draws nothing without outlineColor or with a non-positive width', () => {
    expect(layerOf(renderDoc([area({ outlineWidth: 3 })]).wrapper)).toBeNull();
    cleanup();
    expect(
      layerOf(renderDoc([area({ outlineColor: '#24a148', outlineWidth: 0 })]).wrapper)
    ).toBeNull();
  });

  it('follows a rule bound to live data (alarm tint)', () => {
    const rule: Rule = {
      id: 'tint',
      name: 'alarm tint',
      targetProperty: 'outlineColor',
      default: { $role: 'OK', fallback: '#24a148' },
      pvs: [{ name: 'SEC:SEVR', trigger: true }],
      conditions: [
        { expression: '{0} >= 2', value: { $role: 'MAJOR', fallback: '#da1e28' } },
        { expression: '{0} >= 1', value: { $role: 'MINOR', fallback: '#f1c21b' } },
      ],
    };
    const { wrapper } = renderDoc([
      area(
        { actions: OPEN_BOOSTER, outlineColor: { $role: 'DISCONNECTED', fallback: '#6f6f6f' } },
        [rule]
      ),
    ]);
    // The ladder delivers arm indexes: 0 = MAJOR, 1 = MINOR, -1 = default.
    stub.push(0);
    expect(restingOf(wrapper)).toContain('var(--cr-3, #da1e28)');
    stub.push(1);
    expect(restingOf(wrapper)).toContain('var(--cr-2, #f1c21b)');
    stub.push(-1);
    expect(restingOf(wrapper)).toContain('var(--cr-1, #24a148)');
  });

  it('shows the base outline, never the default arm, while the rule input is disconnected', () => {
    const rule: Rule = {
      id: 'tint',
      name: 'alarm tint',
      targetProperty: 'outlineColor',
      default: { $role: 'OK', fallback: '#24a148' },
      pvs: [{ name: 'SEC:SEVR', trigger: true }],
      conditions: [{ expression: '{0} >= 2', value: { $role: 'MAJOR', fallback: '#da1e28' } }],
    };
    const neutral = { $role: 'DISCONNECTED', fallback: '#6f6f6f' };
    const { wrapper } = renderDoc([area({ outlineColor: neutral }, [rule])]);
    // No result yet (never connected): the base outline.
    expect(restingOf(wrapper)).toContain('var(--cr-5, #6f6f6f)');
    stub.push(-1);
    expect(restingOf(wrapper)).toContain('var(--cr-1, #24a148)');
    // A dropped input is a retryable error: the rule goes stale and its output
    // drops; the node then draws the no-data cue, which outranks any outline.
    stub.fail(new FormulaError('input_disconnected', 'input disconnected', true));
    expect(cueOutline(wrapper)).toMatch(/^1px dashed var\(--cr-\d+, #da1e28\)$/);
    expect(layerOf(wrapper)).toBeNull();
  });

  it('gives way to the hover outline while hovered', () => {
    const { wrapper } = renderDoc([area({ actions: OPEN_BOOSTER, outlineColor: '#24a148' })]);
    pointerOn(wrapper);
    expect(layerOf(wrapper)).toBeNull();
    pointerOff(wrapper);
    expect(restingOf(wrapper)).toBe('2px solid #24a148');
  });
});

/** The lines of the hover chip on show, in order; empty when none shows. */
const chipLines = () =>
  [...document.querySelectorAll<HTMLElement>('[data-canopy-hover-line]')].map(
    (line) => line.textContent
  );

/** A visible rule on the channels `pvs`, its default showing the node. */
const visibleOn = (...pvs: string[]): Rule => ({
  id: 'vis',
  name: 'visible',
  targetProperty: 'visible',
  default: true,
  pvs: pvs.map((name) => ({ name, trigger: true })),
  conditions: [{ expression: '{0} == 1', value: false }],
});

describe('authored hover text (hoverText)', () => {
  it('shows on hover of a node with nothing to click, macros expanded, without making it clickable', () => {
    const { wrapper } = renderDoc([area({ hoverText: 'Beam in ${SECTION}' })]);
    expect(wrapper.style.cursor).toBe('');
    expect(screen.queryByText('Beam in Booster')).toBeNull();
    pointerOn(wrapper);
    expect(screen.getByText('Beam in Booster')).not.toBeNull();
    expect(wrapper.style.cursor).toBe('');
    expect(hoverLayer(wrapper)!.querySelector('[data-canopy-hover-fill]')).toBeNull();
    pointerOff(wrapper);
    expect(screen.queryByText('Beam in Booster')).toBeNull();
  });

  it('shows with hover details switched off, where a hoverLabel does not', () => {
    const { wrapper } = renderDoc([area({ hoverText: 'authored tip' })], makeHost(), {
      detailsShown: false,
    });
    pointerOn(wrapper);
    expect(screen.getByText('authored tip')).not.toBeNull();
    cleanup();
    const plain = renderDoc([area({ hoverLabel: 'a detail' })], makeHost(), {
      detailsShown: false,
    }).wrapper;
    pointerOn(plain);
    expect(screen.queryByText('a detail')).toBeNull();
  });

  it('shows on a clickable node with hover details off, without its hoverLabel', () => {
    const { wrapper } = renderDoc(
      [area({ actions: OPEN_BOOSTER, hoverLabel: 'Open booster', hoverText: 'authored tip' })],
      makeHost(),
      { detailsShown: false }
    );
    expect(wrapper.style.cursor).toBe('pointer');
    pointerOn(wrapper);
    expect(screen.getByText('authored tip')).not.toBeNull();
    expect(screen.queryByText('Open booster')).toBeNull();
  });

  it('keeps a converter reason (hoverLabel) in its own text beside the authored tip', () => {
    const { wrapper } = renderDoc([
      area({ hoverLabel: 'read-only here', hoverLabelAlways: true, hoverText: 'authored tip' }),
    ]);
    pointerOn(wrapper);
    expect(screen.getByText('read-only here')).not.toBeNull();
    expect(chipLines()).toEqual(['authored tip']);
  });
});

describe('channel names on hover (hoverShowsChannels)', () => {
  it('lists the macro-expanded channel props one per line, the tip after them as name: tip', () => {
    const { wrapper } = renderDoc([
      area({
        hoverShowsChannels: true,
        pv: '${SECTION}:CUR',
        readbackPV: '${SECTION}:RBV',
        hoverText: 'beam current',
      }),
    ]);
    expect(wrapper.style.cursor).toBe('');
    pointerOn(wrapper);
    expect(chipLines()).toEqual(['Booster:CUR', 'Booster:RBV: beam current']);
  });

  it('lists the names alone when the node has no hoverText', () => {
    const { wrapper } = renderDoc([area({ hoverShowsChannels: true, pv: 'SR:CUR' })]);
    pointerOn(wrapper);
    expect(chipLines()).toEqual(['SR:CUR']);
  });

  it('adds the channels its visible rule reads (pvs), not those of other rules', () => {
    const tint: Rule = {
      id: 'tint',
      name: 'tint',
      targetProperty: 'outlineColor',
      default: '#24a148',
      pvs: [{ name: 'SEC:SEVR', trigger: true }],
      conditions: [{ expression: '{0} >= 2', value: '#da1e28' }],
    };
    renderDoc([
      area({ hoverShowsChannels: true, pv: 'SR:CUR', hoverText: 'tip' }, [
        visibleOn('${SECTION}:MODE', 'SR:CUR'),
        tint,
      ]),
    ]);
    // Drawn once its visible rule has answered.
    stub.push(-1);
    pointerOn(areaNode());
    expect(chipLines()).toEqual(['SR:CUR', 'Booster:MODE: tip']);
  });

  it("adds a visible formula rule's bindings, a formula:// binding expanded to its own", () => {
    const formulas: FormulaDeclaration[] = [
      {
        name: 'inner',
        expression: 'A + B',
        bindings: { A: '${SECTION}:A', B: 'loc://flag?type=int&init=0' },
      },
      { name: 'outer', expression: 'A + B', bindings: { A: 'formula://inner', B: 'SR:B' } },
    ];
    const rule = {
      id: 'vis',
      name: 'visible',
      targetProperty: 'visible',
      default: true,
      formula: 'outer',
    } as Rule;
    renderDoc([area({ hoverShowsChannels: true }, [rule])], makeHost(), {
      formulas,
    });
    stub.push(1);
    pointerOn(areaNode());
    expect(chipLines()).toEqual(['Booster:A', 'loc://flag', 'SR:B']);
  });

  it('shows a loc:// channel without its query and a formula:// prop as its formula name', () => {
    const formulas: FormulaDeclaration[] = [
      { name: 'SUMCALC', expression: 'A + 1', bindings: { A: 'SR:A' } },
    ];
    const { wrapper } = renderDoc(
      [
        area({
          hoverShowsChannels: true,
          pv: 'formula://SUMCALC',
          controlPV: 'loc://${SECTION}_set?type=float&init=2',
        }),
      ],
      makeHost(),
      { formulas }
    );
    pointerOn(wrapper);
    expect(chipLines()).toEqual(['SUMCALC', 'loc://Booster_set']);
  });

  it('hides the names with hover details off but keeps the tip', () => {
    const { wrapper } = renderDoc(
      [area({ hoverShowsChannels: true, pv: 'SR:CUR', hoverText: 'beam current' })],
      makeHost(),
      { detailsShown: false }
    );
    pointerOn(wrapper);
    expect(chipLines()).toEqual(['beam current']);
    cleanup();
    const bare = renderDoc([area({ hoverShowsChannels: true, pv: 'SR:CUR' })], makeHost(), {
      detailsShown: false,
    }).wrapper;
    expect(bare.style.pointerEvents).toBe('none');
    pointerOn(bare);
    expect(hoverLayer(bare)).toBeNull();
    expect(chipLines()).toEqual([]);
  });

  it('shows nothing for a node that reads no channel and carries no text', () => {
    const { wrapper } = renderDoc([area({ hoverShowsChannels: true })]);
    pointerOn(wrapper);
    expect(hoverLayer(wrapper)).toBeNull();
  });

  it('lists a channel read twice once', () => {
    renderDoc([area({ hoverShowsChannels: true, pv: 'SR:CUR' }, [visibleOn('SR:CUR')])]);
    stub.push(-1);
    pointerOn(areaNode());
    expect(chipLines()).toEqual(['SR:CUR']);
  });
});
