// caQtDM's caChoice look on a converted pv-radio-group (`choiceLook: 'qt'`,
// a source look):
// - with no items and no enum labels it draws one blank button, as caChoice
//   starts with one empty label and fills its list only from enum data
//   (cachoice.cpp:56-64, 88; caqtdm_lib.cpp:5709-5731);
// - in a Static colour mode (the node states its colours) the selected button
//   has a solid 1/3/1/3 px border in the border colour and the others none
//   (cachoice.cpp:153-166), on activColor, the background at value x 1.1
//   (cachoice.cpp:257, 306-308); lost, every button is white on white
//   (cachoice.cpp:374-378), not faded;
// - with fitText the label font grows as well as shrinks to its button, as
//   each EPushButton refits its font to its own size (cachoice.cpp:139-147).
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let channel: { connected: boolean; value: number | undefined; enumChoices?: string[] };

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    severity: 0,
    put: vi.fn(),
    ...channel,
  }),
}));

const { CarbonPVRadioGroup, qtActiveColor } = await import('./CarbonWidgets.js');
const Radio = CarbonPVRadioGroup as React.FC<WidgetRendererProps>;

afterEach(cleanup);

function buttons(props: Record<string, unknown>, width = 180, height = 24): HTMLElement[] {
  const { container } = render(
    <Radio
      id="r"
      type="PVRadioGroup"
      layout={{ x: 0, y: 0, width, height }}
      isSelected={false}
      isEditing={false}
      props={{ pvName: 'DEV:PV1', variant: 'buttons', choiceLook: 'qt', ...props }}
    />
  );
  return [...container.querySelectorAll<HTMLElement>('button[role="radio"]')];
}

const STATIC = {
  backgroundColor: '#ff0000',
  foregroundColor: '#000000',
  buttonBorderColor: '#0000b0',
};

describe("choiceLook 'qt' items", () => {
  it('draws one blank button on a channel with no enum labels', () => {
    channel = { connected: true, value: 1 };
    const all = buttons(STATIC);
    expect(all).toHaveLength(1);
    expect(all[0]!.textContent).toBe('');
    expect(all[0]!.getAttribute('aria-checked')).toBe('false');
  });

  it("keeps Phoebus's default pair without the look", () => {
    channel = { connected: true, value: 1 };
    expect(buttons({ ...STATIC, choiceLook: undefined }).map((b) => b.textContent)).toEqual([
      'Item 1',
      'Item 2',
    ]);
  });

  it('takes the enum labels when the channel has them', () => {
    channel = { connected: true, value: 1, enumChoices: ['Off', 'On'] };
    expect(buttons(STATIC).map((b) => b.textContent)).toEqual(['Off', 'On']);
  });
});

describe("choiceLook 'qt' in a Static colour mode", () => {
  it('borders only the selected button, 1/3/1/3 px solid in the border colour', () => {
    channel = { connected: true, value: 1, enumChoices: ['Off', 'On', 'Auto'] };
    const [a, b, c] = buttons(STATIC);
    expect(b!.style.borderStyle).toBe('solid');
    expect(b!.style.borderWidth).toBe('1px 3px');
    expect(b!.style.borderColor).toBe('rgb(0, 0, 176)');
    for (const other of [a!, c!]) expect(other.style.borderWidth).toBe('0px');
  });

  it('fills the selected button with activColor, the others with the background', () => {
    channel = { connected: true, value: 0, enumChoices: ['Off', 'On'] };
    const [a, b] = buttons({ ...STATIC, backgroundColor: '#646464' });
    expect(a!.style.backgroundColor).toBe('rgb(110, 110, 110)');
    expect(b!.style.backgroundColor).toBe('rgb(100, 100, 100)');
  });

  it('draws a lost group white on white, not faded', () => {
    channel = { connected: false, value: undefined, enumChoices: ['Off', 'On'] };
    for (const b of buttons(STATIC)) {
      expect(b.style.backgroundColor).toBe('rgb(255, 255, 255)');
      expect(b.style.color).toBe('rgb(255, 255, 255)');
      expect(b.style.opacity).toBe('');
    }
  });
});

describe('qtActiveColor', () => {
  it('raises the HSV value by a tenth, at most 255', () => {
    expect(qtActiveColor('#646464')).toBe('#6e6e6e');
    expect(qtActiveColor('#ff0000')).toBe('#ff0000');
    expect(qtActiveColor('#9bffff')).toBe('#9bffff');
    expect(qtActiveColor('#c80000')).toBe('#dc0000');
  });
});

describe("choiceLook 'qt' with fitText", () => {
  const label = (b: HTMLElement) => b.querySelector('[data-choice-label]') as HTMLElement;

  it("starts the fit from the button's height, so a small stated font grows", () => {
    channel = { connected: true, value: 0, enumChoices: ['Off', 'On'] };
    const [a] = buttons({ ...STATIC, fitText: true, fontSize: 8 }, 180, 24);
    // jsdom measures no overflow: the fit stays at its start.
    expect(label(a!).style.fontSize).toBe('24px');
  });

  it("starts from the widget's font without the look", () => {
    channel = { connected: true, value: 0, enumChoices: ['Off', 'On'] };
    const [a] = buttons({ ...STATIC, choiceLook: undefined, fitText: true, fontSize: 8 }, 180, 24);
    expect(label(a!).style.fontSize).toBe('8px');
  });
});
