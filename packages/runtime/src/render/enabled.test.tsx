// A node the screen disables (`enabled: false`, static or by a rule) runs no
// action and its widget writes nothing. A button is drawn faded, Carbon's
// disabled look; every other widget shows a value or a drawing and is drawn
// at full opacity, read-only, so its value stays readable. A node that does
// not set `enabled` renders and runs as before.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { DISABLED_REASON, registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';
import { FormulaSubscriberContext } from '../formula.js';
import type { FormulaScalarValue, FormulaSpec, FormulaSubscribeOptions } from '../formula.js';

/** Delivers rule results by hand: the rule's ladder index (0 = its first arm, -1 = none). */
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
}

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

function button(id: string, label: string, extra: Record<string, PropertyValue> = {}): WidgetNode {
  return {
    id,
    type: 'regular-button',
    props: { label, actions: WRITE as unknown as PropertyValue, ...extra },
    geometry: { x: 10, y: 10, width: 100, height: 30 },
  };
}

function wrapperOf(id: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`[data-node-id="${id}"]`);
  if (!el) throw new Error(`no node ${id}`);
  return el;
}

describe('enabled', () => {
  it('a node without `enabled` runs its actions and is drawn at full opacity', async () => {
    const put = vi.spyOn(service, 'put');
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer screen={doc([button('b', 'Go')])} />
      </PVServiceProvider>
    );
    expect(wrapperOf('b').style.opacity).toBe('1');
    expect(wrapperOf('b').getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('loc://target', 7));
  });

  it('a node with `enabled: false` runs nothing, is inert and drawn faded', () => {
    const put = vi.spyOn(service, 'put');
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer screen={doc([button('b', 'Go', { enabled: false })])} />
      </PVServiceProvider>
    );
    const btn = screen.getByRole('button', { name: 'Go' });
    fireEvent.click(btn);
    expect(put).not.toHaveBeenCalled();
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    expect(btn.getAttribute('title')).toBe(DISABLED_REASON);
    expect(wrapperOf('b').style.opacity).toBe('0.4');
  });

  it('`enabled: true` is the same as leaving it out', () => {
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer screen={doc([button('b', 'Go', { enabled: true })])} />
      </PVServiceProvider>
    );
    expect(wrapperOf('b').style.opacity).toBe('1');
  });

  it('a rule on `enabled` disables and enables the node', async () => {
    const put = vi.spyOn(service, 'put');
    const stub = new StubSubscriber();
    const node: WidgetNode = {
      ...button('b', 'Go'),
      rules: [
        {
          id: 'r-001',
          name: 'lock',
          targetProperty: 'enabled',
          pvs: [{ name: 'DEV:BUSY', trigger: true }],
          conditions: [{ expression: '{0} == 1', value: false }],
          default: true,
        },
      ],
    };
    render(
      <PVServiceProvider service={service}>
        <FormulaSubscriberContext.Provider value={stub}>
          <ScreenRenderer screen={doc([node])} />
        </FormulaSubscriberContext.Provider>
      </PVServiceProvider>
    );
    stub.push(0); // the first arm: enabled false
    expect(wrapperOf('b').style.opacity).toBe('0.4');
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(put).not.toHaveBeenCalledWith('loc://target', 7);
    stub.push(-1); // no arm: the default, enabled
    expect(wrapperOf('b').style.opacity).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('loc://target', 7));
  });
});

describe('a disabled widget that shows a value', () => {
  const VALUE_TYPES = [
    'pv-text-input',
    'pv-spinbox',
    'pv-enum-combobox',
    'pv-slider',
    'pv-radio-group',
    'pv-checkbox',
    'pv-toggle',
    'pv-label',
    'pv-led',
  ];

  it.each(VALUE_TYPES)('%s is drawn read-only at full opacity, not faded', (type) => {
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer
          screen={doc([
            {
              id: 'w',
              type,
              props: { pv: 'loc://v', enabled: false },
              geometry: { x: 10, y: 10, width: 100, height: 30 },
            } as WidgetNode,
          ])}
        />
      </PVServiceProvider>
    );
    expect(wrapperOf('w').getAttribute('aria-disabled')).toBe('true');
    expect(wrapperOf('w').style.opacity).toBe('1');
  });

  it.each(['pv-button', 'related-display-button', 'shell-command-button'])(
    '%s, a button, keeps the disabled fade',
    (type) => {
      render(
        <PVServiceProvider service={service}>
          <ScreenRenderer
            screen={doc([
              {
                id: 'w',
                type,
                props: { pv: 'loc://v', label: 'Go', enabled: false },
                geometry: { x: 10, y: 10, width: 100, height: 30 },
              } as WidgetNode,
            ])}
          />
        </PVServiceProvider>
      );
      expect(wrapperOf('w').style.opacity).toBe('0.4');
    }
  );

  it('a field under a disabled group is not faded either', () => {
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer
          screen={doc([
            {
              id: 'g',
              type: 'group',
              props: { enabled: false },
              geometry: { x: 0, y: 0, width: 300, height: 200 },
              children: [
                {
                  id: 'w',
                  type: 'pv-text-input',
                  props: { pv: 'loc://v' },
                  geometry: { x: 10, y: 10, width: 100, height: 30 },
                },
              ],
            } as WidgetNode,
          ])}
        />
      </PVServiceProvider>
    );
    expect(wrapperOf('g').style.opacity).toBe('1');
    expect(wrapperOf('w').style.opacity).toBe('1');
    expect(document.querySelector('[data-node-id="w"] input')?.getAttribute('aria-disabled')).toBe(
      'true'
    );
  });
});

describe('enabled written as text', () => {
  it.each([
    ['false', { enabled: 'false' }, {}],
    ['No with spaces', { enabled: ' No ' }, {}],
    ['0', { enabled: '0' }, {}],
    ['a macro set to no', { enabled: '${EN}' }, { EN: 'no' }],
    ['a macro left unset', { enabled: '${EN}' }, {}],
  ])('`enabled` %s runs nothing and is inert', (_name, extra, macros) => {
    const put = vi.spyOn(service, 'put');
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer
          screen={doc([button('b', 'Go', extra as Record<string, PropertyValue>)])}
          macros={macros}
        />
      </PVServiceProvider>
    );
    const btn = screen.getByRole('button', { name: 'Go' });
    fireEvent.click(btn);
    expect(put).not.toHaveBeenCalled();
    expect(btn.getAttribute('aria-disabled')).toBe('true');
  });

  it('a macro set to yes leaves the node enabled', async () => {
    const put = vi.spyOn(service, 'put');
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer
          screen={doc([button('b', 'Go', { enabled: '${EN}' })])}
          macros={{ EN: 'yes' }}
        />
      </PVServiceProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('loc://target', 7));
  });

  it.each([
    ['no', true],
    ['NO', true],
    ['0', true],
    ['true', false],
  ])('a rule output %j on a node with `enabled: true` disables: %s', (value, disabled) => {
    const stub = new StubSubscriber();
    const node: WidgetNode = {
      ...button('b', 'Go', { enabled: true }),
      rules: [
        {
          id: 'r-001',
          name: 'lock',
          targetProperty: 'enabled',
          pvs: [{ name: 'DEV:BUSY', trigger: true }],
          conditions: [{ expression: '{0} == 1', value }],
          default: true,
        },
      ],
    };
    render(
      <PVServiceProvider service={service}>
        <FormulaSubscriberContext.Provider value={stub}>
          <ScreenRenderer screen={doc([node])} />
        </FormulaSubscriberContext.Provider>
      </PVServiceProvider>
    );
    stub.push(0);
    expect(wrapperOf('b').style.opacity).toBe(disabled ? '0.4' : '1');
  });
});

describe('a disabled ancestor', () => {
  function group(id: string, children: WidgetNode[], extra: Record<string, PropertyValue> = {}) {
    return {
      id,
      type: 'group',
      props: { ...extra },
      geometry: { x: 0, y: 0, width: 300, height: 200 },
      children,
    } as WidgetNode;
  }

  it('a disabled group disables every node under it, one that enables itself too', async () => {
    const put = vi.spyOn(service, 'put');
    const inner = group('inner', [button('b2', 'Deep', { enabled: true })]);
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer
          screen={doc([group('g', [button('b1', 'Go'), inner], { enabled: false })])}
        />
      </PVServiceProvider>
    );
    for (const name of ['Go', 'Deep']) {
      const btn = screen.getByRole('button', { name });
      fireEvent.click(btn);
      expect(btn.getAttribute('aria-disabled')).toBe('true');
    }
    await new Promise((r) => setTimeout(r, 0));
    expect(put).not.toHaveBeenCalled();
    // Each button under the group is drawn faded, once; the groups are not.
    expect(wrapperOf('g').style.opacity).toBe('1');
    expect(wrapperOf('inner').style.opacity).toBe('1');
    expect(wrapperOf('b1').style.opacity).toBe('0.4');
    expect(wrapperOf('b2').style.opacity).toBe('0.4');
  });

  it('a group a rule disables disables the nodes under it', async () => {
    const put = vi.spyOn(service, 'put');
    const stub = new StubSubscriber();
    const g: WidgetNode = {
      ...group('g', [button('b1', 'Go')]),
      rules: [
        {
          id: 'r-001',
          name: 'lock',
          targetProperty: 'enabled',
          pvs: [{ name: 'DEV:BUSY', trigger: true }],
          conditions: [{ expression: '{0} == 1', value: false }],
          default: true,
        },
      ],
    };
    render(
      <PVServiceProvider service={service}>
        <FormulaSubscriberContext.Provider value={stub}>
          <ScreenRenderer screen={doc([g])} />
        </FormulaSubscriberContext.Provider>
      </PVServiceProvider>
    );
    stub.push(0);
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    await new Promise((r) => setTimeout(r, 0));
    expect(put).not.toHaveBeenCalled();
    stub.push(-1);
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('loc://target', 7));
  });

  it('a disabled embedded display disables the screen it shows', async () => {
    const put = vi.spyOn(service, 'put');
    const embedded: WidgetNode = {
      id: 'e',
      type: 'embedded-display',
      props: { file: 'panel.screen.json', enabled: false },
      geometry: { x: 0, y: 0, width: 300, height: 200 },
    };
    const resolveScreen = vi.fn(() => Promise.resolve(doc([button('inner', 'Inside')])));
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer screen={doc([embedded])} resolveScreen={resolveScreen} />
      </PVServiceProvider>
    );
    const btn = await screen.findByRole('button', { name: 'Inside' });
    fireEvent.click(btn);
    await new Promise((r) => setTimeout(r, 0));
    expect(put).not.toHaveBeenCalled();
    expect(btn.getAttribute('aria-disabled')).toBe('true');
  });
});

describe('a press on a disabled widget', () => {
  // Any kind of control a screen can disable, beside a live entry that had
  // the keyboard: the press takes the keyboard from the entry and gives it to
  // nothing, so typing and Enter afterwards reach no field.
  const DISABLED_TYPES = [
    'pv-text-input',
    'pv-spinbox',
    'pv-enum-combobox',
    'pv-slider',
    'pv-radio-group',
    'pv-checkbox',
    'pv-toggle',
    'pv-scrollbar',
    'pv-button',
  ];

  it.each(DISABLED_TYPES)('on %s takes the keyboard from the field that had it', (type) => {
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer
          screen={doc([
            {
              id: 'live',
              type: 'pv-text-input',
              props: { pv: 'loc://live' },
              geometry: { x: 10, y: 10, width: 100, height: 30 },
            },
            {
              id: 'w',
              type,
              props: { pv: 'loc://v', label: 'Go', customItems: ['a', 'b'], enabled: false },
              geometry: { x: 150, y: 10, width: 100, height: 30 },
            } as WidgetNode,
          ])}
        />
      </PVServiceProvider>
    );
    const live = document.querySelector<HTMLInputElement>('[data-node-id="live"] input')!;
    live.focus();
    expect(document.activeElement).toBe(live);
    // The press lands on the innermost element of the disabled widget.
    let target: Element = wrapperOf('w');
    while (target.firstElementChild !== null) target = target.firstElementChild;
    const went = fireEvent.mouseDown(target);
    // Its default, which would focus the widget, is not taken.
    expect(went).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });

  it('on a live widget keeps its default: the browser moves the focus', () => {
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer
          screen={doc([
            {
              id: 'w',
              type: 'pv-text-input',
              props: { pv: 'loc://v' },
              geometry: { x: 10, y: 10, width: 100, height: 30 },
            },
          ])}
        />
      </PVServiceProvider>
    );
    expect(fireEvent.mouseDown(document.querySelector('[data-node-id="w"] input')!)).toBe(true);
  });
});

describe('the reason a disabled node gives', () => {
  const REASON = 'Read-only: caQtDM writes within user limits the Screen IR cannot state';

  function renderDisabled(type: string, props: Record<string, PropertyValue>) {
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer
          screen={doc([
            {
              id: 'w',
              type,
              props: { pv: 'loc://v', label: 'Go', enabled: false, ...props },
              geometry: { x: 10, y: 10, width: 100, height: 30 },
            } as WidgetNode,
          ])}
        />
      </PVServiceProvider>
    );
  }

  /** Every hover (`title`) and accessible description (`aria-describedby`) under the node. */
  function reasons(): string[] {
    const node = wrapperOf('w');
    const all = [node, ...node.querySelectorAll<HTMLElement>('*')];
    const out = new Set<string>();
    for (const el of all) {
      const title = el.getAttribute('title');
      if (title !== null) out.add(title);
      const described = el.getAttribute('aria-describedby');
      for (const id of described?.split(/\s+/) ?? []) {
        const text = document.getElementById(id)?.textContent;
        if (text) out.add(text);
      }
    }
    return [...out];
  }

  it.each(['pv-text-input', 'pv-spinbox', 'pv-radio-group', 'pv-slider', 'pv-button'])(
    '%s with a hoverLabel: the label is its one reason, hover and description alike',
    (type) => {
      renderDisabled(type, { hoverLabel: REASON, hoverLabelAlways: true });
      expect(reasons()).toEqual([REASON]);
    }
  );

  it('without a hoverLabel it says it is disabled on this screen', () => {
    renderDisabled('pv-text-input', {});
    expect(reasons()).toEqual([DISABLED_REASON]);
  });
});
