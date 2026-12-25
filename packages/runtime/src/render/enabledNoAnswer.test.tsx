// A control with a rule on `enabled` is inert while that rule has no current
// result: before the first answer, when the formula service is silent,
// unreachable or erroring, when a result carries no value, and when a rule
// that had answered loses its service. It shows the no-answer cue (the dashed
// outline) and says why in its hover. Only a current result that says
// enabled makes it operable. Rules on other props keep their base value
// without a result, as before.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
import type {
  FormulaScalarValue,
  FormulaSpec,
  FormulaSubscribeOptions,
  FormulaSubscriber,
} from '../formula.js';
import {
  AWAITING_ANSWER,
  FormulaError,
  FormulaSubscriberContext,
  formulaStartTimeoutMs,
  NO_ANSWER,
  setFormulaStartTimeoutMs,
} from '../formula.js';
import { ScreenRenderer } from './ScreenRenderer.js';
import { cueOutline } from '../../test/cue.js';
import {
  ROI_CHANNELS,
  TABLE_PV,
  dataImage,
  dataTable,
  mountOverData,
  restoreCanvas,
  stubCanvas,
  tryDrag,
  tryEdit,
} from '../../test/dataWriters.js';

class Stub implements FormulaSubscriber {
  readonly subscriptions: { spec: FormulaSpec; options: FormulaSubscribeOptions }[] = [];
  subscribe(spec: FormulaSpec, options: FormulaSubscribeOptions): () => void {
    this.subscriptions.push({ spec, options });
    return () => {};
  }
  result(value: FormulaScalarValue): void {
    act(() => {
      for (const s of this.subscriptions) s.options.onResult(value);
    });
  }
  noValue(): void {
    act(() => {
      for (const s of this.subscriptions) s.options.onNoValue?.();
    });
  }
  error(code: string, message: string, retryable = true): void {
    act(() => {
      for (const s of this.subscriptions)
        s.options.onError?.(new FormulaError(code, message, retryable));
    });
  }
}

let service: MockPVService;
let stub: Stub;
const START = formulaStartTimeoutMs();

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
  vi.useRealTimers();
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

/** caQtDM's disableChannel as converted: enabled when `{0} == 0`, else disabled. */
const DISABLE_CHANNEL: Rule = {
  id: 'r-001',
  name: 'disableChannel',
  targetProperty: 'enabled',
  pvs: [{ name: 'DEV:AO', trigger: true }],
  conditions: [{ expression: '{0} == 0', value: true }],
  default: false,
};

/** The ladder's answers: the index of its arm, -1 for the default. */
const SAYS_ENABLED = 0;
const SAYS_DISABLED = -1;

function button(extra: Record<string, PropertyValue> = {}, rules: Rule[] = [DISABLE_CHANNEL]) {
  return {
    id: 'b',
    type: 'regular-button',
    props: { label: 'Go', actions: WRITE as unknown as PropertyValue, ...extra },
    geometry: { x: 10, y: 10, width: 100, height: 30 },
    rules,
  } as WidgetNode;
}

function wrapper(): HTMLElement {
  return document.querySelector<HTMLElement>('[data-node-id="b"]')!;
}

function mount(node: WidgetNode = button(), subscriber: FormulaSubscriber | null = stub) {
  const put = vi.spyOn(service, 'put');
  const tree = <ScreenRenderer screen={doc([node])} />;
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

/** The button is inert: a click writes nothing, it says so, and its hover says why. */
async function expectInert(put: ReturnType<typeof vi.spyOn>, reason: string) {
  const btn = screen.getByRole('button', { name: 'Go' });
  fireEvent.click(btn);
  await new Promise((r) => setTimeout(r, 0));
  expect(put).not.toHaveBeenCalledWith('loc://target', 7);
  expect(btn.getAttribute('aria-disabled')).toBe('true');
  expect(btn.getAttribute('title')).toContain(reason);
  expect(wrapper().getAttribute('title')).toContain(reason);
  // The no-answer cue, the dashed outline.
  expect(cueOutline(wrapper())).toContain('dashed');
}

async function expectOperable(put: ReturnType<typeof vi.spyOn>) {
  const btn = screen.getByRole('button', { name: 'Go' });
  expect(btn.getAttribute('aria-disabled')).toBeNull();
  expect(cueOutline(wrapper())).not.toContain('dashed');
  fireEvent.click(btn);
  await waitFor(() => expect(put).toHaveBeenCalledWith('loc://target', 7));
}

describe('a rule on `enabled` without a current result', () => {
  it('before the first answer: inert, with the cue', async () => {
    const put = mount();
    await expectInert(put, AWAITING_ANSWER);
  });

  it('before the first answer, on a node whose base says enabled: inert', async () => {
    const put = mount(button({ enabled: true }));
    await expectInert(put, AWAITING_ANSWER);
  });

  it('the service silent past the start window: inert, hover "no answer"', async () => {
    setFormulaStartTimeoutMs(20);
    const put = mount();
    await act(() => new Promise((r) => setTimeout(r, 40)));
    await expectInert(put, NO_ANSWER);
  });

  it('the service unreachable or erroring before any answer: inert, hover the error', async () => {
    const put = mount();
    stub.error('ws_disconnected', 'Formula connection lost.');
    await expectInert(put, 'Formula connection lost.');
  });

  it('a result without a value: inert', async () => {
    const put = mount();
    stub.noValue();
    expect(screen.getByRole('button', { name: 'Go' }).getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    await new Promise((r) => setTimeout(r, 0));
    expect(put).not.toHaveBeenCalledWith('loc://target', 7);
    expect(cueOutline(wrapper())).toContain('dashed');
  });

  it('no formula service at all: inert', async () => {
    const put = mount(button(), null);
    await expectInert(put, NO_ANSWER);
  });

  it('answered "disabled": inert, drawn faded, no cue', async () => {
    const put = mount();
    stub.result(SAYS_DISABLED);
    const btn = screen.getByRole('button', { name: 'Go' });
    fireEvent.click(btn);
    await new Promise((r) => setTimeout(r, 0));
    expect(put).not.toHaveBeenCalledWith('loc://target', 7);
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    expect(wrapper().style.opacity).toBe('0.4');
    expect(cueOutline(wrapper())).not.toContain('dashed');
  });

  it('answered "enabled": operable, no cue', async () => {
    const put = mount();
    stub.result(SAYS_ENABLED);
    await expectOperable(put);
  });

  it('the rule answering and flipping keeps the node and its widget mounted', () => {
    mount();
    const node = wrapper();
    const btn = screen.getByRole('button', { name: 'Go' });
    for (const answer of [SAYS_ENABLED, SAYS_DISABLED, SAYS_ENABLED]) {
      stub.result(answer);
      expect(wrapper()).toBe(node);
      expect(screen.getByRole('button', { name: 'Go' })).toBe(btn);
    }
  });

  it('answered "enabled", then the service is lost: inert again, with the cue', async () => {
    const put = mount();
    stub.result(SAYS_ENABLED);
    expect(screen.getByRole('button', { name: 'Go' }).getAttribute('aria-disabled')).toBeNull();
    stub.error('ws_disconnected', 'Formula connection lost.');
    await expectInert(put, 'Formula connection lost.');
    // The next current result says enabled again: operable.
    stub.result(SAYS_ENABLED);
    await expectOperable(put);
  });

  it('answered "disabled", then the service is lost: stays inert, now with the cue', async () => {
    const put = mount();
    stub.result(SAYS_DISABLED);
    stub.error('ws_disconnected', 'Formula connection lost.');
    await expectInert(put, 'Formula connection lost.');
  });

  it('a later rule on `enabled` with a result does not lift an earlier one without', async () => {
    const answered: Rule = {
      ...DISABLE_CHANNEL,
      id: 'r-002',
      pvs: [{ name: 'DEV:OTHER', trigger: true }],
    };
    const put = mount(button({}, [DISABLE_CHANNEL, answered]));
    act(() => stub.subscriptions[1]!.options.onResult(SAYS_ENABLED));
    await expectInert(put, AWAITING_ANSWER);
  });

  it('the controls under a group whose `enabled` rule has no result are inert', async () => {
    const put = vi.spyOn(service, 'put');
    const group = {
      id: 'g',
      type: 'group',
      props: {},
      geometry: { x: 0, y: 0, width: 300, height: 200 },
      children: [button({}, [])],
      rules: [DISABLE_CHANNEL],
    } as WidgetNode;
    render(
      <PVServiceProvider service={service}>
        <FormulaSubscriberContext.Provider value={stub}>
          <ScreenRenderer screen={doc([group])} />
        </FormulaSubscriberContext.Provider>
      </PVServiceProvider>
    );
    const btn = screen.getByRole('button', { name: 'Go' });
    fireEvent.click(btn);
    await new Promise((r) => setTimeout(r, 0));
    expect(put).not.toHaveBeenCalledWith('loc://target', 7);
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    stub.result(SAYS_ENABLED);
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('loc://target', 7));
  });
});

describe('rules on other props without a result', () => {
  it('a rule on `visible` draws nothing until it answers (visibleNoAnswer.test.tsx)', async () => {
    const rule: Rule = {
      id: 'r-v',
      name: 'show',
      targetProperty: 'visible',
      pvs: [{ name: 'DEV:AO', trigger: true }],
      conditions: [{ expression: '{0} == 0', value: false }],
      default: true,
    };
    const put = mount(button({}, [rule]));
    // Within the start wait nothing is drawn: no control to reach, nothing
    // written (visibleNoAnswer.test.tsx covers the outline after it).
    expect(document.querySelector('[data-node-id="b"]')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(put).not.toHaveBeenCalled();
  });

  it('a rule on a colour keeps the base value and leaves the control operable', async () => {
    const rule: Rule = {
      id: 'r-c',
      name: 'tint',
      targetProperty: 'backgroundColor',
      pvs: [{ name: 'DEV:AO', trigger: true }],
      conditions: [{ expression: '{0} == 0', value: '#ff0000' }],
      default: '#00ff00',
    };
    const put = mount(button({}, [rule]));
    await expectOperable(put);
  });
});

describe('a rule on `enabled` reading a formula with an initialValue', () => {
  // The initial value is the formula channel's until its first answer; it is
  // never an answer for write safety: the rule paths do not see it.
  const GATE: FormulaDeclaration = {
    name: 'gate',
    expression: 'A == 0',
    bindings: { A: 'DEV:AO' },
    initialValue: 1,
  };

  function mountWithFormula(rule: Rule) {
    const put = vi.spyOn(service, 'put');
    const readout: WidgetNode = {
      id: 'r',
      type: 'pv-label',
      props: { pv: 'formula://gate' },
      geometry: { x: 10, y: 100, width: 100, height: 20 },
    };
    const screenDoc: ScreenJSON = { ...doc([button({}, [rule]), readout]), formulas: [GATE] };
    render(
      <PVServiceProvider service={service}>
        <FormulaSubscriberContext.Provider value={stub}>
          <ScreenRenderer screen={screenDoc} renderMode="carbon" />
        </FormulaSubscriberContext.Provider>
      </PVServiceProvider>
    );
    return put;
  }

  it('formula-driven: the writer stays inert with the cue until the first computed answer', async () => {
    const put = mountWithFormula({
      id: 'r-f',
      name: 'gate',
      targetProperty: 'enabled',
      formula: 'gate',
      default: false,
    });
    // The formula channel shows its initial value meanwhile.
    expect(screen.getByText('1')).toBeTruthy();
    await expectInert(put, AWAITING_ANSWER);
    stub.result(true);
    await expectOperable(put);
  });

  it('a condition on the formula channel: the writer stays inert with the cue until the first computed answer', async () => {
    const put = mountWithFormula({
      id: 'r-c',
      name: 'gate',
      targetProperty: 'enabled',
      pvs: [{ name: 'formula://gate', trigger: true }],
      conditions: [{ expression: '{0} == 1', value: true }],
      default: false,
    });
    expect(screen.getByText('1')).toBeTruthy();
    await expectInert(put, AWAITING_ANSWER);
    stub.result(SAYS_ENABLED);
    await expectOperable(put);
  });

  it('past the start window with no answer: still inert, hover "no answer"', async () => {
    setFormulaStartTimeoutMs(20);
    const put = mountWithFormula({
      id: 'r-f',
      name: 'gate',
      targetProperty: 'enabled',
      formula: 'gate',
      default: false,
    });
    await act(() => new Promise((r) => setTimeout(r, 40)));
    expect(screen.getByText('1')).toBeTruthy();
    await expectInert(put, NO_ANSWER);
  });
});

// --- the writers that keep the `readback` role ------------------
// An `editable` waveform table and a live image that writes its ROI are
// writers by their props; a table without `editable` and an image whose ROI
// writes nothing (`roiWriteType: none`, or simple view) are not
// (visibleNoAnswer.test.tsx). A rule on `enabled` without a result makes
// either inert like any other node.

const mountData = (nodes: WidgetNode[], subscriber: FormulaSubscriber | null = stub) =>
  mountOverData(doc(nodes), subscriber);

describe('a waveform table or live image whose `enabled` rule has no current result', () => {
  beforeEach(stubCanvas);
  afterEach(restoreCanvas);

  const wrapperOf = (id: string) => document.querySelector<HTMLElement>(`[data-node-id="${id}"]`)!;

  it('an editable waveform table: inert with the cue, no edit, nothing written', async () => {
    const { requests, data } = mountData([dataTable('tbl', { editable: true }, [DISABLE_CHANNEL])]);
    expect(wrapperOf('tbl').getAttribute('aria-disabled')).toBe('true');
    expect(wrapperOf('tbl').getAttribute('title')).toContain(AWAITING_ANSWER);
    expect(cueOutline(wrapperOf('tbl'))).toContain('dashed');
    expect(await tryEdit()).toBe(false);
    expect(requests).toEqual([]);
    expect(data.puts).toEqual([]);
  });

  it('a live image that writes its ROI: inert with the cue, no drag, nothing written', async () => {
    const { requests, data } = mountData([dataImage('cam', {}, [DISABLE_CHANNEL])]);
    expect(wrapperOf('cam').getAttribute('aria-disabled')).toBe('true');
    expect(wrapperOf('cam').getAttribute('title')).toContain(AWAITING_ANSWER);
    expect(cueOutline(wrapperOf('cam'))).toContain('dashed');
    await tryDrag();
    expect(requests).toEqual([]);
    expect(data.puts).toEqual([]);
  });

  it('answered "enabled": the table edits and the image drags, each through the gate', async () => {
    const { requests } = mountData([
      dataTable('tbl', { editable: true }, [DISABLE_CHANNEL]),
      dataImage('cam', {}, [DISABLE_CHANNEL]),
    ]);
    stub.result(SAYS_ENABLED);
    expect(await tryEdit()).toBe(true);
    await tryDrag();
    expect(requests.map((w) => w.pv)).toEqual([TABLE_PV, ...ROI_CHANNELS]);
  });
});
