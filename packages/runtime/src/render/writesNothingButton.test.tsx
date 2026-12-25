// One rule for a control that looks operable and whose gesture does nothing
// at all here: it is inert with a hover reason and drawn as a control its
// screen disables, whatever the screen's source; only the drawing is the
// source's (ND-105: the read-only frame on a caQtDM button, kept unfaded; the
// faded look elsewhere).
// - A message button whose press writes nothing (ND-5: message text on a
//   numeric channel, CameraExpert w-030; no message, writers-write-modes
//   w-014). caQtDM writes the text's integer reading (ND-5).
// - A push button with no channel and no page to switch (wmsignal
//   w-007..w-009): caQtDM drives only Designer signals with it.
// - A table whose writes are blocked (ND-11; the soft, bsread and modbus
//   tables): framed; a lost one carries the lost cue alone.
// - A control on one bit that would write nothing: its `bit` is no bit, the
//   channel holds text or no 32-bit word, or the number is no state of it.
// - A caQtDM choice whose channel has no states (camera w-007, tests w-448):
//   one blank button, which offers nothing to choose.
// A control whose gesture still does something stays live: a page sender
// (it switches its page), a check box with no channel (it steps its mark).

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';

beforeAll(() => registerBuiltinWidgets());
afterEach(cleanup);

/** Serves every channel connected, a number, as a numeric channel; `LOST:*` never connects. */
class Served implements PVService {
  readonly isConnected = true;
  private readonly data: PVData = {
    ...DISCONNECTED_PV,
    connected: true,
    value: 0,
    valueKind: 'scalar',
  } as PVData;
  /** Every channel a write was sent to. */
  readonly puts: string[] = [];
  subscribe(pv: string, listener: PVListener): () => void {
    listener(pv.startsWith('LOST:') ? DISCONNECTED_PV : this.data);
    return () => {};
  }
  put(pv: string): void {
    this.puts.push(pv);
  }
  getSnapshot(): PVData {
    return this.data;
  }
  connect(): void {}
  disconnect(): void {}
}

const PRESS = 'Writes nothing: a press has no value its channel takes';
const NO_STATES = 'The channel has no states to choose';
const DRIVES = 'Drives nothing here: no channel';

function draw(
  source: string,
  extra: Record<string, unknown>,
  type = 'pv-button',
  base: Record<string, unknown> = { pv: 'M', label: 'Clear Buffer', buttonType: 'push' },
  service: Served = new Served()
): HTMLElement {
  const screen: ScreenJSON = {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 's',
    metadata: { title: 't', source: { type: source }, size: { width: 300, height: 200 } },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 300, height: 200 },
      children: [
        {
          id: 'b',
          type,
          props: { ...base, ...extra },
          geometry: { x: 10, y: 10, width: 100, height: 30 },
        } as WidgetNode,
      ],
    },
  };
  const { container } = render(
    <PVServiceProvider service={service}>
      <ScreenRenderer screen={screen} />
    </PVServiceProvider>
  );
  return container.querySelector<HTMLElement>('[data-node-id="b"]')!;
}

const frame = (node: HTMLElement) => node.querySelector(':scope > [data-canopy-read-only]');

/** The node's inert state as the host sets it: aria-disabled and the hover reason. */
const inert = (node: HTMLElement) => ({
  aria: node.getAttribute('aria-disabled'),
  title: node.getAttribute('title'),
});

// caQtDM fills a caChoice's buttons from an enum channel only and starts with
// one empty label (cachoice.cpp:56-64, 88). A click writes the clicked label
// with only the access check (caqtdm_lib.cpp:7226-7249), on a channel that is
// connected: the plugin writes nothing to one that never connects
// (epics3_plugin.cpp:119), as a channel with no record never does.
describe('a caQtDM choice whose channel has no states', () => {
  const CHOICE = { pv: 'M', variant: 'buttons', choiceLook: 'qt' };

  it('connected: framed read-only, inert with the reason; a press writes nothing', () => {
    const served = new Served();
    const node = draw('caqtdm-converter', {}, 'pv-radio-group', CHOICE, served);
    expect(frame(node)).not.toBeNull();
    expect(inert(node)).toEqual({ aria: 'true', title: NO_STATES });
    fireEvent.click(node.querySelector('button[role="radio"]')!);
    expect(served.puts).toEqual([]);
  });

  it('lost: the lost cue alone, as any lost control', () => {
    const node = draw('caqtdm-converter', {}, 'pv-radio-group', { ...CHOICE, pv: 'LOST:M' });
    expect(frame(node)).toBeNull();
    expect(node.querySelector(':scope > [data-canopy-link-cue]')).not.toBeNull();
  });
});

describe('a caQtDM button whose press writes nothing', () => {
  it('message text on a numeric channel (ND-5): framed read-only, inert with the reason', () => {
    const node = draw('caqtdm-converter', { pressValue: 'CLEAR' });
    expect(frame(node)).not.toBeNull();
    expect(inert(node)).toEqual({ aria: 'true', title: PRESS });
    expect(node.querySelector('button')!.getAttribute('aria-disabled')).toBe('true');
  });

  it('no message (writesOnPress false, no release value): the same', () => {
    const node = draw('caqtdm-converter', { writesOnPress: false });
    expect(frame(node)).not.toBeNull();
    expect(inert(node)).toEqual({ aria: 'true', title: PRESS });
  });

  it('a press value its channel takes: no frame, live', () => {
    const node = draw('caqtdm-converter', { pressValue: '1' });
    expect(frame(node)).toBeNull();
    expect(inert(node).aria).toBeNull();
  });

  it('a page sender: no frame, its press still switches the page', () => {
    expect(
      frame(
        draw('caqtdm-converter', { pressValue: 'CLEAR', selectsPage: { target: 'x', page: 0 } })
      )
    ).toBeNull();
  });
});

describe('a toggle whose separate readback is not connected', () => {
  const UNKNOWN = 'The current state is not known, so it cannot be switched';
  const toggle = { pv: 'M', readbackPV: 'LOST:R', label: 'Valve', buttonType: 'toggle' };

  it('caQtDM: the lost cue alone, inert with the reason; a click writes nothing', () => {
    const served = new Served();
    const node = draw('caqtdm-converter', {}, 'pv-button', toggle, served);
    expect(frame(node)).toBeNull();
    expect(node.querySelector(':scope > [data-canopy-link-cue]')).not.toBeNull();
    expect(inert(node)).toEqual({ aria: 'true', title: UNKNOWN });
    fireEvent.click(node.querySelector('button')!);
    expect(served.puts).toEqual([]);
  });

  it('Phoebus: inert with the reason, faded as a disabled Phoebus button', () => {
    const node = draw('bob-converter', {}, 'pv-button', toggle);
    expect(inert(node)).toEqual({ aria: 'true', title: UNKNOWN });
    expect(node.style.opacity).toBe('0.4');
  });

  it('its own channel lost too: the lost cue alone', () => {
    const node = draw('caqtdm-converter', {}, 'pv-button', { ...toggle, pv: 'LOST:M' });
    expect(frame(node)).toBeNull();
    expect(node.querySelector(':scope > [data-canopy-link-cue]')).not.toBeNull();
  });

  it('a connected readback: no frame, live', () => {
    const node = draw('caqtdm-converter', {}, 'pv-button', { ...toggle, readbackPV: 'R' });
    expect(frame(node)).toBeNull();
    expect(inert(node).aria).toBeNull();
  });
});

describe('a push button with no channel and no page to switch', () => {
  const plain = { label: 'Standard', buttonType: 'push', writesOnPress: false };

  it('caQtDM (wmsignal w-007): framed read-only, inert with the reason', () => {
    const node = draw('caqtdm-converter', {}, 'pv-button', plain);
    expect(frame(node)).not.toBeNull();
    expect(inert(node)).toEqual({ aria: 'true', title: DRIVES });
  });

  it('EDM: inert with the reason, drawn faded as a disabled EDM button, no frame', () => {
    const node = draw('edl-converter', {}, 'pv-button', plain);
    expect(frame(node)).toBeNull();
    expect(inert(node)).toEqual({ aria: 'true', title: DRIVES });
    expect(node.style.opacity).toBe('0.4');
  });

  it('a page sender with no channel: live, it switches its page', () => {
    const node = draw(
      'caqtdm-converter',
      { selectsPage: { target: 'x', page: 0 } },
      'pv-button',
      plain
    );
    expect(frame(node)).toBeNull();
    expect(inert(node).aria).toBeNull();
  });
});

describe('an ND-5 button of another source', () => {
  it('Phoebus: inert with the reason, faded as a disabled Phoebus button', () => {
    const node = draw('bob-converter', { pressValue: 'CLEAR' });
    expect(frame(node)).toBeNull();
    expect(inert(node)).toEqual({ aria: 'true', title: PRESS });
    expect(node.style.opacity).toBe('0.4');
  });
});

describe('a table whose writes are blocked', () => {
  const table = (pv: string) => ({ pv, writesBlockedReason: 'Writes blocked: a soft table' });

  it('framed read-only (multisoftpv w-020)', () => {
    expect(frame(draw('caqtdm-converter', {}, 'waveform-table', table('W')))).not.toBeNull();
  });

  it('lost: the lost cue alone, no frame', () => {
    expect(frame(draw('caqtdm-converter', {}, 'waveform-table', table('LOST:W')))).toBeNull();
  });

  it('a table whose writes are not blocked: no frame', () => {
    expect(frame(draw('caqtdm-converter', {}, 'waveform-table', { pv: 'W' }))).toBeNull();
  });
});

describe('a three-state box whose value its channel does not take', () => {
  const REFUSED = 'Toggle value is not written on this channel';
  /** Every channel an enum channel of two states. */
  class States extends Served {
    override subscribe(pv: string, listener: PVListener): () => void {
      return super.subscribe(pv, (d) =>
        listener({ ...d, valueKind: 'enum', enumChoices: ['Closed', 'Open'] } as PVData)
      );
    }
  }
  const box = (onValue: string, offValue: string, source = 'caqtdm-converter') => {
    const served = new States();
    const props = { pv: 'M', label: 'Valve', onValue, offValue };
    return { served, node: draw(source, {}, 'pv-checkbox', props, served) };
  };

  it('caQtDM (tests w-585): framed read-only, inert with the reason; a click writes nothing', () => {
    const { served, node } = box('RESET', 'OFF');
    expect(frame(node)).not.toBeNull();
    expect(inert(node)).toEqual({ aria: 'true', title: REFUSED });
    fireEvent.click(node.querySelector('input')!);
    expect(served.puts).toEqual([]);
  });

  it('one value of two refused is enough', () => {
    expect(frame(box('Open', 'OFF').node)).not.toBeNull();
  });

  it('both values states of the channel: no frame, live', () => {
    const { node } = box('Open', 'Closed');
    expect(frame(node)).toBeNull();
    expect(inert(node).aria).toBeNull();
  });
});

describe('a control on one bit that is refused', () => {
  const NOT_A_BIT = 'The bit this control sets is not a whole number from 0 to 31';
  const TEXT = 'Writes nothing: the channel holds text, which has no bits';
  const NO_STATE =
    'With this bit changed the value is no state of the channel, so it is not written';
  const NO_WORD = 'The current value is not known, so one bit of it cannot be set';
  /** Every channel as `data` says. */
  class Holding extends Served {
    private readonly held: Partial<PVData>;
    constructor(held: Partial<PVData>) {
      super();
      this.held = held;
    }
    override subscribe(pv: string, listener: PVListener): () => void {
      return super.subscribe(pv, (d) => listener({ ...d, ...this.held }));
    }
  }
  const CONTROLS: [string, Record<string, unknown>][] = [
    ['pv-button', { pv: 'M', buttonType: 'toggle', label: 'x' }],
    ['pv-checkbox', { pv: 'M', label: 'x' }],
    ['pv-toggle', { pv: 'M', label: 'x' }],
  ];
  const REFUSALS: [string, unknown, Partial<PVData>, string][] = [
    ['bit 40', 40, {}, NOT_A_BIT],
    ['text', 0, { valueKind: 'string', value: 'a' }, TEXT],
    ['a word over 32 bits', 0, { value: 2 ** 33 }, NO_WORD],
    ['no state', 1, { valueKind: 'enum', value: 1, enumChoices: ['Off', 'On'] }, NO_STATE],
  ];

  describe.each(CONTROLS)('%s', (type, props) => {
    it.each(REFUSALS)('%s: framed read-only, inert with the reason', (_, bit, held, title) => {
      const served = new Holding(held);
      const node = draw('caqtdm-converter', { bit }, type, props, served);
      expect(frame(node)).not.toBeNull();
      expect(inert(node)).toEqual({ aria: 'true', title });
      fireEvent.click(node.querySelector('button, input')!);
      expect(served.puts).toEqual([]);
    });

    it('a bit it can write: no frame, live', () => {
      const node = draw('caqtdm-converter', { bit: 3 }, type, props);
      expect(frame(node)).toBeNull();
      expect(inert(node).aria).toBeNull();
    });
  });

  it('a page sender with bit 40: no frame, its press still switches the page', () => {
    const node = draw('caqtdm-converter', { bit: 40, selectsPage: { target: 'x', page: 0 } });
    expect(frame(node)).toBeNull();
  });
});

describe('a check box with no channel', () => {
  it('a plain check box (tests w-821): live, no frame (it steps its mark)', () => {
    const node = draw('caqtdm-converter', {}, 'pv-checkbox', { label: 'CheckBox' });
    expect(frame(node)).toBeNull();
    expect(inert(node).aria).toBeNull();
  });

  it('with a connected channel: no frame, live', () => {
    const node = draw('caqtdm-converter', {}, 'pv-checkbox', { label: 'On', pvName: 'M' });
    expect(frame(node)).toBeNull();
    expect(inert(node).aria).toBeNull();
  });
});
