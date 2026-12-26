// A widget whose `visible` rule has no answer is drawn as an outline only:
// its content and everything in it are not drawn and take no input, and its
// box shows the no-answer cue (the dashed outline of a lost channel) with the
// reason as its hover. "No answer" is a lost or never connected input, a
// missing input, an engine that refuses or fails the rule, no formula
// service, an unreadable rule, or no answer within the start wait after the
// screen opened. Within that wait the widget is not drawn at all, so a screen
// does not flash outlines at open. A true answer draws it and makes its
// writers operable, a false one hides it, and a lost answer brings the
// outline back. A widget hidden by its base `visible: false`, or by another
// rule that has answered, stays hidden.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, Rule, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import type {
  FormulaScalarValue,
  FormulaSpec,
  FormulaSubscribeOptions,
  FormulaSubscriber,
} from '../formula.js';
import {
  FormulaError,
  FormulaSubscriberContext,
  formulaStartTimeoutMs,
  NO_ANSWER,
  setFormulaStartTimeoutMs,
} from '../formula.js';
import { ScreenRenderer } from './ScreenRenderer.js';
import { cueLayer, cueOutline } from '../../test/cue.js';
import {
  ROI_CHANNELS,
  TABLE_PV,
  dataImage,
  dataTable,
  flushData,
  mountOverData,
  restoreCanvas,
  stubCanvas,
  tryDrag,
  tryEdit,
} from '../../test/dataWriters.js';
import { mappedTypes, pvRoleOf } from './collectPVs.js';

class Stub implements FormulaSubscriber {
  readonly subscriptions: { spec: FormulaSpec; options: FormulaSubscribeOptions }[] = [];
  subscribe(spec: FormulaSpec, options: FormulaSubscribeOptions): () => void {
    this.subscriptions.push({ spec, options });
    return () => {};
  }
  /** Delivers `value` to every subscription, or to the one at `index`. */
  result(value: FormulaScalarValue, index?: number): void {
    act(() => {
      const targets = index === undefined ? this.subscriptions : [this.subscriptions[index]!];
      for (const s of targets) s.options.onResult(value);
    });
  }
  error(code: string, message: string, retryable = true): void {
    act(() => {
      for (const s of this.subscriptions)
        s.options.onError?.(new FormulaError(code, message, retryable));
    });
  }
}

/** A short start wait, so a test sees the outline that follows it. */
const WAIT_MS = 20;
const START = formulaStartTimeoutMs();

let service: MockPVService;
let stub: Stub;

beforeAll(() => {
  registerBuiltinWidgets();
});

beforeEach(() => {
  service = new MockPVService();
  service.connect();
  stub = new Stub();
});

afterEach(() => {
  cleanup();
  service.disconnect();
  setFormulaStartTimeoutMs(START);
  vi.restoreAllMocks();
});

function doc(children: WidgetNode[]): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'top',
    metadata: {
      title: 'top',
      source: { type: 'hand-authored' },
      size: { width: 400, height: 300 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 400, height: 300 },
      children,
    },
  };
}

const WRITE = [{ type: 'write_pv', pvName: 'loc://target', value: 7 }];

/** caQtDM's visibility calc as converted: hidden when `{0} == 0`, else shown. */
function showRule(id = 'r-v', channel = 'DEV:VIS'): Rule {
  return {
    id,
    name: 'visibility',
    targetProperty: 'visible',
    pvs: [{ name: channel, trigger: true }],
    conditions: [{ expression: '{0} == 0', value: false }],
    default: true,
  };
}

/** The ladder's answers: the index of its arm, -1 for the default. */
const SAYS_HIDDEN = 0;
const SAYS_SHOWN = -1;

/**
 * What an outline side's gradient paints: its direction and length, whether its
 * runs meet end to end from 0, the colours at its two corners and the shorter
 * corner dash, its gap lengths and how far its dash lengths spread.
 */
function dashRuns(image: string) {
  const to = /^linear-gradient\(to (right|bottom), /.exec(image)?.[1];
  const runs = [
    ...image.matchAll(/(#000|#fff|rgb\(0, 0, 0\)|rgb\(255, 255, 255\)) (\d+)px (\d+)px/g),
  ].map((m) => ({ black: m[1] === '#000' || m[1] === 'rgb(0, 0, 0)', from: +m[2]!, to: +m[3]! }));
  const dashes = runs.filter((r) => r.black).map((r) => r.to - r.from);
  return {
    to,
    length: runs.at(-1)?.to,
    joined: runs.every((r, i) => r.from === (i === 0 ? 0 : runs[i - 1]!.to) && r.to > r.from),
    corners: [runs[0]?.black, runs.at(-1)?.black],
    cornerDash: Math.min(runs[0]!.to - runs[0]!.from, runs.at(-1)!.to - runs.at(-1)!.from),
    gaps: [...new Set(runs.filter((r) => !r.black).map((r) => r.to - r.from))],
    spread: Math.max(...dashes) - Math.min(...dashes) <= 1,
    dashes: dashes.every((n) => n >= 5 && n <= 7),
  };
}

/** Whether some count of 5 to 7 px dashes with 4 px gaps between them makes `length` px. */
const fourFits = (length: number) =>
  Array.from({ length: 64 }, (_, n) => n + 1).some(
    (n) => 5 * n + 4 * (n - 1) <= length && length <= 7 * n + 4 * (n - 1)
  );

/**
 * A side of `length` px with dashes fitted to it: black at both corners, 5 to 7 px
 * dashes, 4 px gaps where they fit; elsewhere gaps of 3 px or more within a pixel.
 */
function fitted(to: 'right' | 'bottom', length: number) {
  return {
    to,
    length,
    joined: true,
    corners: [true, true],
    cornerDash: expect.toSatisfy((n: number) => n >= 2) as unknown as number,
    gaps: fourFits(length)
      ? [4]
      : (expect.toSatisfy(
          (g: number[]) => Math.min(...g) >= 3 && Math.max(...g) - Math.min(...g) <= 1
        ) as unknown as number[]),
    spread: true,
    dashes: true,
  };
}

function button(
  id = 'b',
  extra: Record<string, PropertyValue> = {},
  rules: Rule[] = [showRule()]
): WidgetNode {
  return {
    id,
    type: 'regular-button',
    props: { label: 'Go', actions: WRITE as unknown as PropertyValue, ...extra },
    geometry: { x: 10, y: 10, width: 100, height: 30 },
    rules,
  } as WidgetNode;
}

function label(id: string, rules: Rule[] = []): WidgetNode {
  return {
    id,
    type: 'text-label',
    props: { text: 'Note' },
    geometry: { x: 10, y: 60, width: 100, height: 20 },
    rules,
  } as WidgetNode;
}

function group(id: string, children: WidgetNode[], rules: Rule[] = [showRule()]): WidgetNode {
  return {
    id,
    type: 'group',
    props: {},
    geometry: { x: 0, y: 0, width: 300, height: 200 },
    children,
    rules,
  } as WidgetNode;
}

const wrapperOf = (id: string) => document.querySelector<HTMLElement>(`[data-node-id="${id}"]`);

function mount(
  nodes: WidgetNode[],
  subscriber: FormulaSubscriber | null = stub,
  resolveScreen?: (file: string) => Promise<ScreenJSON>
) {
  const put = vi.spyOn(service, 'put');
  const tree = <ScreenRenderer screen={doc(nodes)} resolveScreen={resolveScreen} />;
  render(
    <PVServiceProvider service={service}>
      {subscriber === null ? (
        tree
      ) : (
        <FormulaSubscriberContext.Provider value={subscriber}>
          {tree}
        </FormulaSubscriberContext.Provider>
      )}
    </PVServiceProvider>
  );
  return put;
}

/** What reaches the keyboard or holds a value: none of it is under an outline. */
const CONTENT = 'button, input, select, textarea, canvas, svg, img, [tabindex], [role]';

/** The outline's hover: the first line says what it is, the next why. */
const VISIBILITY_UNKNOWN = 'shown or hidden by a rule with no answer';

/**
 * Drawn as an outline only: the node's box with the dashed cue and the reason
 * as its hover, and nothing of its content: no text, no control, no child.
 * A click and the write keys on it write nothing.
 */
async function expectOutline(put: ReturnType<typeof vi.spyOn>, reason: string, id = 'b') {
  const el = wrapperOf(id)!;
  expect(el).not.toBeNull();
  expect(el.hasAttribute('data-canopy-visible-unanswered')).toBe(true);
  // Of nearly coincident siblings, one draws the outline for all (the drawer).
  const drawer = el.getAttribute('data-canopy-outline-drawn-by');
  expect(cueOutline(drawer === null ? el : wrapperOf(drawer))).toContain('dashed');
  const [first, ...why] = el.getAttribute('title')!.split('\n');
  expect(first).toBe(VISIBILITY_UNKNOWN);
  expect(why.join('\n')).toContain(reason);
  expect(el.textContent).toBe('');
  expect(el.querySelectorAll(CONTENT)).toHaveLength(0);
  expect(el.querySelectorAll('[data-node-id]')).toHaveLength(0);
  // Not the read-only frame, which marks a drawn control that writes nothing.
  expect(el.querySelector('[data-canopy-read-only]')).toBeNull();
  // The box takes no pointer; only its edge does, for the hover.
  expect(el.style.pointerEvents).toBe('none');
  fireEvent.click(el);
  for (const key of ['Enter', ' ', 'ArrowUp']) fireEvent.keyDown(el, { key });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  expect(put).not.toHaveBeenCalled();
}

/** Waits for the start wait to pass with no answer, then for the outline. */
async function outlineAfterWait(put: ReturnType<typeof vi.spyOn>, id = 'b') {
  await waitFor(() => expect(wrapperOf(id)).not.toBeNull());
  await expectOutline(put, NO_ANSWER, id);
}

async function expectOperable(put: ReturnType<typeof vi.spyOn>, id = 'b') {
  const btn = screen.getByRole('button', { name: 'Go' });
  expect(btn.getAttribute('aria-disabled')).toBeNull();
  expect(wrapperOf(id)!.hasAttribute('data-canopy-visible-unanswered')).toBe(false);
  expect(cueOutline(wrapperOf(id))).not.toContain('dashed');
  fireEvent.click(btn);
  await waitFor(() => expect(put).toHaveBeenCalledWith('loc://target', 7));
}

describe('a widget whose own `visible` rule has no answer', () => {
  beforeEach(() => setFormulaStartTimeoutMs(WAIT_MS));

  it('before the first answer: not drawn; after the start wait: the outline', async () => {
    const put = mount([button()]);
    expect(wrapperOf('b')).toBeNull();
    await outlineAfterWait(put);
  });

  it('within the start wait an answer draws it at once, with no outline before', async () => {
    setFormulaStartTimeoutMs(START);
    const seen: boolean[] = [];
    const observer = new MutationObserver(() =>
      seen.push(document.querySelector('[data-canopy-visible-unanswered]') !== null)
    );
    observer.observe(document.body, { subtree: true, childList: true, attributes: true });
    const put = mount([button()]);
    stub.result(SAYS_SHOWN);
    observer.disconnect();
    expect(seen).not.toContain(true);
    await expectOperable(put);
  });

  it('answered "shown": operable, no cue', async () => {
    const put = mount([button()]);
    stub.result(SAYS_SHOWN);
    await expectOperable(put);
  });

  it('answered "hidden": hidden, and still after the start wait', async () => {
    mount([button()]);
    stub.result(SAYS_HIDDEN);
    expect(wrapperOf('b')).toBeNull();
    await new Promise((r) => setTimeout(r, WAIT_MS * 2));
    expect(wrapperOf('b')).toBeNull();
  });

  it('answered "shown", then the answer is lost: the outline', async () => {
    const put = mount([button()]);
    stub.result(SAYS_SHOWN);
    stub.error('ws_disconnected', 'Formula connection lost.');
    await expectOutline(put, 'Formula connection lost.');
  });

  it('answered "hidden", then the answer is lost: the outline', async () => {
    const put = mount([button()]);
    stub.result(SAYS_HIDDEN);
    expect(wrapperOf('b')).toBeNull();
    stub.error('ws_disconnected', 'Formula connection lost.');
    await expectOutline(put, 'Formula connection lost.');
  });

  it('the rule input is missing or lost: the outline', async () => {
    const put = mount([button()]);
    stub.error('formula_input_missing', 'input DEV:VIS has no value');
    await expectOutline(put, 'input DEV:VIS has no value');
  });

  it('the engine refuses the rule (not retryable): the outline', async () => {
    const put = mount([button()]);
    stub.error('formula_unsafe', "Function 'label' is not allowed", false);
    await expectOutline(put, "Function 'label' is not allowed");
  });

  it('no formula service at all: the outline at once', async () => {
    const put = mount([button()], null);
    await expectOutline(put, NO_ANSWER);
  });

  it('a rule that cannot be compiled: the outline at once', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const broken = { ...showRule(), formula: 'nope', conditions: undefined } as unknown as Rule;
    const put = mount([button('b', {}, [broken])]);
    await expectOutline(put, 'the rule that shows this widget cannot be evaluated');
  });

  it('a base `visible: false` keeps it hidden', async () => {
    mount([button('b', { visible: false })]);
    expect(wrapperOf('b')).toBeNull();
    await new Promise((r) => setTimeout(r, WAIT_MS * 2));
    expect(wrapperOf('b')).toBeNull();
  });

  it('another rule that has answered "hidden" keeps it hidden', async () => {
    mount([button('b', {}, [showRule('r-a', 'DEV:A'), showRule('r-b', 'DEV:B')])]);
    stub.result(SAYS_HIDDEN, 1);
    expect(wrapperOf('b')).toBeNull();
    await new Promise((r) => setTimeout(r, WAIT_MS * 2));
    expect(wrapperOf('b')).toBeNull();
  });

  it('a text entry: the outline, no field', async () => {
    const put = mount([
      {
        id: 't',
        type: 'pv-text-input',
        props: { pv: 'loc://entry' },
        geometry: { x: 10, y: 10, width: 100, height: 24 },
        rules: [showRule()],
      } as WidgetNode,
    ]);
    await outlineAfterWait(put, 't');
  });

  it('a page sender: the outline, no button', async () => {
    const put = mount([
      {
        id: 'p',
        type: 'regular-button',
        props: { label: 'Page', selectsPage: { target: 'stack', page: 1 } },
        geometry: { x: 10, y: 10, width: 100, height: 30 },
        rules: [showRule()],
      } as WidgetNode,
    ]);
    await outlineAfterWait(put, 'p');
  });

  it('a text label: the outline, its text not drawn', async () => {
    const put = mount([label('l', [showRule()])]);
    await outlineAfterWait(put, 'l');
  });

  it('the outline sits on the node box and has an edge that takes the pointer', async () => {
    const put = mount([button()]);
    await outlineAfterWait(put);
    const el = wrapperOf('b')!;
    expect([el.style.left, el.style.top, el.style.width, el.style.height]).toEqual([
      '10px',
      '10px',
      '100px',
      '30px',
    ]);
    const edges = el.querySelectorAll<HTMLElement>('[data-canopy-outline-edge]');
    expect(edges).toHaveLength(4);
    for (const edge of edges) expect(edge.style.pointerEvents).toBe('auto');
  });

  it('two stacked widgets at the same box draw one outline; each keeps its box and hover', async () => {
    const put = mount([label('l1', [showRule('r-1')]), label('l2', [showRule('r-2')])]);
    await outlineAfterWait(put, 'l1');
    await expectOutline(put, NO_ANSWER, 'l2');
    const box = (id: string) => {
      const el = wrapperOf(id)!;
      return [el.style.left, el.style.top, el.style.width, el.style.height];
    };
    expect(box('l1')).toEqual(box('l2'));
    expect(cueOutline(wrapperOf('l1'))).toContain('dashed');
    expect(cueLayer(wrapperOf('l2'))).toBeNull();
    expect(wrapperOf('l2')!.getAttribute('data-canopy-outline-drawn-by')).toBe('l1');
  });

  it('nearly coincident siblings draw one outline, around both boxes', async () => {
    // 10,60 100x20 and 14,57 104x24: their overlap covers 96% of the smaller.
    const offset = {
      ...label('l2', [showRule('r-2')]),
      geometry: { x: 14, y: 57, width: 104, height: 24 },
    } as WidgetNode;
    const put = mount([label('l1', [showRule('r-1')]), offset]);
    await outlineAfterWait(put, 'l1');
    await expectOutline(put, NO_ANSWER, 'l2');
    // The top-most draws it, around 10,57 to 118,81, in its own box's terms.
    expect(cueLayer(wrapperOf('l1'))).toBeNull();
    // Drawn 2 px inside that box (NO_ANSWER_INSET).
    const cue = cueLayer(wrapperOf('l2'))!;
    expect([cue.style.left, cue.style.top, cue.style.width, cue.style.height]).toEqual([
      '-2px',
      '2px',
      '104px',
      '20px',
    ]);
  });

  it('the outline is drawn inside its box: a neighbour on the box edge keeps a clear pixel', async () => {
    // TST-CAQTDM-MAIN w-240 beside 'calc'; CameraExpert's outlines along a frame
    // bevel 3 px apart: 2 px in, two adjacent outlines stand 4 px further apart.
    const put = mount([button()]);
    await outlineAfterWait(put);
    const cue = cueLayer(wrapperOf('b'))!;
    expect([cue.style.left, cue.style.top, cue.style.width, cue.style.height]).toEqual([
      '2px',
      '2px',
      '96px',
      '26px',
    ]);
  });

  it('a box too small for the inset keeps the outline on its edge', async () => {
    const small = { ...button(), geometry: { x: 10, y: 10, width: 40, height: 8 } } as WidgetNode;
    const put = mount([small]);
    await outlineAfterWait(put);
    const cue = cueLayer(wrapperOf('b'))!;
    expect([cue.style.left, cue.style.top, cue.style.width, cue.style.height]).toEqual([
      '0px',
      '0px',
      '40px',
      '8px',
    ]);
  });

  it('siblings that only touch or overlap a little draw their own outlines', async () => {
    const put = mount([button('b', {}, [showRule('r-1')]), label('l', [showRule('r-2')])]);
    await outlineAfterWait(put, 'b');
    await expectOutline(put, NO_ANSWER, 'l');
    for (const id of ['b', 'l']) {
      expect(wrapperOf(id)!.hasAttribute('data-canopy-outline-drawn-by')).toBe(false);
      expect(cueOutline(wrapperOf(id))).toContain('dashed');
    }
  });

  it('the outline is two-tone on any backdrop, unlike a lost channel’s cue', async () => {
    const put = mount([button()]);
    await outlineAfterWait(put);
    const cue = cueLayer(wrapperOf('b'))!;
    // A dark dash over a light band: one of the two stands out on any colour.
    // Each edge is a 2 px band of 6 px black dashes and 4 px white gaps, painted
    // in whole pixels so that every dash end falls on a pixel edge (a CSS dashed
    // outline spreads its dashes over the side's length, on part pixels).
    const edges = [...cue.querySelectorAll<HTMLElement>(':scope > [data-canopy-outline-dash]')];
    expect(edges.map((e) => [e.style.width, e.style.height])).toEqual([
      ['100%', '2px'],
      ['100%', '2px'],
      ['2px', '100%'],
      ['2px', '100%'],
    ]);
    expect(edges.map((e) => [e.style.top, e.style.bottom, e.style.left, e.style.right])).toEqual([
      ['0px', '', '0px', ''],
      ['', '0px', '0px', ''],
      ['0px', '', '0px', ''],
      ['0px', '', '', '0px'],
    ]);
    // The cue is the 100 x 30 box 2 px in: 96 px along the top and bottom, 26 down the sides.
    expect(edges.map((e) => dashRuns(e.style.backgroundImage))).toEqual([
      fitted('right', 96),
      fitted('right', 96),
      fitted('bottom', 26),
      fitted('bottom', 26),
    ]);
    // Nothing of the browser's own dash: no outline, no band under it.
    expect(cue.style.outline).toBe('');
    expect(cue.style.boxShadow).toBe('');
  });

  it('every side starts and ends on a black dash, whatever its length: four black corners', async () => {
    // A side that is no whole number of 10 px periods (a length ending in 7..10
    // would leave the bottom and right ends white): the dashes are fitted to it in whole pixels.
    const sizes = [
      [41, 31],
      [42, 32],
      [43, 33],
      [44, 34],
      [76, 51],
      [143, 35],
    ] as const;
    const put = mount(
      sizes.map(
        ([w, h], i) =>
          ({
            ...button(`b${i}`),
            geometry: { x: 10, y: 10 + 60 * i, width: w, height: h },
          }) as WidgetNode
      )
    );
    await outlineAfterWait(put, 'b0');
    for (const [i, [w, h]] of sizes.entries()) {
      const cue = cueLayer(wrapperOf(`b${i}`))!;
      const edges = [...cue.querySelectorAll<HTMLElement>(':scope > [data-canopy-outline-dash]')];
      expect(
        edges.map((e) => dashRuns(e.style.backgroundImage)),
        `${w}x${h}`
      ).toEqual([
        fitted('right', w - 4),
        fitted('right', w - 4),
        fitted('bottom', h - 4),
        fitted('bottom', h - 4),
      ]);
    }
  });

  it('a side 4 px gaps cannot cut into 5 to 7 px dashes moves its gaps, never a dash past 7 px', async () => {
    // CameraExpert has 19 px sides (w-034, w-059, w-060, w-171) and 30 px sides (w-117).
    // With 4 px gaps they would end in an 8 px dash (7, 4, 8 and 7, 4, 7, 4, 8). No count of 5 to 7 px dashes with 4 px gaps
    // makes 19, 20, 21, 22, 30 or 31 px (nor 13); there the gaps give, by the least
    // that fits, never under 3 px and within a pixel of each other.
    const sides = [13, 19, 20, 21, 22, 30, 31];
    const put = mount(
      sides.map(
        (side, i) =>
          ({
            ...button(`b${i}`),
            geometry: { x: 10, y: 10 + 60 * i, width: 60, height: side + 4 },
          }) as WidgetNode
      )
    );
    await outlineAfterWait(put, 'b0');
    for (const [i, side] of sides.entries()) {
      const cue = cueLayer(wrapperOf(`b${i}`))!;
      const left = cue.querySelectorAll<HTMLElement>(':scope > [data-canopy-outline-dash]')[2]!;
      const runs = dashRuns(left.style.backgroundImage);
      expect(runs, `${side} px`).toMatchObject({
        to: 'bottom',
        length: side,
        joined: true,
        corners: [true, true],
        spread: true,
        dashes: true,
      });
      expect(Math.min(...runs.gaps), `${side} px`).toBeGreaterThanOrEqual(3);
      expect(Math.max(...runs.gaps) - Math.min(...runs.gaps), `${side} px`).toBeLessThanOrEqual(1);
    }
  });

  it('a merged outline’s hover names every member and its reason; a lone one its own', async () => {
    const put = mount([
      label('l1', [showRule('r-1')]),
      label('l2', [showRule('r-2')]),
      button('b', {}, [showRule('r-3')]),
    ]);
    await outlineAfterWait(put, 'l1');
    await expectOutline(put, NO_ANSWER, 'l2');
    await expectOutline(put, NO_ANSWER, 'b');
    const merged = `${VISIBILITY_UNKNOWN}\nl1: ${NO_ANSWER}\nl2: ${NO_ANSWER}`;
    for (const id of ['l1', 'l2']) {
      // The wrapper keeps the member's own hover; its edge names the whole group.
      expect(wrapperOf(id)!.getAttribute('title')).toBe(`${VISIBILITY_UNKNOWN}\n${NO_ANSWER}`);
      for (const edge of wrapperOf(id)!.querySelectorAll('[data-canopy-outline-edge]'))
        expect(edge.getAttribute('title')).toBe(merged);
    }
    for (const edge of wrapperOf('b')!.querySelectorAll('[data-canopy-outline-edge]'))
      expect(edge.hasAttribute('title')).toBe(false);
  });

  it('no merge across parents: a widget and one in a group on the same spot draw their own', async () => {
    const put = mount([
      label('l1', [showRule('r-1')]),
      group('g', [label('l2', [showRule('r-2')])], []),
    ]);
    await outlineAfterWait(put, 'l1');
    await expectOutline(put, NO_ANSWER, 'l2');
    for (const id of ['l1', 'l2']) {
      expect(wrapperOf(id)!.hasAttribute('data-canopy-outline-drawn-by')).toBe(false);
      expect(cueOutline(wrapperOf(id))).toContain('dashed');
    }
  });

  it('no merge across screens: an embedded screen’s widget on the same spot draws its own', async () => {
    const embedded: WidgetNode = {
      id: 'e',
      type: 'embedded-display',
      props: { file: 'panel.screen.json' },
      geometry: { x: 0, y: 0, width: 300, height: 200 },
      rules: [],
    };
    const resolveScreen = vi.fn(() => Promise.resolve(doc([label('inner', [showRule('r-2')])])));
    const put = mount([label('l1', [showRule('r-1')]), embedded], stub, resolveScreen);
    await outlineAfterWait(put, 'l1');
    await outlineAfterWait(put, 'inner');
    for (const id of ['l1', 'inner']) {
      expect(wrapperOf(id)!.hasAttribute('data-canopy-outline-drawn-by')).toBe(false);
      expect(cueOutline(wrapperOf(id))).toContain('dashed');
    }
  });

  it('writers under a merged outline stay inert, on their own box and on the merged edge', async () => {
    const put = mount([
      button('b1', {}, [showRule('r-1')]),
      {
        ...button('b2', {}, [showRule('r-2')]),
        geometry: { x: 12, y: 8, width: 100, height: 30 },
      } as WidgetNode,
    ]);
    await outlineAfterWait(put, 'b1');
    await expectOutline(put, NO_ANSWER, 'b2');
    expect(document.querySelectorAll('[data-canopy-link-cue]')).toHaveLength(1);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    for (const el of document.querySelectorAll<HTMLElement>(
      '[data-canopy-outline-edge], [data-canopy-link-cue]'
    )) {
      fireEvent.click(el);
      fireEvent.pointerDown(el);
      for (const key of ['Enter', ' ']) fireEvent.keyDown(el, { key });
    }
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(put).not.toHaveBeenCalled();
  });
});

describe('a container whose `visible` rule has no answer', () => {
  beforeEach(() => setFormulaStartTimeoutMs(WAIT_MS));

  it('one outline for the container, none of its children; drawn on a true answer', async () => {
    const put = mount([group('g', [button('b', {}, []), label('l')])]);
    expect(wrapperOf('g')).toBeNull();
    await outlineAfterWait(put, 'g');
    expect(document.querySelectorAll('[data-canopy-link-cue]')).toHaveLength(1);
    expect(wrapperOf('b')).toBeNull();
    expect(wrapperOf('l')).toBeNull();
    stub.result(SAYS_SHOWN);
    await expectOperable(put);
    expect(wrapperOf('l')).not.toBeNull();
  });

  it('a false answer hides the group; a lost one brings back its outline alone', async () => {
    const put = mount([group('g', [button('b', {}, [])])]);
    stub.result(SAYS_HIDDEN);
    expect(wrapperOf('g')).toBeNull();
    stub.error('ws_disconnected', 'Formula connection lost.');
    await expectOutline(put, 'Formula connection lost.', 'g');
    expect(wrapperOf('b')).toBeNull();
  });

  it('a child with a rule of its own draws no outline under the container', async () => {
    const put = mount([group('g', [button('b', {}, [showRule('r-b', 'DEV:B')])])]);
    await outlineAfterWait(put, 'g');
    expect(document.querySelectorAll('[data-canopy-visible-unanswered]')).toHaveLength(1);
  });

  it('the screen an embed in it shows is not drawn until the rule answers', async () => {
    const embedded: WidgetNode = {
      id: 'e',
      type: 'embedded-display',
      props: { file: 'panel.screen.json' },
      geometry: { x: 0, y: 0, width: 300, height: 200 },
    };
    const resolveScreen = vi.fn(() => Promise.resolve(doc([button('inner', {}, [])])));
    const put = mount([group('g', [embedded])], stub, resolveScreen);
    await outlineAfterWait(put, 'g');
    expect(resolveScreen).not.toHaveBeenCalled();
    stub.result(SAYS_SHOWN);
    await screen.findByRole('button', { name: 'Go' });
    await expectOperable(put, 'inner');
  });

  it('an embed with its own unanswered rule: the outline, its screen not drawn', async () => {
    const embedded: WidgetNode = {
      id: 'e',
      type: 'embedded-display',
      props: { file: 'panel.screen.json' },
      geometry: { x: 0, y: 0, width: 300, height: 200 },
      rules: [showRule()],
    };
    const resolveScreen = vi.fn(() => Promise.resolve(doc([button('inner', {}, [])])));
    const put = mount([embedded], stub, resolveScreen);
    await outlineAfterWait(put, 'e');
    expect(resolveScreen).not.toHaveBeenCalled();
  });

  it('a tabs container: the outline, no tab bar and no page', async () => {
    const tabs = {
      id: 't',
      type: 'tabs',
      props: { tabs: ['One', 'Two'] },
      geometry: { x: 0, y: 0, width: 300, height: 200 },
      children: [group('p0', [button('b', {}, [])], []), group('p1', [label('l')], [])],
      rules: [showRule()],
    } as unknown as WidgetNode;
    const put = mount([tabs]);
    await outlineAfterWait(put, 't');
    expect(wrapperOf('b')).toBeNull();
    expect(screen.queryByText('One')).toBeNull();
  });
});

// Each control under an unanswered `visible` rule: it is not drawn, so
// neither the keyboard nor the pointer reaches it, and its write keys on the
// outline, or on whatever holds the focus after an answer is lost, write
// nothing. An answered "shown" makes the same key write, as before.

// jsdom scrolls nothing; Carbon's list scrolls its highlighted item into view.
Element.prototype.scrollIntoView ??= () => {};

/** Focuses `el` as the keyboard reaches it and presses `key` on it. */
function press(el: HTMLElement, key: string) {
  el.focus();
  const code = { Enter: 13, ' ': 32, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[key];
  const target = document.activeElement ?? el;
  fireEvent.keyDown(target, { key, code: key, keyCode: code, which: code });
  fireEvent.keyUp(target, { key, code: key, keyCode: code, which: code });
}

interface ControlCase {
  type: string;
  /** What the case is called, when the type alone does not say. */
  name?: string;
  props: Record<string, PropertyValue>;
  /** Reaches the control by the keyboard and uses its write key. */
  write: (box: HTMLElement) => void;
}

const inBox = (box: HTMLElement, selector: string) => box.querySelector<HTMLElement>(selector)!;

const CONTROLS: ControlCase[] = [
  {
    type: 'pv-text-input',
    props: { pv: 'loc://c' },
    write: (box) => {
      const input = inBox(box, 'input');
      input.focus();
      fireEvent.change(input, { target: { value: '7' } });
      press(input, 'Enter');
    },
  },
  {
    type: 'pv-spinbox',
    props: { pv: 'loc://c', increment: 1 },
    write: (box) => press(inBox(box, 'input'), 'ArrowUp'),
  },
  {
    type: 'pv-slider',
    props: { pv: 'loc://c', min: 0, max: 100 },
    write: (box) => press(inBox(box, '[role="slider"]'), 'ArrowRight'),
  },
  {
    type: 'pv-scrollbar',
    props: { pv: 'loc://c', minValue: 0, maxValue: 100 },
    write: (box) => press(inBox(box, '[role="scrollbar"]'), 'ArrowRight'),
  },
  {
    type: 'pv-checkbox',
    props: { pv: 'loc://c', label: 'cb' },
    write: (box) => {
      const cb = inBox(box, 'input[type="checkbox"]');
      press(cb, ' ');
      fireEvent.click(cb);
    },
  },
  {
    type: 'pv-toggle',
    props: { pv: 'loc://c' },
    write: (box) => {
      const sw = inBox(box, '[role="switch"]');
      press(sw, ' ');
      fireEvent.click(sw);
    },
  },
  {
    type: 'pv-button',
    props: { pv: 'loc://c', label: 'Go', pressValue: 1 },
    write: (box) => {
      const btn = inBox(box, 'button');
      press(btn, 'Enter');
      fireEvent.click(btn);
    },
  },
  {
    type: 'pv-enum-combobox',
    props: { pv: 'loc://c', customItems: ['A', 'B'] },
    write: (box) => {
      const field = inBox(box, '[role="combobox"]');
      press(field, 'ArrowDown');
      press(field, 'ArrowDown');
      press(field, 'Enter');
    },
  },
  {
    type: 'pv-radio-group',
    props: { pv: 'loc://c', items: ['Off', 'On'] },
    write: (box) => {
      const on = box.querySelectorAll<HTMLElement>('input[type="radio"]')[1]!;
      press(on, ' ');
      fireEvent.click(on);
    },
  },
  // A page sender stays operable while the gate holds its write, but a host
  // reason (here the unanswered rule) holds its write as any control's.
  {
    type: 'pv-button',
    name: 'pv-button that selects a page',
    props: { pv: 'loc://c', label: 'Go', pressValue: 1, selectsPage: { target: 'T', page: 1 } },
    write: (box) => {
      const btn = inBox(box, 'button');
      press(btn, 'Enter');
      fireEvent.click(btn);
    },
  },
  {
    type: 'pv-enum-combobox',
    name: 'pv-enum-combobox that selects a page',
    props: { pv: 'loc://c', customItems: ['A', 'B'], selectsPage: { target: 'T' } },
    write: (box) => {
      const field = inBox(box, '[role="combobox"]');
      press(field, 'ArrowDown');
      press(field, 'ArrowDown');
      press(field, 'Enter');
    },
  },
];

function control(c: ControlCase): WidgetNode {
  return {
    id: 'c',
    type: c.type,
    props: c.props,
    geometry: { x: 10, y: 10, width: 160, height: 30 },
    rules: [showRule()],
  } as WidgetNode;
}

const wrote = (spies: MockInstance[]) => spies.some((s) => s.mock.calls.length > 0);

describe('a control under an unanswered `visible` rule, by the keyboard', () => {
  it('every control-role type is covered', () => {
    const covered = new Set(CONTROLS.map((c) => c.type));
    // `pv-tabs` has no widget to render: its node draws a placeholder that
    // holds no control and writes nothing.
    covered.add('pv-tabs');
    // Every type the renderer maps that has the control role, so a writer
    // added later fails here until it has a case.
    for (const type of mappedTypes().filter((t) => pvRoleOf(t) === 'control')) {
      expect(covered, type).toContain(type);
    }
    for (const type of [
      'pv-text-input',
      'pv-slider',
      'pv-spinbox',
      'pv-scrollbar',
      'pv-button',
      'pv-checkbox',
      'pv-enum-combobox',
      'pv-toggle',
      'pv-radio-group',
      'pv-tabs',
    ]) {
      expect(pvRoleOf(type)).toBe('control');
      expect(covered.has(type)).toBe(true);
    }
  });

  for (const c of CONTROLS) {
    describe(c.name ?? c.type, () => {
      it('unanswered: not drawn, nothing to reach, nothing written', async () => {
        const put = mount([control(c)]);
        const submit = vi.spyOn(service, 'submit');
        expect(wrapperOf('c')).toBeNull();
        stub.error('formula_input_missing', 'input DEV:VIS has no value');
        const box = wrapperOf('c')!;
        expect(box.querySelectorAll(CONTENT)).toHaveLength(0);
        for (const key of ['Enter', ' ', 'ArrowUp', 'ArrowRight', 'ArrowDown'])
          fireEvent.keyDown(box, { key });
        fireEvent.click(box);
        await act(async () => {
          await new Promise((r) => setTimeout(r, 0));
        });
        expect(wrote([put, submit])).toBe(false);
      });

      it('answered "shown", focused, then lost: the focused control goes, nothing written', async () => {
        const put = mount([control(c)]);
        const submit = vi.spyOn(service, 'submit');
        stub.result(SAYS_SHOWN);
        const focusable = wrapperOf('c')!.querySelector<HTMLElement>(
          'input, button, [role="slider"], [role="scrollbar"], [role="switch"], [role="combobox"]'
        )!;
        focusable.focus();
        stub.error('ws_disconnected', 'Formula connection lost.');
        expect(focusable.isConnected).toBe(false);
        expect(wrapperOf('c')!.querySelectorAll(CONTENT)).toHaveLength(0);
        const target = document.activeElement ?? document.body;
        for (const key of ['Enter', ' ', 'ArrowUp', 'ArrowRight', 'ArrowDown'])
          fireEvent.keyDown(target, { key });
        await act(async () => {
          await new Promise((r) => setTimeout(r, 0));
        });
        expect(wrote([put, submit])).toBe(false);
      });

      it('answered "shown": its write key writes', async () => {
        const put = mount([control(c)]);
        const submit = vi.spyOn(service, 'submit');
        stub.result(SAYS_SHOWN);
        c.write(wrapperOf('c')!);
        await waitFor(() => expect(wrote([put, submit])).toBe(true));
      });
    });
  }
});

// --- the writers that keep the `readback` role ------------------
// An `editable` waveform table and a live image that writes its ROI are
// writers by their props; a table without `editable` and an image whose ROI
// writes nothing (`roiWriteType: none`, or simple view) are not.

const mountData = (nodes: WidgetNode[], subscriber: FormulaSubscriber | null = stub) =>
  mountOverData(doc(nodes), subscriber);

describe('a waveform table or live image under its own unanswered `visible` rule', () => {
  beforeEach(stubCanvas);
  afterEach(restoreCanvas);

  it('an editable waveform table: the outline, no cell, nothing written', async () => {
    const { requests, data } = mountData([dataTable('tbl', { editable: true }, [showRule()])]);
    stub.error('formula_input_missing', 'input DEV:VIS has no value');
    expect(wrapperOf('tbl')!.hasAttribute('data-canopy-visible-unanswered')).toBe(true);
    expect(cueOutline(wrapperOf('tbl'))).toContain('dashed');
    expect(document.querySelector('td[data-cell]')).toBeNull();
    await flushData();
    expect(requests).toEqual([]);
    expect(data.puts).toEqual([]);
  });

  it('a live image that writes its ROI: the outline, no image area, nothing written', async () => {
    const { requests, data } = mountData([dataImage('cam', {}, [showRule()])]);
    stub.error('formula_input_missing', 'input DEV:VIS has no value');
    expect(wrapperOf('cam')!.hasAttribute('data-canopy-visible-unanswered')).toBe(true);
    expect(cueOutline(wrapperOf('cam'))).toContain('dashed');
    expect(document.querySelector('[data-live-image-area]')).toBeNull();
    await flushData();
    expect(requests).toEqual([]);
    expect(data.puts).toEqual([]);
  });

  it('answered "shown": the table edits and the image drags, each through the gate', async () => {
    const { requests } = mountData([
      dataTable('tbl', { editable: true }, [showRule('r-t', 'DEV:VT')]),
      dataImage('cam', {}, [showRule('r-c', 'DEV:VC')]),
    ]);
    stub.result(SAYS_SHOWN);
    expect(await tryEdit()).toBe(true);
    await tryDrag();
    expect(requests.map((w) => w.pv)).toEqual([TABLE_PV, ...ROI_CHANNELS]);
  });

  it('a read-only table or image: the outline as well', () => {
    mountData([
      dataTable('tbl', {}, [showRule('r-t', 'DEV:T')]),
      dataImage('none', { roiWriteType: 'none' }, [showRule('r-a', 'DEV:A')]),
    ]);
    stub.error('formula_input_missing', 'input has no value');
    for (const id of ['tbl', 'none']) {
      expect(wrapperOf(id)!.hasAttribute('data-canopy-visible-unanswered')).toBe(true);
      expect(wrapperOf(id)!.querySelectorAll(CONTENT)).toHaveLength(0);
    }
  });
});
