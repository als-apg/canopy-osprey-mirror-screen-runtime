// Actions offered in the right-click menu (`props.actionsOn: 'menu'`): a
// click runs none of them, each is a row at the top of the node's menu, and a
// picked row runs through the same write gate and confirmation as a click.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { WriteGate, registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { WriteGateService, WriteRequest } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';
import { ActionHostContext } from '../actions/ActionHostContext.js';
import type { ActionHost } from '../actions/ActionHostContext.js';
import { HOVER_DETAILS_LABEL, HoverDetailsContext } from './hoverDetails.js';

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

const HOST: ActionHost = {
  resolveManifest: () => null,
  navigate: () => {},
  openWindow: () => {},
  close: () => {},
  showError: () => {},
};

function wrap(children: ReactNode) {
  return (
    <PVServiceProvider service={service}>
      <ActionHostContext.Provider value={HOST}>
        <HoverDetailsContext.Provider value={{ shown: true, setShown: () => {} }}>
          {children}
        </HoverDetailsContext.Provider>
      </ActionHostContext.Provider>
    </PVServiceProvider>
  );
}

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
      id: 'top-root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 400, height: 300 },
      children,
    },
  };
}

const ACTIONS = [
  { type: 'write_pv', pvName: 'X:MODE', value: 1, description: 'Local' },
  { type: 'write_pv', pvName: 'X:MODE', value: 2, description: 'Remote' },
];

function node(id: string, type: string, props: Record<string, unknown>): WidgetNode {
  return {
    id,
    type,
    props: { actions: ACTIONS, actionsOn: 'menu', ...props } as Record<string, PropertyValue>,
    geometry: { x: 10, y: 10, width: 100, height: 30 },
  };
}

const wrapper = (id: string) => document.querySelector(`[data-node-id="${id}"]`) as HTMLElement;
const rows = () => screen.getAllByRole('menuitem');

/** A gate that records each run's writes and options. */
function recordingGate() {
  const runs: { writes: WriteRequest[]; options: unknown }[] = [];
  const gate: WriteGateService = {
    confirmWrites: () => false,
    run: async (writes, ...rest) => {
      runs.push({ writes: [...writes], options: rest[0] });
      return writes.map(() => ({
        outcome: 'confirmed' as const,
        row: 'confirmed' as const,
        code: null,
        status: null,
        detail: 'written',
        coalesced: false,
      }));
    },
  };
  return { runs, gate };
}

describe("props.actionsOn: 'menu'", () => {
  it('a click runs nothing', async () => {
    const put = vi.spyOn(service, 'put');
    render(wrap(<ScreenRenderer screen={doc([node('ro', 'pv-label', { pv: 'X:VAL' })])} />));

    fireEvent.click(wrapper('ro'));

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(put).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(wrapper('ro').style.cursor).not.toBe('pointer');
  });

  it('puts the actions first in the PV menu; a pick runs only it, through the gate', async () => {
    const { runs, gate } = recordingGate();
    render(
      wrap(
        <WriteGate.Provider value={gate}>
          <ScreenRenderer screen={doc([node('ro', 'pv-label', { pv: 'X:VAL' })])} />
        </WriteGate.Provider>
      )
    );

    expect(fireEvent.contextMenu(wrapper('ro'))).toBe(false);
    expect(screen.getByTestId('canopy-pv-menu')).toBeTruthy();
    expect(rows()[0]!.textContent).toBe('Local');
    expect(rows()[1]!.textContent).toBe('Remote');
    expect(rows()[2]!.textContent).toBe('Copy PV name');

    fireEvent.click(rows()[1]!);

    await waitFor(() => expect(runs).toHaveLength(1));
    expect(runs[0]!.writes).toEqual([{ pv: 'X:MODE', value: 2 }]);
  });

  it('a pick asks for the confirmation the node asks for, as a click does', async () => {
    const { runs, gate } = recordingGate();
    render(
      wrap(
        <WriteGate.Provider value={gate}>
          <ScreenRenderer
            screen={doc([node('ro', 'pv-label', { pv: 'X:VAL', confirmWrites: true })])}
          />
        </WriteGate.Provider>
      )
    );

    fireEvent.contextMenu(wrapper('ro'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Local' }));

    await waitFor(() => expect(runs).toHaveLength(1));
    expect(runs[0]!.options).toMatchObject({ confirm: true, dialog: { label: 'Local' } });
  });

  it('on a disabled node the rows are shown disabled and run nothing', async () => {
    const put = vi.spyOn(service, 'put');
    render(
      wrap(
        <ScreenRenderer screen={doc([node('ro', 'pv-label', { pv: 'X:VAL', enabled: false })])} />
      )
    );

    fireEvent.contextMenu(wrapper('ro'));
    const local = screen.getByRole('menuitem', { name: 'Local' }) as HTMLButtonElement;
    const remote = screen.getByRole('menuitem', { name: 'Remote' }) as HTMLButtonElement;
    expect(local.disabled).toBe(true);
    expect(remote.disabled).toBe(true);
    fireEvent.click(local);

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(put).not.toHaveBeenCalled();
  });

  it('a node with no channel opens a menu of its rows and the hover details entry', async () => {
    const put = vi.spyOn(service, 'put');
    render(wrap(<ScreenRenderer screen={doc([node('box', 'rectangle', {})])} />));

    expect(fireEvent.contextMenu(wrapper('box'))).toBe(false);
    const names = [
      ...screen.getAllByRole('menuitem'),
      ...screen.queryAllByRole('menuitemcheckbox'),
    ].map((row) => row.textContent?.replace('✓', ''));
    expect(names).toEqual(['Local', 'Remote', HOVER_DETAILS_LABEL]);

    fireEvent.click(screen.getByRole('menuitem', { name: 'Local' }));

    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0]).toEqual(['X:MODE', 1]);
  });

  it('names the window actions: Reload, Print, Maximize and Full screen', () => {
    const windowActions = [
      { type: 'reload_display' },
      { type: 'print_display' },
      { type: 'maximize_display' },
      { type: 'maximize_display', fullScreen: false },
      { type: 'maximize_display', fullScreen: true },
    ];
    render(
      wrap(
        <ScreenRenderer
          screen={doc([node('box', 'rectangle', { actions: windowActions as PropertyValue })])}
        />
      )
    );

    fireEvent.contextMenu(wrapper('box'));
    const names = screen.getAllByRole('menuitem').map((row) => row.textContent);
    expect(names).toEqual(['Reload', 'Print', 'Maximize', 'Maximize', 'Full screen']);
  });

  it('a window action with a description shows the description', () => {
    const described = [{ type: 'reload_display', description: 'Start over' }];
    render(
      wrap(
        <ScreenRenderer
          screen={doc([node('box', 'rectangle', { actions: described as PropertyValue })])}
        />
      )
    );

    fireEvent.contextMenu(wrapper('box'));
    expect(screen.getAllByRole('menuitem')[0]!.textContent).toBe('Start over');
  });

  it('with actionsOn click (the default) the click still runs the list', async () => {
    const put = vi.spyOn(service, 'put');
    const plain = node('ro', 'pv-label', { pv: 'X:VAL', actionsOn: 'click' });
    render(wrap(<ScreenRenderer screen={doc([plain])} />));

    fireEvent.click(wrapper('ro'));

    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
  });
});
