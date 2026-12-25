// A screen-local channel (loc://) that no widget has written yet has no value;
// it is not a lost channel. The screen draws no lost cue for it (a local
// channel has no link state), and the entry agrees: it keeps its own face,
// edge to edge, and shows no text. Every channel that can lose its source, a
// machine channel or a formula over ones that are lost, draws the lost look
// (the `outline` profile: an empty box outlined in the disconnected colour),
// whether the entry writes or not. A read-only frame over an unwritten local
// entry then lies on the field's own border, as on any other framed entry
// (TST-CAQTDM-MAIN w-550 against w-509), and a lost computed entry looks as
// the lost machine ones beside it (w-556 against w-548).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { RenderMode } from '../renderMode.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: false,
    value: undefined,
    displayValue: '',
    units: '',
    precision: 0,
    lowerLimit: 0,
    upperLimit: 0,
    enumChoices: undefined,
    severity: 0,
    put: () => {
      throw new Error('a write must go through the gate');
    },
  }),
}));

const { CarbonPVTextInput, CarbonPVTextDisplay } = await import('./CarbonWidgets.js');
const { RenderModeContext } = await import('../renderMode.js');

afterEach(cleanup);

function entry(pvName: string, extra: Record<string, unknown> = {}, mode: RenderMode = 'edm') {
  const { container } = render(
    <RenderModeContext.Provider value={mode}>
      <CarbonPVTextInput
        id="f"
        type="PVTextInput"
        layout={{ x: 0, y: 0, width: 86, height: 22 }}
        isSelected={false}
        isEditing={false}
        props={{ pvName, backgroundColor: '#ffffff', fieldFrame: 'box', ...extra }}
      />
    </RenderModeContext.Provider>
  );
  const box = container.querySelector<HTMLElement>('.carbon-pv-input')!;
  const input = container.querySelector('input')!;
  return { box, input };
}

function readout(pvName: string) {
  const { container } = render(
    <RenderModeContext.Provider value="edm">
      <CarbonPVTextDisplay
        id="r"
        type="PVTextDisplay"
        layout={{ x: 0, y: 0, width: 86, height: 22 }}
        isSelected={false}
        isEditing={false}
        props={{ pvName, backgroundColor: '#c0c0c0' }}
      />
    </RenderModeContext.Provider>
  );
  return container.querySelector<HTMLElement>('.carbon-pv-display')!;
}

describe('an entry whose channel has no value', () => {
  it('on a local channel: its own face, edge to edge, no lost outline, no text', () => {
    const { box, input } = entry('loc://caCalt_T1');
    expect(box.style.borderWidth).toBe('');
    expect(box.style.borderStyle).toBe('');
    expect(input.style.backgroundColor).toBe('rgb(255, 255, 255)');
    expect(input.value).toBe('');
  });

  it('on a machine channel that is not connected: the lost outline, no text', () => {
    const { box, input } = entry('DEV:LOST');
    expect(box.style.borderWidth).toBe('2px');
    expect(box.style.borderStyle).toBe('solid');
    expect(input.value).toBe('');
  });

  for (const [what, extra] of [
    ['an entry', {}],
    ['a read-only entry', { enabled: false }],
  ] as const) {
    it(`${what} on a formula whose inputs are lost: the lost outline, as on a machine channel`, () => {
      const lost = entry('formula://testVAR', extra);
      expect(lost.box.style.borderWidth).toBe('2px');
      expect(lost.box.style.borderStyle).toBe('solid');
      expect(lost.input.value).toBe('');
      const machine = entry('DEV:LOST');
      expect(lost.box.style.cssText).toBe(machine.box.style.cssText);
      expect(lost.input.style.cssText).toBe(machine.input.style.cssText);
    });
  }

  it('in the Carbon look, a lost formula shows the dashes a lost machine channel shows', () => {
    expect(entry('DEV:LOST', {}, 'carbon').input.value).toBe('---');
    expect(entry('formula://testVAR', {}, 'carbon').input.value).toBe('---');
    expect(entry('loc://caCalt_T1', {}, 'carbon').input.value).toBe('');
  });
});

describe('a readout whose channel has no value', () => {
  it('a lost formula reads as a lost machine channel; an unwritten local keeps its face', () => {
    const machine = readout('DEV:LOST').style.cssText;
    expect(machine).toContain('2px');
    expect(readout('formula://testVAR').style.cssText).toBe(machine);
    expect(readout('loc://caCalt_T1').style.borderWidth).toBe('');
  });
});
