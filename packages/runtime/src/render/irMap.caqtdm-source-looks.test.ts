// caQtDM source looks (runtime-only, keyed by metadata.source.type): a titled
// group box insets its frame on the top edge only, a text entry draws a framed
// QLineEdit, and a disconnected digit or apply wheel keeps its digits and
// recolours. Each look reaches a caQtDM node alone; a PyDM, Phoebus, EDM or
// native node of the same type draws as before, and a stated value of a
// same-named prop on one of them never leaks a look (the key is a runtime-only
// name, dropped on every source).

import { describe, expect, it } from 'vitest';
import { mapIRWidget } from './irMap.js';

const CAQTDM = 'caqtdm-converter';
const OTHERS = [undefined, 'builder', 'bob-converter', 'edl-converter', 'ui-converter'];

const LOOKS: { type: string; irProps: Record<string, unknown>; key: string; look: unknown }[] = [
  { type: 'group-box', irProps: { title: 'Beam' }, key: 'groupFrame', look: 'qt' },
  { type: 'pv-text-input', irProps: { pv: 'X' }, key: 'fieldFrame', look: 'box' },
  {
    type: 'pv-spinbox',
    irProps: { pv: 'X', digitStepping: 'per-digit' },
    key: 'disconnectedLook',
    look: 'white',
  },
  {
    type: 'pv-spinbox',
    irProps: { pv: 'X', digitStepping: 'per-digit', writeOn: 'apply' },
    key: 'disconnectedLook',
    look: 'white',
  },
  { type: 'pv-tank', irProps: { pv: 'X' }, key: 'tankLook', look: 'qwt' },
  // A lost caThermo is white in every colour mode (cathermo.cpp:315-325).
  { type: 'pv-tank', irProps: { pv: 'X' }, key: 'disconnectedLook', look: 'white' },
  { type: 'pv-slider', irProps: { pv: 'X' }, key: 'sliderLook', look: 'qwt' },
  // A lost caLineEdit, caTextEntry or caMessageButton is white on white
  // (calineedit.cpp:674-676, camessagebutton.cpp:144-147).
  { type: 'pv-label', irProps: { pv: 'X' }, key: 'disconnectedLook', look: 'white' },
  // caCalc and caLineEdit are plain rectangles (cacalc.cpp:36, 50).
  { type: 'pv-label', irProps: { pv: 'X' }, key: 'cornerLook', look: 'square' },
  // A fitted caCalc or caLineEdit value shrinks further than the 8 px floor,
  // as caQtDM's font scaling does (fontscalingwidget.cpp:36, 222), to 6 px.
  { type: 'pv-label', irProps: { pv: 'X' }, key: 'fitFloor', look: 6 },
  // Its start size already fills the box height (caQtDM's height step,
  // fontscalingwidget.cpp:124-210): the viewer refits it to the width only.
  { type: 'pv-label', irProps: { pv: 'X' }, key: 'fitAxis', look: 'width' },
  // Qt sets a text's lines at the font's line spacing.
  { type: 'text-label', irProps: { text: 'a' }, key: 'lineSpacing', look: 'qt' },
  { type: 'pv-text-input', irProps: { pv: 'X' }, key: 'disconnectedLook', look: 'white' },
  { type: 'pv-button', irProps: { pv: 'X' }, key: 'disconnectedLook', look: 'white' },
  // A lost caMeter is white in every colour mode (cameter.cpp:385-387), a lost
  // caMenu white on white (camenu.cpp:157-161).
  { type: 'pv-meter', irProps: { pv: 'X' }, key: 'disconnectedLook', look: 'white' },
  { type: 'pv-enum-combobox', irProps: { pv: 'X' }, key: 'disconnectedLook', look: 'white' },
  // A QComboBox's arrow keeps the button text colour.
  { type: 'pv-enum-combobox', irProps: { pv: 'X' }, key: 'arrowLook', look: 'qt' },
  // A disabled caMessageButton keeps its face (camessagebutton.cpp:89-91).
  { type: 'pv-button', irProps: { pv: 'X' }, key: 'disabledLook', look: 'qt' },
  // caChoice's buttons (cachoice.cpp:374-378).
  { type: 'pv-radio-group', irProps: { pv: 'X' }, key: 'choiceLook', look: 'qt' },
  // caDoubleTabWidget's row buttons (cadoubletabwidget.cpp:393, 415).
  {
    type: 'tabs',
    irProps: { tabs: ['a', 'b'], pageGrid: { columns: 1, rowBar: true } },
    key: 'rowButtonLook',
    look: 'qt',
  },
];

describe('caQtDM source looks', () => {
  for (const { type, irProps, key, look } of LOOKS) {
    it(`a caQtDM ${type} (${JSON.stringify(irProps)}) takes ${key}: ${String(look)}`, () => {
      expect(mapIRWidget(type, irProps, CAQTDM)?.props[key]).toBe(look);
    });

    it(`a caQtDM ${type} takes ${key} whatever the node states for it`, () => {
      expect(mapIRWidget(type, { ...irProps, [key]: 'other' }, CAQTDM)?.props[key]).toBe(look);
    });

    it(`a ${type} from any other source draws without ${key}`, () => {
      for (const source of OTHERS) {
        expect(mapIRWidget(type, irProps, source)?.props[key]).toBeUndefined();
      }
    });

    it(`a stated ${key} on a ${type} from another source leaks no look; its other props survive`, () => {
      for (const source of OTHERS) {
        const mapped = mapIRWidget(type, { ...irProps, [key]: look }, source);
        expect(mapped?.props[key]).toBeUndefined();
        expect(mapped).toBeDefined();
      }
      const pydm = mapIRWidget(type, { ...irProps, [key]: look }, 'ui-converter')?.props ?? {};
      if (type === 'group-box') expect(pydm.label).toBe('Beam');
      else if (type === 'tabs') expect(pydm.pageGrid).toEqual(irProps.pageGrid);
      else if (type === 'text-label') expect(pydm.text).toBe('a');
      // A push button's channel is its control channel.
      else expect(type === 'pv-button' ? pydm.controlPV : pydm.pvName).toBe('X');
    });
  }

  it('the caQtDM entry keeps its printf exponent beside its frame', () => {
    const props = mapIRWidget('pv-text-input', { pv: 'X' }, CAQTDM)?.props;
    expect(props?.exponentForm).toBe('printf');
    expect(props?.fieldFrame).toBe('box');
  });

  it('the caQtDM wheel keeps its declared stepping and write mode beside its look', () => {
    const props = mapIRWidget(
      'pv-spinbox',
      { pv: 'X', digitStepping: 'selected-digit', writeOn: 'apply' },
      CAQTDM
    )?.props;
    expect(props?.digitStepping).toBe('selected-digit');
    expect(props?.writeOn).toBe('apply');
  });

  it('no look lands on the other group chrome types', () => {
    for (const type of ['group', 'frame', 'qwidget-container']) {
      expect(mapIRWidget(type, { title: 'Beam' }, CAQTDM)?.props.groupFrame).toBeUndefined();
    }
  });
});
