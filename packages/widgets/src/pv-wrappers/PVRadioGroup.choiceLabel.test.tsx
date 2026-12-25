// A caChoice button's label (`choiceLook: 'qt'`). Each EPushButton fits its
// label to its own cell (cachoice.cpp:136-146, epushbutton.cpp:33, 52-64) and
// QPushButton draws it centred:
// - the label lies in a box over the button's full height, inset at the sides
//   by caQtDM's side room (Static and Alarm: 4 px from the button's edge, the
//   unchecked button's padding and the checked one's 3 px border plus 1 px;
//   Default: the 3 px border plus 3 px padding), centred both ways, with a
//   line box of its own size;
// - the label is clipped by its row (the button's border box), not by the
//   bevels: where the row is tall enough for its glyphs it is drawn whole,
//   over the button's own border, never over a neighbouring button;
// - the buttons stand 2 px apart, caQtDM's grid spacing (cachoice.cpp:71);
// - a fitted label is never drawn below 11 px (8 to 9 px is too small to read); one still too
//   wide there is cut with an ellipsis;
// - a label with the source's fixed font (fontScaleMode None,
//   cachoice.cpp:142-143) is not fitted: centred, cut at its own button;
// - a cut label has the whole label in the hover, followed by the reason the
//   control is inert when there is one ("<label> — <reason>").
// jsdom has no layout: metrics are stubbed per element.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let channel: {
  connected: boolean;
  value: number | undefined;
  enumChoices?: string[];
  writable?: boolean;
};

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    severity: 0,
    put: vi.fn(),
    valueKind: 'enum',
    ...channel,
  }),
}));

const { CarbonPVRadioGroup } = await import('./CarbonWidgets.js');
const Radio = CarbonPVRadioGroup as React.FC<WidgetRendererProps>;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function choice(width: number, height: number, extra: Record<string, unknown> = {}) {
  const { container } = render(
    <Radio
      id="r"
      type="PVRadioGroup"
      layout={{ x: 0, y: 0, width, height }}
      isSelected={false}
      isEditing={false}
      props={{
        pvName: 'DEV:PV1',
        variant: 'buttons',
        choiceLook: 'qt',
        orientation: 'vertical',
        fitText: true,
        fontSize: 30,
        ...extra,
      }}
    />
  );
  return container;
}

function labels(width: number, height: number, extra: Record<string, unknown> = {}): HTMLElement[] {
  return [...choice(width, height, extra).querySelectorAll<HTMLElement>('[data-choice-label]')];
}

/**
 * Every label box `boxW` x `boxH`, in a row `rowH` high (the box's height
 * when not given); a label `charW` x font size per character wide, one font
 * size high (`stated` where the label sets no size).
 */
function stubLayout(boxW: number, boxH: number, charW: number, stated = 0, rowH = boxH) {
  const isLabel = (el: HTMLElement) => el.hasAttribute('data-choice-label');
  const isBox = (el: HTMLElement) => el.querySelector(':scope > [data-choice-label]') !== null;
  const isRow = (el: HTMLElement) => el.hasAttribute('data-choice-row');
  const size = (el: HTMLElement) => parseFloat(el.style.fontSize) || stated;
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return isBox(this) ? boxW : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return isBox(this) ? boxH : isRow(this) ? rowH : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return isLabel(this) ? (this.textContent ?? '').length * charW * size(this) : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return isLabel(this) ? size(this) : 0;
  });
}

const DENIED = 'The channel does not accept writes';

describe('a caChoice label', () => {
  it('lies centred in a box over the button, on its own line box', () => {
    channel = { connected: true, value: 0, enumChoices: ['Zero', 'One', 'Two', 'Three'] };
    for (const label of labels(140, 80)) {
      const box = label.parentElement as HTMLElement;
      const button = box.parentElement!.parentElement as HTMLElement;
      expect(button.tagName).toBe('BUTTON');
      expect(button.style.position).toBe('relative');
      expect(box.style.position).toBe('absolute');
      // The padding box: the row's top and bottom border in from the border box.
      const row = box.parentElement as HTMLElement;
      expect(box.style.top).toBe(row.style.top.replace('-', ''));
      expect(box.style.bottom).toBe(row.style.bottom.replace('-', ''));
      expect(box.style.display).toBe('flex');
      expect(box.style.alignItems).toBe('center');
      expect(box.style.justifyContent).toBe('center');
      expect(label.style.lineHeight).toBe('1');
    }
  });

  it("keeps caQtDM's side room: Static 4 px from the edge, checked or not; Default 3 px inside the border", () => {
    channel = { connected: true, value: 1, enumChoices: ['Zero', 'One', 'Two'] };
    const sides = (ls: HTMLElement[]) =>
      ls.map((l) => {
        const box = l.parentElement as HTMLElement;
        return [box.style.left, box.style.right];
      });
    // Static: unchecked buttons have no border, so 4 px; the checked one has
    // its 3 px side borders, so 1 px inside them.
    expect(sides(labels(140, 80, { buttonBorderColor: '#0000b0' }))).toEqual([
      ['4px', '4px'],
      ['1px', '1px'],
      ['4px', '4px'],
    ]);
    cleanup();
    // Default: inside the 3 px border, its 3 px padding.
    expect(sides(labels(140, 80))).toEqual([
      ['3px', '3px'],
      ['3px', '3px'],
      ['3px', '3px'],
    ]);
  });

  it('stands its buttons 2 px apart', () => {
    channel = { connected: true, value: 0, enumChoices: ['Zero', 'One'] };
    const group = choice(140, 40).querySelector<HTMLElement>('[role="radiogroup"]')!;
    expect(group.style.gap).toBe('2px');
  });

  it('keeps a size that fits above the floor, uncut, with no hover of its own', () => {
    channel = { connected: true, value: 0, enumChoices: ['Off', 'On'] };
    // 134 x 16 box: the fit lands at 14 px or more, which fits.
    stubLayout(134, 16, 0.6);
    for (const label of labels(140, 38)) {
      expect(parseFloat(label.style.fontSize)).toBeGreaterThan(11);
      expect(parseFloat(label.style.fontSize)).toBeLessThanOrEqual(16);
      expect(label.style.textOverflow).toBe('');
      expect(label.getAttribute('title')).toBeNull();
    }
  });

  it('stops at 11 px, not 8, and cuts a too-wide label with an ellipsis, whole in the hover', () => {
    channel = { connected: true, value: 0, enumChoices: ['HELICAL_SCAN'] };
    stubLayout(40, 7, 0.6);
    const [label] = labels(46, 13);
    expect(label!.style.fontSize).toBe('11px');
    expect(label!.style.textOverflow).toBe('ellipsis');
    // Cut at the sides only: an underscore below the line box stays whole.
    expect(label!.style.overflowX).toBe('clip');
    expect(label!.style.overflowY).toBe('');
    expect(label!.getAttribute('title')).toBe('HELICAL_SCAN');
  });

  it('puts the label first and the reason after it in a cut label hover', () => {
    channel = { connected: true, value: 0, enumChoices: ['HELICAL_SCAN'], writable: false };
    stubLayout(40, 7, 0.6);
    const [label] = labels(46, 13);
    expect(label!.getAttribute('title')).toBe(`HELICAL_SCAN — ${DENIED}`);
  });

  it('draws a label with the fixed font unfitted, centred, cut at its own button, whole in the hover', () => {
    channel = { connected: true, value: 0, enumChoices: ['100.00 Hz', '50.00 Hz'] };
    // 30 px wide boxes, 27 px text: '100.00 Hz' is 9 x 0.55 x 27 = 134 px wide.
    stubLayout(30, 49, 0.55, 27);
    const ls = labels(376, 55, { fitText: false, fontSize: 27, orientation: 'horizontal' });
    expect(ls.map((l) => l.textContent)).toEqual(['100.00 Hz', '50.00 Hz']);
    for (const label of ls) {
      const box = label.parentElement as HTMLElement;
      expect(box.style.justifyContent).toBe('center');
      // Not fitted: the widget's own size, never shrunk below its text.
      expect(label.style.fontSize).toBe('');
      expect(label.style.flexShrink).toBe('0');
      expect(label.getAttribute('title')).toBe(label.textContent);
    }
  });

  it('is clipped by its row, not by the bevels: whole over its own border where the row holds it', () => {
    channel = { connected: true, value: 1, enumChoices: ['RESET', 'HIGH MINOR', 'GRID_SCAN'] };
    const rows = (ls: HTMLElement[]) =>
      ls.map((l) => {
        const box = l.parentElement as HTMLElement;
        const row = box.parentElement as HTMLElement;
        const button = row.parentElement as HTMLElement;
        expect(row.hasAttribute('data-choice-row')).toBe(true);
        expect(row.style.position).toBe('absolute');
        expect(row.style.overflow).toBe('hidden');
        // At the sides the row clips where the button did: its padding box.
        expect([row.style.left, row.style.right]).toEqual(['0px', '0px']);
        // The button no longer clips the label to its padding box.
        expect(button.style.overflow).toBe('visible');
        // The box the label is fitted to stays the padding box, less the side room.
        expect([box.style.top, box.style.bottom]).toEqual(
          [row.style.top, row.style.bottom].map((v) => v.replace('-', ''))
        );
        return [row.style.top, row.style.bottom];
      });
    // Default: out over the 3 px bevels, top and bottom.
    expect(rows(labels(65, 38))).toEqual([
      ['-3px', '-3px'],
      ['-3px', '-3px'],
      ['-3px', '-3px'],
    ]);
    cleanup();
    // Static: the checked button's 1 px top and bottom border; the others have none.
    expect(rows(labels(65, 38, { buttonBorderColor: '#0000b0' }))).toEqual([
      ['0px', '0px'],
      ['-1px', '-1px'],
      ['0px', '0px'],
    ]);
  });

  it('does not count as cut a label taller than its box that its row holds', () => {
    channel = { connected: true, value: 0, enumChoices: ['RESET'] };
    // An 11 px label in a 6.6 px box (13 px row less the 3 px bevels): whole in its row.
    stubLayout(200, 6.6, 0.6, 0, 12.6);
    const [label] = labels(65, 13);
    expect(label!.style.fontSize).toBe('11px');
    expect(label!.getAttribute('title')).toBeNull();
  });

  it('gives an uncut label no hover of its own, with or without a reason', () => {
    channel = { connected: true, value: 0, enumChoices: ['On'], writable: false };
    stubLayout(200, 49, 0.55, 27);
    const [label] = labels(376, 55, { fitText: false, fontSize: 27 });
    expect(label!.getAttribute('title')).toBeNull();
  });
});
