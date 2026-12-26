// caQtDM's caChoice in its Default colour mode (`choiceLook: 'qt'`, no
// `buttonBorderColor`: the converter states the border colour only outside
// Default, pydmconverter caqtdm/widgets/inputs.py `_lower_choice`).
//
// Default gives every button the sheet `border-width: 3px; border-style:
// outset; border-radius: 2px; padding: 3px` and the checked one `inset`
// (cachoice.cpp:231-246), and states no colour. Qt's style sheet then takes
// the border colour from the sheet's `color`, which is unset, so the brush is
// the default black (qstylesheetstyle.cpp:1151, 1169); `outset` draws top and
// left in `lighter()` of it (still black) and bottom and right in the unset
// brush, which paints nothing; `inset` the other way round (qcssutil.cpp:
// 195-199). A QPushButton has no default background role in a sheet with a
// border (qstylesheetstyle_default.cpp:277-299, qstylesheetstyle.cpp:1368-1371),
// so the face is not filled: the canvas shows through.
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

const { CarbonPVRadioGroup } = await import('./CarbonWidgets.js');
const Radio = CarbonPVRadioGroup as React.FC<WidgetRendererProps>;

afterEach(cleanup);

function buttons(props: Record<string, unknown>): HTMLElement[] {
  const { container } = render(
    <Radio
      id="r"
      type="PVRadioGroup"
      layout={{ x: 0, y: 0, width: 90, height: 110 }}
      isSelected={false}
      isEditing={false}
      props={{ pvName: 'DEV:PV1', variant: 'buttons', choiceLook: 'qt', ...props }}
    />
  );
  return [...container.querySelectorAll<HTMLElement>('button[role="radio"]')];
}

// What the converter states for a caChoice without colorMode: the palette's
// Button and ButtonText, and no border colour.
const DEFAULT = { backgroundColor: '#efefef', foregroundColor: '#000000' };
const BLACK = 'rgb(0, 0, 0)';

function expectOutset(b: HTMLElement): void {
  expect(b.style.borderStyle).toBe('solid');
  expect(b.style.borderWidth).toBe('3px');
  expect(b.style.borderTopColor).toBe(BLACK);
  expect(b.style.borderLeftColor).toBe(BLACK);
  expect(b.style.borderBottomColor).toBe('transparent');
  expect(b.style.borderRightColor).toBe('transparent');
}

describe("choiceLook 'qt' in the Default colour mode", () => {
  it('frames every button, outset, the checked one inset', () => {
    channel = { connected: true, value: 1, enumChoices: ['Off', 'Standby', 'On'] };
    const [a, b, c] = buttons(DEFAULT);
    expectOutset(a!);
    expectOutset(c!);
    expect(b!.style.borderWidth).toBe('3px');
    expect(b!.style.borderTopColor).toBe('transparent');
    expect(b!.style.borderLeftColor).toBe('transparent');
    expect(b!.style.borderBottomColor).toBe(BLACK);
    expect(b!.style.borderRightColor).toBe(BLACK);
    for (const x of [a!, b!, c!]) {
      expect(x.style.borderRadius).toBe('2px');
      expect(x.style.backgroundColor).toBe('transparent');
      expect(x.style.color).toBe(BLACK);
    }
  });

  it('draws the one blank button framed on a channel with no enum labels', () => {
    channel = { connected: true, value: 1 };
    const all = buttons(DEFAULT);
    expect(all).toHaveLength(1);
    expect(all[0]!.textContent).toBe('');
    expectOutset(all[0]!);
  });

  it('keeps the Static look when the border colour is stated', () => {
    channel = { connected: true, value: 1, enumChoices: ['Off', 'On'] };
    const [a, b] = buttons({ ...DEFAULT, buttonBorderColor: '#0000b0' });
    expect(a!.style.borderWidth).toBe('0px');
    expect(b!.style.borderWidth).toBe('1px 3px');
  });
});
