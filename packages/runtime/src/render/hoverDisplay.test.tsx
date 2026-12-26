// A node's hover display: the named screen drawn beside the pointer while the
// pointer is over the node, after its delay, following the pointer and gone
// on leave; drawn in the top screen's hover-label layer (never clipped by the
// screen root), as a screen root of its own (its mode, canvas and hostValue
// macros), taking no input.

import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import { ScreenRenderer } from './ScreenRenderer.js';
import type { ActionHost } from '../actions/ActionHostContext.js';
import { ActionHostContext } from '../actions/ActionHostContext.js';
import { setMode } from '../theme/modeStore.js';
import { placeHoverDisplay, readHoverDisplay } from './hoverDisplay.js';
import { pointerOff, pointerOn } from '../../test/pointer.js';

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
  vi.useRealTimers();
  vi.restoreAllMocks();
  setMode('light');
});

function makeHost() {
  return {
    resolveManifest: vi.fn<ActionHost['resolveManifest']>(() => '/view/x'),
    navigate: vi.fn<ActionHost['navigate']>(),
    openWindow: vi.fn<ActionHost['openWindow']>(),
    close: vi.fn<ActionHost['close']>(),
    showError: vi.fn<ActionHost['showError']>(),
  } satisfies ActionHost;
}

function wrap(children: ReactNode, host: ActionHost = makeHost()) {
  return (
    <ActionHostContext.Provider value={host}>
      <PVServiceProvider service={service}>{children}</PVServiceProvider>
    </ActionHostContext.Provider>
  );
}

/** A hosting screen with one node carrying `hoverDisplay`. */
function hosting(
  hoverDisplay: PropertyValue,
  options: {
    macros?: ScreenJSON['macros'];
    sourceFile?: string;
    node?: Partial<WidgetNode>;
    size?: { width: number; height: number };
  } = {}
): ScreenJSON {
  const size = options.size ?? { width: 400, height: 300 };
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'host',
    metadata: {
      title: 'host',
      source:
        options.sourceFile === undefined
          ? { type: 'hand-authored' }
          : { type: 'caqtdm-converter', sourceFile: options.sourceFile },
      size,
    },
    macros: options.macros ?? [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, ...size },
      children: [
        {
          id: 'n',
          type: 'text-label',
          props: { text: 'hover me', hoverDisplay },
          geometry: { x: 10, y: 10, width: 80, height: 20 },
          ...options.node,
        },
      ],
    },
  };
}

/** A popup screen showing `text`. */
function popup(
  text: string,
  options: {
    colorMode?: 'light';
    source?: string;
    sourceFile?: string;
    macros?: ScreenJSON['macros'];
    children?: WidgetNode[];
  } = {}
): ScreenJSON {
  const type = options.source ?? 'hand-authored';
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'popup',
    metadata: {
      title: 'popup',
      source:
        options.sourceFile === undefined ? { type } : { type, sourceFile: options.sourceFile },
      size: { width: 200, height: 100 },
      ...(options.colorMode ? { colorMode: options.colorMode } : {}),
    },
    macros: options.macros ?? [],
    root: {
      id: 'p-root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 200, height: 100 },
      children: [
        {
          id: 'p-text',
          type: 'text-label',
          props: { text },
          geometry: { x: 0, y: 0, width: 200, height: 20 },
        },
        ...(options.children ?? []),
      ],
    },
  };
}

function wrapper(): HTMLElement {
  const el = document.querySelector('[data-node-id="n"]');
  if (!(el instanceof HTMLElement)) throw new Error('no node wrapper');
  return el;
}

function display(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-canopy-hover-display]');
}

/** Lets the screen load resolve. */
async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}

describe('readHoverDisplay', () => {
  it('reads file, macros and delay; none without a file', () => {
    expect(readHoverDisplay({ hoverDisplay: { file: 'a.json', delayMs: 300 } })).toEqual({
      file: 'a.json',
      delayMs: 300,
    });
    expect(readHoverDisplay({ hoverDisplay: { file: 'a.json', macros: { M: 'x' } } })).toEqual({
      file: 'a.json',
      macros: { M: 'x' },
      delayMs: 0,
    });
    expect(readHoverDisplay({ hoverDisplay: { file: '' } })).toBeNull();
    expect(readHoverDisplay({})).toBeNull();
  });
});

describe('placeHoverDisplay', () => {
  const viewport = { width: 1000, height: 800 };
  const layer = { left: 0, top: 0, zoom: 1 };
  it('goes below and right of the pointer', () => {
    expect(
      placeHoverDisplay({ x: 100, y: 100 }, { width: 200, height: 100 }, viewport, layer)
    ).toEqual({ left: 112, top: 112 });
  });
  it('flips left and up at the viewport edges', () => {
    expect(
      placeHoverDisplay({ x: 950, y: 780 }, { width: 200, height: 100 }, viewport, layer)
    ).toEqual({ left: 738, top: 668 });
  });
});

describe('hover display', () => {
  it('opens at once without a delay, beside the pointer, in the hover-label layer', async () => {
    const resolveScreen = vi.fn().mockResolvedValue(popup('popup text'));
    render(
      wrap(<ScreenRenderer screen={hosting({ file: 'pop.json' })} resolveScreen={resolveScreen} />)
    );
    expect(display()).toBeNull();
    pointerOn(wrapper());
    await settle();
    expect(resolveScreen).toHaveBeenCalledWith('pop.json');
    const shown = display();
    expect(shown).not.toBeNull();
    expect(shown!.closest('[data-canopy-hover-labels]')).not.toBeNull();
    expect(shown!.closest('[data-testid="screen-root"]')).toBeNull();
    expect(screen.getByText('popup text')).toBeTruthy();
  });

  it('opens a node that takes the pointer from its own enter', async () => {
    const resolveScreen = vi.fn().mockResolvedValue(popup('popup text'));
    const doc = hosting(
      { file: 'pop.json' },
      {
        node: {
          type: 'regular-button',
          props: {
            label: 'Go',
            actions: [{ type: 'write_pv', pvName: 'X:A', value: 1 }],
            hoverDisplay: { file: 'pop.json' },
          },
        },
      }
    );
    render(wrap(<ScreenRenderer screen={doc} resolveScreen={resolveScreen} />));
    fireEvent.mouseEnter(wrapper());
    await settle();
    expect(screen.getByText('popup text')).toBeTruthy();
    fireEvent.mouseLeave(wrapper());
    expect(display()).toBeNull();
  });

  it('opens after delayMs; leaving before the delay opens nothing', async () => {
    vi.useFakeTimers();
    const resolveScreen = vi.fn().mockResolvedValue(popup('popup text'));
    render(
      wrap(
        <ScreenRenderer
          screen={hosting({ file: 'pop.json', delayMs: 500 })}
          resolveScreen={resolveScreen}
        />
      )
    );
    pointerOn(wrapper());
    act(() => vi.advanceTimersByTime(300));
    pointerOff(wrapper());
    act(() => vi.advanceTimersByTime(1000));
    await settle();
    expect(display()).toBeNull();

    pointerOn(wrapper());
    act(() => vi.advanceTimersByTime(499));
    await settle();
    expect(display()).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    await settle();
    expect(display()).not.toBeNull();
  });

  it('follows the pointer and goes away on leave', async () => {
    const resolveScreen = vi.fn().mockResolvedValue(popup('popup text'));
    render(
      wrap(<ScreenRenderer screen={hosting({ file: 'pop.json' })} resolveScreen={resolveScreen} />)
    );
    pointerOn(wrapper());
    await settle();
    act(() => {
      fireEvent.mouseMove(document.body, { clientX: 300, clientY: 200 });
    });
    expect(display()!.style.left).toBe('312px');
    expect(display()!.style.top).toBe('212px');
    act(() => {
      fireEvent.mouseMove(document.body, { clientX: 340, clientY: 250 });
    });
    expect(display()!.style.left).toBe('352px');
    expect(display()!.style.top).toBe('262px');
    pointerOff(wrapper());
    expect(display()).toBeNull();
  });

  it('flips at the viewport edge for a widget at the bottom-right of the screen, unclipped', async () => {
    const resolveScreen = vi.fn().mockResolvedValue(popup('popup text'));
    const size = { width: window.innerWidth, height: window.innerHeight };
    const doc = hosting(
      { file: 'pop.json' },
      {
        size,
        node: { geometry: { x: size.width - 40, y: size.height - 20, width: 40, height: 20 } },
      }
    );
    render(wrap(<ScreenRenderer screen={doc} resolveScreen={resolveScreen} />));
    expect(screen.getByTestId('screen-root').style.overflow).toBe('hidden');
    pointerOn(wrapper());
    await settle();
    act(() => {
      fireEvent.mouseMove(document.body, { clientX: size.width - 10, clientY: size.height - 5 });
    });
    const shown = display()!;
    expect(shown.style.left).toBe(`${size.width - 10 - 12 - 200}px`);
    expect(shown.style.top).toBe(`${size.height - 5 - 12 - 100}px`);
    expect(shown.closest('[data-testid="screen-root"]')).toBeNull();
    expect(shown.closest('[data-canopy-hover-labels]')).not.toBeNull();
  });

  it('shows nothing for a missing screen and says so once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const resolveScreen = vi.fn().mockRejectedValue(new Error('404'));
    render(
      wrap(
        <ScreenRenderer screen={hosting({ file: 'missing.json' })} resolveScreen={resolveScreen} />
      )
    );
    pointerOn(wrapper());
    await settle();
    expect(display()).toBeNull();
    pointerOff(wrapper());
    pointerOn(wrapper());
    await settle();
    expect(display()).toBeNull();
    const ours = warn.mock.calls.filter((c) => String(c[0]).includes('missing.json'));
    expect(ours).toHaveLength(1);
  });

  it("expands its file and macros with the hosting screen's macros", async () => {
    const resolveScreen = vi.fn().mockResolvedValue(popup('value $(M)'));
    const doc = hosting(
      { file: '${F}.json', macros: { M: '${P}-x' } },
      {
        macros: [
          { name: 'P', default: 'TOP' },
          { name: 'F', default: 'pop' },
        ],
      }
    );
    render(wrap(<ScreenRenderer screen={doc} resolveScreen={resolveScreen} />));
    pointerOn(wrapper());
    await settle();
    expect(resolveScreen).toHaveBeenCalledWith('pop.json');
    expect(screen.getByText('value TOP-x')).toBeTruthy();
  });

  it('is a light screen root with the caQtDM canvas under the dark viewer theme', async () => {
    setMode('dark');
    const resolveScreen = vi
      .fn()
      .mockResolvedValue(popup('popup text', { colorMode: 'light', source: 'caqtdm-converter' }));
    render(
      wrap(<ScreenRenderer screen={hosting({ file: 'pop.json' })} resolveScreen={resolveScreen} />)
    );
    pointerOn(wrapper());
    await settle();
    const root = screen.getByTestId('hover-display-screen');
    expect(root.className).toContain('canopy-screen');
    expect(root.dataset.theme).toBe('light');
    expect(root.style.backgroundColor).toBe('rgb(239, 239, 239)');
    expect(screen.getByTestId('screen-root').dataset.theme).toBe('dark');
  });

  it("follows the viewer's mode when its screen states none", async () => {
    setMode('dark');
    const resolveScreen = vi.fn().mockResolvedValue(popup('popup text'));
    render(
      wrap(<ScreenRenderer screen={hosting({ file: 'pop.json' })} resolveScreen={resolveScreen} />)
    );
    pointerOn(wrapper());
    await settle();
    const root = screen.getByTestId('hover-display-screen');
    expect(root.dataset.theme).toBe('dark');
    expect(root.style.backgroundColor).toBe('');
  });

  it('takes no input, and an action inside it does nothing', async () => {
    const host = makeHost();
    const resolveScreen = vi.fn().mockResolvedValue(
      popup('popup text', {
        children: [
          {
            id: 'p-go',
            type: 'regular-button',
            props: {
              label: 'Open',
              actions: [{ type: 'open_display', file: 'd', target: 'tab' }],
            },
            geometry: { x: 0, y: 40, width: 100, height: 30 },
          },
        ],
      })
    );
    render(
      wrap(
        <ScreenRenderer screen={hosting({ file: 'pop.json' })} resolveScreen={resolveScreen} />,
        host
      )
    );
    pointerOn(wrapper());
    await settle();
    const shown = display()!;
    expect(shown.hasAttribute('inert')).toBe(true);
    expect(shown.style.pointerEvents).toBe('none');
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    await settle();
    expect(host.openWindow).not.toHaveBeenCalled();
    expect(host.navigate).not.toHaveBeenCalled();
    expect(host.resolveManifest).not.toHaveBeenCalled();
    expect(host.showError).not.toHaveBeenCalled();
  });

  it('takes its own hostValue file macros and open time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 0, 5, 9, 0, 0));
    const declared: ScreenJSON['macros'] = [
      { name: 'UIFILENAME', hostValue: 'file-name', default: '' },
      { name: 'STARTTIME', hostValue: 'start-time', default: '' },
    ];
    const resolveScreen = vi.fn().mockResolvedValue(
      popup('$(UIFILENAME) at $(STARTTIME)', {
        source: 'caqtdm-converter',
        sourceFile: 'pop/popup.ui',
        macros: declared,
      })
    );
    const doc = hosting({ file: 'pop.json' }, { sourceFile: 'main/host.ui', macros: declared });
    render(wrap(<ScreenRenderer screen={doc} resolveScreen={resolveScreen} />));
    vi.setSystemTime(new Date(2026, 0, 5, 9, 30, 15));
    pointerOn(wrapper());
    await settle();
    expect(screen.getByText('popup.ui at 09:30:15')).toBeTruthy();
    pointerOff(wrapper());
    vi.setSystemTime(new Date(2026, 0, 5, 9, 45, 0));
    pointerOn(wrapper());
    await settle();
    expect(screen.getByText('popup.ui at 09:45:00')).toBeTruthy();
  });
});
