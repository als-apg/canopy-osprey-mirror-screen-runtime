// A converted caQtDM screen writes its macros in the IR's `${NAME}`; one left
// unfilled is shown as caQtDM shows it, in the source's spelling `$(NAME)`
// (caQtDM leaves an unknown macro as written: caqtdm_lib.cpp
// handle_Macro_Constants, 4042-4068). Display only: channel names and
// resolution keep the IR spelling.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';
import { qtMacroSpelling, withQtMacroSpelling } from './qtMacroSpelling.js';

beforeAll(() => registerBuiltinWidgets());
afterEach(cleanup);

describe('qtMacroSpelling', () => {
  it('writes an unfilled reference as $(NAME)', () => {
    expect(qtMacroSpelling('A=${QUAD}')).toBe('A=$(QUAD)');
    expect(qtMacroSpelling('${A}:SOL:1 and ${B}')).toBe('$(A):SOL:1 and $(B)');
  });

  it('leaves text without a reference as it is', () => {
    const text = 'QUAD1 {x} $ 5';
    expect(qtMacroSpelling(text)).toBe(text);
  });
});

describe('withQtMacroSpelling', () => {
  it('respells the shown text and leaves channels, files and commands', () => {
    const props = {
      text: '${QUAD}',
      labelItem: '${QUAD}',
      hoverText: 'x ${QUAD}',
      names: ['${QUAD}:SOL:1'],
      curves: [{ name: '${QUAD}', y_channel: '${QUAD}:Y' }],
      actions: [{ type: 'open_display', file: '${F}.screen.json', description: '${NAME}' }],
      pv: '${QUAD}:SOL:1',
      command: 'run ${QUAD}',
    };
    const out = withQtMacroSpelling(props);
    expect(out.text).toBe('$(QUAD)');
    expect(out.labelItem).toBe('$(QUAD)');
    expect(out.hoverText).toBe('x $(QUAD)');
    expect(out.names).toEqual(['$(QUAD):SOL:1']);
    expect(out.curves).toEqual([{ name: '$(QUAD)', y_channel: '${QUAD}:Y' }]);
    expect(out.actions).toEqual([
      { type: 'open_display', file: '${F}.screen.json', description: '$(NAME)' },
    ]);
    expect(out.pv).toBe('${QUAD}:SOL:1');
    expect(out.command).toBe('run ${QUAD}');
  });

  it('returns the same object when nothing changes', () => {
    const props = { text: 'plain', pv: 'X' };
    expect(withQtMacroSpelling(props)).toBe(props);
  });
});

function draw(source: string): HTMLElement {
  const screen: ScreenJSON = {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 's',
    metadata: { title: 't', source: { type: source }, size: { width: 300, height: 100 } },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 300, height: 100 },
      children: [
        {
          id: 'l',
          type: 'text-label',
          props: { text: 'A=${QUAD}' },
          geometry: { x: 10, y: 10, width: 200, height: 20 },
        } as WidgetNode,
      ],
    },
  };
  const { container } = render(
    <PVServiceProvider service={new MockPVService()}>
      <ScreenRenderer screen={screen} />
    </PVServiceProvider>
  );
  return container.querySelector<HTMLElement>('[data-node-id="l"]')!;
}

describe('an unfilled macro on screen', () => {
  it('from caQtDM shows in the source spelling', () => {
    expect(draw('caqtdm-converter').textContent).toBe('A=$(QUAD)');
  });

  it('from another source keeps the IR spelling', () => {
    expect(draw('hand-authored').textContent).toBe('A=${QUAD}');
  });
});
