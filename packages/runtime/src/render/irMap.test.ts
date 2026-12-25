// The checked-in ir-map.json must match what irMapManifest() computes, and
// the manifest must describe both the mapped and renderer-native IR types.

import { describe, expect, it } from 'vitest';
import { registerBuiltinWidgets, widgetRegistry } from '@slaclab/canopy-screen-widgets';
import { irMapManifest, irRuntimeType, mapIRWidget, serializeIrMapManifest } from './irMap.js';
import {
  IR_CATEGORIES,
  IR_DESCRIPTIONS,
  IR_META_OVERRIDES,
  REGISTRY_CATALOG,
  UNREGISTERED_TYPES,
  irMetaFor,
} from './irMeta.js';

import checkedIn from '../../ir-map.json' with { type: 'json' };

describe('irMapManifest', () => {
  it('matches the checked-in ir-map.json (regenerate: node packages/runtime/scripts/emit-ir-map.ts)', () => {
    // Re-serialising the parsed file keeps key and array order in the check.
    expect(`${JSON.stringify(checkedIn, null, 2)}\n`).toBe(serializeIrMapManifest(irMetaFor));
  });

  it('includes the renderer-native types, not verbatim', () => {
    const m = irMapManifest();
    expect(m['absolute-canvas']).toEqual({ consumes: ['backgroundColor'], verbatim: false });
    expect(m['embedded-display']).toEqual({
      consumes: ['file', 'macros', 'resize'],
      verbatim: false,
    });
  });

  it('marks identity copy entries verbatim and hand-mapped entries not', () => {
    const m = irMapManifest();
    expect(m.rectangle.verbatim).toBe(true);
    expect(m['pv-gauge'].verbatim).toBe(true);
    expect(m['pv-label'].verbatim).toBe(false);
    expect(m['pv-label'].consumes).toContain('precision');
    expect(m.frame).toEqual({
      consumes: ['shape', 'shadow', 'lineWidth', 'midLineWidth', 'lineColor', 'backgroundColor'],
      verbatim: false,
    });
  });

  it('has an entry for every type mapIRWidget renders, and keys sorted', () => {
    const m = irMapManifest();
    const keys = Object.keys(m);
    expect(keys).toEqual([...keys].sort());
    for (const type of keys) {
      if (type === 'absolute-canvas' || type === 'embedded-display' || type === 'macro-chooser')
        continue;
      expect(mapIRWidget(type, {}), type).toBeDefined();
    }
    expect(m['unknown-widget']).toBeUndefined();
  });
});

describe('ir-map.json editor metadata', () => {
  const file = checkedIn as Record<string, Record<string, unknown>>;

  it('gives every key displayName, description, category and supportsChildren', () => {
    for (const [type, entry] of Object.entries(file)) {
      expect(typeof entry.displayName, type).toBe('string');
      expect((entry.displayName as string).length, type).toBeGreaterThan(0);
      expect(typeof entry.description, type).toBe('string');
      expect(typeof entry.supportsChildren, type).toBe('boolean');
      expect(IR_CATEGORIES, type).toContain(entry.category);
    }
  });

  it('keeps display names unique across all IR types', () => {
    const names = Object.values(file).map((e) => e.displayName);
    expect(new Set(names).size).toBe(names.length);
    expect(file['pv-button'].displayName).not.toBe(file['regular-button'].displayName);
  });

  it('derives supportsChildren from the container category and Group/EmbeddedScreen', () => {
    for (const [type, entry] of Object.entries(file)) {
      const runtime = irRuntimeType(type);
      const expected =
        entry.category === 'container' || runtime === 'Group' || type === 'embedded-display';
      expect(entry.supportsChildren, type).toBe(expected);
    }
    expect(file.group.supportsChildren).toBe(true);
    expect(file['absolute-canvas'].supportsChildren).toBe(true);
    expect(file['pv-label'].supportsChildren).toBe(false);
  });

  it('authors descriptions and overrides only for IR types the map renders', () => {
    const keys = Object.keys(irMapManifest());
    for (const type of Object.keys(IR_DESCRIPTIONS)) expect(keys, type).toContain(type);
    for (const type of Object.keys(IR_META_OVERRIDES)) expect(keys, type).toContain(type);
  });

  it('refuses an IR type with no registry entry and no override', () => {
    expect(() => irMetaFor('no-such-widget')).toThrow(/no-such-widget/);
  });

  it('exposes no editor prop keys', () => {
    for (const entry of Object.values(file)) {
      expect(Object.keys(entry).sort()).toEqual([
        'category',
        'consumes',
        'description',
        'displayName',
        'supportsChildren',
        'verbatim',
      ]);
    }
  });
});

describe('irMeta mirrors the live @slaclab/canopy-screen-widgets registry', () => {
  registerBuiltinWidgets();

  it('matches the registry label and category of every mirrored runtime type', () => {
    for (const [type, mirrored] of Object.entries(REGISTRY_CATALOG)) {
      const def = widgetRegistry.get(type as Parameters<typeof widgetRegistry.get>[0]);
      expect(def, type).toBeDefined();
      expect({ label: def?.label, category: def?.category }, type).toEqual(mirrored);
    }
  });

  it('lists as unregistered exactly the runtime types the registry lacks', () => {
    for (const type of UNREGISTERED_TYPES) expect(widgetRegistry.get(type), type).toBeUndefined();
  });

  it('takes each IR type label and category from the registry unless overridden', () => {
    const file = checkedIn as Record<string, Record<string, unknown>>;
    for (const [type, entry] of Object.entries(file)) {
      const runtime = irRuntimeType(type);
      const def = runtime ? widgetRegistry.get(runtime) : undefined;
      const override = IR_META_OVERRIDES[type];
      if (def) {
        // Registered types keep the registry category; only the name may be overridden.
        expect(override?.category, type).toBeUndefined();
        expect(entry.category, type).toBe(def.category);
        expect(entry.displayName, type).toBe(override?.label ?? def.label);
      } else {
        expect(override?.label, type).toBeDefined();
        expect(override?.category, type).toBeDefined();
      }
    }
  });
});

describe('mapIRWidget contract', () => {
  it('carries foregroundColor and backgroundColor from pv-label into PVTextDisplay', () => {
    const m = mapIRWidget('pv-label', {
      pv: 'X',
      foregroundColor: '#ff0000',
      backgroundColor: '#00ff00',
    });
    expect(m?.type).toBe('PVTextDisplay');
    expect(m?.props).toMatchObject({
      pvName: 'X',
      foregroundColor: '#ff0000',
      backgroundColor: '#00ff00',
    });
    expect(irMapManifest()['pv-label'].consumes).toEqual(
      expect.arrayContaining(['foregroundColor', 'backgroundColor'])
    );
  });

  it('carries title and foregroundColor from group-box into Group', () => {
    const m = mapIRWidget('group-box', { title: 'LLRF 1', foregroundColor: '#123456' });
    expect(m?.type).toBe('Group');
    expect(m?.props).toMatchObject({ label: 'LLRF 1', foregroundColor: '#123456' });
  });

  it("carries a pv-checkbox's foreground and font into PVCheckbox", () => {
    const m = mapIRWidget('pv-checkbox', {
      pv: 'X',
      label: 'On',
      foregroundColor: '#ff0000',
      fontSize: 18,
      fontWeight: 'bold',
      fontStyle: 'italic',
    });
    expect(m?.props).toMatchObject({
      foregroundColor: '#ff0000',
      fontSize: 18,
      fontWeight: 'bold',
      fontStyle: 'italic',
    });
    expect(irMapManifest()['pv-checkbox'].consumes).toEqual(
      expect.arrayContaining(['foregroundColor', 'fontSize', 'fontWeight', 'fontStyle'])
    );
  });

  it("carries a pv-byte-led's labels, shape, orientation and text style into PVByteIndicator", () => {
    const m = mapIRWidget('pv-byte-led', {
      pv: 'X',
      numBits: 3,
      bigEndian: true,
      orientation: 'vertical',
      square: true,
      labels: ['One', 'Two', 'Three'],
      foregroundColor: '#ff0000',
      fontSize: 10,
      fontWeight: 'bold',
      fontStyle: 'italic',
    });
    expect(m?.props).toMatchObject({
      numBits: 3,
      bigEndian: true,
      orientation: 'vertical',
      square: true,
      labels: ['One', 'Two', 'Three'],
      foregroundColor: '#ff0000',
      fontSize: 10,
      fontWeight: 'bold',
      fontStyle: 'italic',
    });
    expect(irMapManifest()['pv-byte-led'].consumes).toEqual(
      expect.arrayContaining([
        'orientation',
        'square',
        'labels',
        'foregroundColor',
        'fontSize',
        'fontWeight',
        'fontStyle',
      ])
    );
  });

  it("carries an xy-plot's foreground and background into XYPlot", () => {
    const m = mapIRWidget('xy-plot', { foregroundColor: '#ff0000', backgroundColor: '#bbbbbb' });
    expect(m?.props).toMatchObject({ foregroundColor: '#ff0000', backgroundColor: '#bbbbbb' });
    expect(irMapManifest()['xy-plot'].consumes).toEqual(
      expect.arrayContaining(['foregroundColor', 'backgroundColor'])
    );
  });

  it("carries a group-box's frame, fill, font and title style into Group", () => {
    const m = mapIRWidget('group-box', {
      title: 'Beam',
      lineColor: '#0000ff',
      backgroundColor: '#bbbbbb',
      fontSize: 18,
      fontWeight: 'bold',
      fontStyle: 'italic',
      titleStyle: 'bar',
    });
    expect(m?.props).toMatchObject({
      label: 'Beam',
      lineColor: '#0000ff',
      backgroundColor: '#bbbbbb',
      fontSize: 18,
      fontWeight: 'bold',
      fontStyle: 'italic',
      titleStyle: 'bar',
    });
  });

  it('carries precision and precisionFromPV from pv-text-input into PVTextInput', () => {
    const m = mapIRWidget('pv-text-input', { pv: 'X', precision: 3, precisionFromPV: true });
    expect(m?.type).toBe('PVTextInput');
    expect(m?.props).toMatchObject({ pvName: 'X', precision: 3, precisionFromPV: true });
    expect(irMapManifest()['pv-text-input'].consumes).toEqual(
      expect.arrayContaining(['precision', 'precisionFromPV'])
    );
  });

  it('reads writeOnEnter on pv-text-input as the spec types it: a boolean', () => {
    expect(mapIRWidget('pv-text-input', { pv: 'X', writeOnEnter: false })?.props).toMatchObject({
      writeOnEnter: false,
    });
    expect(mapIRWidget('pv-text-input', { pv: 'X', writeOnEnter: true })?.props).toMatchObject({
      writeOnEnter: true,
    });
    // Not a boolean: the spec's default (true), so the widget gets none.
    expect(mapIRWidget('pv-text-input', { pv: 'X', writeOnEnter: 'no' })?.props).not.toHaveProperty(
      'writeOnEnter'
    );
    expect(irMapManifest()['pv-text-input'].consumes).toContain('writeOnEnter');
  });

  it('puts transparent and the state images on pv-button', () => {
    const m = mapIRWidget('pv-button', {
      pv: 'X',
      transparent: true,
      onImage: 'a.png',
      offImage: 'b.png',
    });
    expect(m?.type).toBe('PVButton');
    expect(m?.props).toMatchObject({
      controlPV: 'X',
      transparent: true,
      onImage: 'a.png',
      offImage: 'b.png',
    });
    const consumes = irMapManifest()['pv-button'].consumes;
    expect(consumes).toEqual(expect.arrayContaining(['transparent', 'onImage', 'offImage']));
  });

  it('drops non-boolean transparent and non-string images instead of passing them through', () => {
    const m = mapIRWidget('pv-button', { pv: 'X', transparent: 'yes', onImage: 3 });
    expect(m?.props).not.toHaveProperty('transparent');
    expect(m?.props).not.toHaveProperty('onImage');
  });

  it('puts transparent on regular-button', () => {
    const m = mapIRWidget('regular-button', { label: 'Go', transparent: true });
    expect(m?.type).toBe('PVButton');
    expect(m?.props).toMatchObject({ label: 'Go', transparent: true });
    expect(irMapManifest()['regular-button'].consumes).toContain('transparent');
    expect(mapIRWidget('regular-button', { label: 'Go' })?.props).not.toHaveProperty('transparent');
  });

  it('carries a regular-button readback channel and its alarm border', () => {
    const m = mapIRWidget('regular-button', { label: 'Reset', readbackPV: 'X', alarmBorder: true });
    expect(m?.props).toMatchObject({ label: 'Reset', readbackPV: 'X', alarmSensitiveBorder: true });
    expect(m?.props).not.toHaveProperty('controlPV');
    expect(irMapManifest()['regular-button'].consumes).toContain('readbackPV');
  });

  it('maps xy-plot onto XYPlot, carrying curves and axes', () => {
    const curves = [
      {
        name: 'orbit',
        x_channel: 'BPM:X',
        y_channel: 'BPM:Y',
        color: '#0000ff',
        lineWidth: 2,
        traceType: 'line',
        symbol: 'none',
        symbolSize: 10,
        lineStyle: 1,
        yAxisName: 'y0',
      },
    ];
    const xAxis = { name: 'x', label: 'X', autoRange: false, minRange: 0, maxRange: 100 };
    const yAxes = [{ name: 'y0', label: 'mm', autoRange: false, minRange: 0, maxRange: 100 }];
    const m = mapIRWidget('xy-plot', {
      title: 'Orbit',
      curves,
      xAxis,
      yAxes,
      showLegend: true,
    });
    expect(m?.type).toBe('XYPlot');
    expect(m?.props).toEqual({ title: 'Orbit', curves, xAxis, yAxes, showLegend: true });
    expect(irMapManifest()['xy-plot']).toEqual({
      consumes: [
        'title',
        'curves',
        'xAxis',
        'yAxes',
        'showLegend',
        'foregroundColor',
        'backgroundColor',
      ],
      verbatim: false,
    });
  });
});

describe('pv-array-plot', () => {
  it('maps to PVArrayPlot with its curves, axes, mode and a numeric scale', () => {
    const curves = [{ name: 'X', color: '#00f', y_channels: ['BPM:1:X', 'BPM:2:X'] }];
    const m = mapIRWidget('pv-array-plot', {
      title: 'Orbit',
      curves,
      yAxes: [{ label: 'µm' }],
      xLabels: ['BPM'],
      xValues: [0.5, 2, 7.25],
      xRange: [0, 10],
      mode: 'bar',
      scale: 1e6,
    });
    expect(m?.type).toBe('PVArrayPlot');
    expect(m?.props).toEqual({
      title: 'Orbit',
      curves,
      yAxes: [{ label: 'µm' }],
      xLabels: ['BPM'],
      xValues: [0.5, 2, 7.25],
      xRange: [0, 10],
      mode: 'bar',
      scale: 1e6,
    });
  });

  it('coerces a numeric-string scale and drops a non-string mode', () => {
    const m = mapIRWidget('pv-array-plot', { scale: '1e6', mode: 3, curves: [] });
    expect(m?.props.scale).toBe(1e6);
    expect(m?.props).not.toHaveProperty('mode');
  });

  it('is in the manifest, not verbatim, with its consumed props', () => {
    expect(irMapManifest()['pv-array-plot']).toEqual({
      consumes: ['title', 'curves', 'yAxes', 'xLabels', 'xValues', 'xRange', 'mode', 'scale'],
      verbatim: false,
    });
  });
});

// IR → widget prop mapping details that carry semantics beyond renaming.

describe('pv-label precision source', () => {
  it('defaults precisionFromPV to false for formula:// formula channels', () => {
    const mapped = mapIRWidget('pv-label', { pv: 'formula://f-001', precision: 3 });
    expect(mapped?.props).toMatchObject({
      pvName: 'formula://f-001',
      precision: 3,
      precisionFromPV: false,
    });
  });

  it('leaves plain PV channels and explicit IR values alone', () => {
    expect(mapIRWidget('pv-label', { pv: 'DEV:X', precision: 3 })?.props).not.toHaveProperty(
      'precisionFromPV'
    );
    expect(
      mapIRWidget('pv-label', { pv: 'formula://f-001', precision: 3, precisionFromPV: true })?.props
        .precisionFromPV
    ).toBe(true);
  });
});

describe('IR appearance props reach the widgets', () => {
  const appearance = {
    foregroundColor: '#2d2d2d',
    backgroundColor: '#dadada',
    fontSize: 12,
    fontFamily: 'Helvetica',
  };

  it.each(['pv-label', 'text-label', 'pv-text-input'])('%s carries its colours and font', (t) => {
    expect(mapIRWidget(t, { pv: 'DEV:X', text: 'x', ...appearance })?.props).toMatchObject(
      appearance
    );
  });

  it.each(['related-display-button', 'regular-button', 'shell-command-button', 'pv-button'])(
    '%s carries its face and caption colours',
    (t) => {
      expect(
        mapIRWidget(t, { label: 'Go', foregroundColor: '#000000', backgroundColor: '#c8c8c8' })
          ?.props
      ).toMatchObject({ foregroundColor: '#000000', backgroundColor: '#c8c8c8' });
    }
  );

  it('keeps text-label alignment for StaticLabel', () => {
    expect(mapIRWidget('text-label', { text: 'x', align: 'right' })?.props.align).toBe('right');
  });
});

describe('frame', () => {
  it("hands a frame's shape and shadow to the group as its frame", () => {
    expect(mapIRWidget('frame', { shape: 'box', shadow: 'sunken' })).toEqual({
      type: 'Group',
      props: {
        layoutMode: 'absolute',
        clipChildren: true,
        frameShape: 'box',
        frameShadow: 'sunken',
      },
    });
  });

  it("hands its line widths, edge colour and fill to the frame, never to the Group's edge or fill", () => {
    for (const source of [undefined, 'caqtdm-converter', 'ui-converter']) {
      expect(
        mapIRWidget(
          'frame',
          {
            shape: 'box',
            shadow: 'raised',
            lineWidth: 3,
            midLineWidth: 2,
            lineColor: '#123456',
            backgroundColor: '#c0c0c0',
          },
          source
        )
      ).toEqual({
        type: 'Group',
        props: {
          layoutMode: 'absolute',
          clipChildren: true,
          frameShape: 'box',
          frameShadow: 'raised',
          frameLineWidth: 3,
          frameMidLineWidth: 2,
          frameLineColor: '#123456',
          frameFill: '#c0c0c0',
        },
      });
    }
  });

  it('hands on no width that is negative or not a number, so the default stays', () => {
    for (const lineWidth of [-1, 'wide', Number.NaN, Number.POSITIVE_INFINITY]) {
      const props = mapIRWidget('frame', { lineWidth, midLineWidth: lineWidth })?.props;
      expect(props).not.toHaveProperty('frameLineWidth');
      expect(props).not.toHaveProperty('frameMidLineWidth');
    }
    expect(mapIRWidget('frame', { lineWidth: 0 })?.props.frameLineWidth).toBe(0);
  });

  it('takes no frame line, width or fill from the Group-side names on the node', () => {
    const props = mapIRWidget('frame', {
      frameLineWidth: 4,
      frameMidLineWidth: 4,
      frameLineColor: '#ff0000',
      frameFill: '#00ff00',
    })?.props;
    for (const key of ['frameLineWidth', 'frameMidLineWidth', 'frameLineColor', 'frameFill']) {
      expect(props).not.toHaveProperty(key);
    }
  });

  it('a frame with a shape and a shadow maps to exactly those', () => {
    expect(mapIRWidget('frame', { shape: 'panel', shadow: 'sunken' })?.props).toEqual({
      layoutMode: 'absolute',
      clipChildren: true,
      frameShape: 'panel',
      frameShadow: 'sunken',
    });
  });

  it("a frame with no shape draws the spec's default, a plain panel", () => {
    expect(mapIRWidget('frame', {})).toEqual({
      type: 'Group',
      props: { layoutMode: 'absolute', clipChildren: true, frameShape: 'panel' },
    });
  });

  it.each([
    'box',
    'panel',
    'styled-panel',
    'win-panel',
    'horizontal-line',
    'vertical-line',
    'no-frame',
  ])('hands on the declared shape %s', (shape) => {
    expect(mapIRWidget('frame', { shape })?.props.frameShape).toBe(shape);
  });

  it.each(['h-line', 'v-line', 'StyledPanel', 'WinPanel', 3])(
    'hands on no shape for %s, which the spec does not declare, so no edge is drawn',
    (shape) => {
      const props = mapIRWidget('frame', { shape, shadow: 'raised' })?.props;
      expect(props).not.toHaveProperty('frameShape');
      expect(props).toMatchObject({ clipChildren: true, frameShadow: 'raised' });
    }
  );

  it('hands on no shadow the spec does not declare, so the edge is plain', () => {
    expect(mapIRWidget('frame', { shape: 'panel', shadow: 'etched' })?.props).not.toHaveProperty(
      'frameShadow'
    );
  });
});

describe('pv-enum-combobox', () => {
  it('declares only its channel: its colours pass through unlisted', () => {
    expect(mapIRWidget('pv-enum-combobox', { pv: 'X:MODE', backgroundColor: '#ff5500' })).toEqual({
      type: 'PVDropdown',
      props: { pvName: 'X:MODE', backgroundColor: '#ff5500' },
    });
    expect(irMapManifest()['pv-enum-combobox'].consumes).toEqual(['pv']);
  });
});

describe('what a converter leaves unstated', () => {
  it('a converted line with no points has an empty point list, so it draws nothing', () => {
    for (const source of ['caqtdm-converter', 'ui-converter', 'edl-converter', 'bob-converter']) {
      expect(mapIRWidget('line', { lineStyle: 'solid' }, source)?.props.points).toEqual([]);
    }
  });

  it('a native line with no points keeps the builder default', () => {
    expect(mapIRWidget('line', { lineStyle: 'solid' })?.props).not.toHaveProperty('points');
    expect(mapIRWidget('line', { lineStyle: 'solid' }, 'builder')?.props).not.toHaveProperty(
      'points'
    );
  });

  it('a stated point list wins over the default', () => {
    const points = [
      { x: 0, y: 1 },
      { x: 5, y: 1 },
    ];
    expect(mapIRWidget('line', { points }, 'caqtdm-converter')?.props.points).toEqual(points);
  });
});

describe('image-view stretch', () => {
  it('a caQtDM image with no stretch mode stretches to its box, as caImage draws', () => {
    expect(mapIRWidget('image-view', { src: 'pvss2.jpg' }, 'caqtdm-converter')?.props).toEqual({
      filename: 'pvss2.jpg',
      stretchMode: 'stretch',
    });
  });

  it('other sources keep the widget default, and a stated mode wins', () => {
    for (const source of [undefined, 'builder', 'bob-converter', 'edl-converter', 'ui-converter']) {
      expect(mapIRWidget('image-view', { src: 'a.png' }, source)?.props).toEqual({
        filename: 'a.png',
      });
    }
    expect(
      mapIRWidget('image-view', { src: 'a.png', stretchMode: 'fit' }, 'caqtdm-converter')?.props
        .stretchMode
    ).toBe('fit');
  });
});

describe('Qt containers clip their children', () => {
  it.each(['frame', 'qwidget-container'])('%s clips', (type) => {
    expect(mapIRWidget(type, {})?.props.clipChildren).toBe(true);
  });

  it.each(['group', 'group-box', 'tabs'])(
    '%s, which Phoebus and EDM also emit, does not',
    (type) => {
      expect(mapIRWidget(type, {})?.props.clipChildren).toBeUndefined();
    }
  );
});

describe('scroll-area', () => {
  it('is a framed viewport with the bars its policies ask for', () => {
    expect(
      mapIRWidget('scroll-area', { horizontalPolicy: 'always-on', verticalPolicy: 'always-off' })
    ).toEqual({
      type: 'Group',
      props: {
        layoutMode: 'absolute',
        scrollX: 'scroll',
        scrollY: 'hidden',
      },
    });
  });

  it('scrolls as needed for an unstated or undeclared policy', () => {
    expect(
      mapIRWidget('scroll-area', { horizontalPolicy: 'as-needed', verticalPolicy: 'auto' })?.props
    ).toMatchObject({ scrollX: 'auto', scrollY: 'auto' });
  });

  it("takes no frame from the node: the IR declares no frame for it, so the Group draws QScrollArea's", () => {
    const props = mapIRWidget('scroll-area', { shape: 'no-frame', shadow: 'plain' })?.props;
    expect(props).toMatchObject({ scrollX: 'auto', scrollY: 'auto' });
    expect(props).not.toHaveProperty('frameShape');
    expect(props).not.toHaveProperty('frameShadow');
    expect(irMapManifest()['scroll-area'].consumes).toEqual(['horizontalPolicy', 'verticalPolicy']);
  });
});

describe('pv-byte-led square', () => {
  // The Screen IR declares square: a node's own value is read on every
  // source, and an unstated one is caQtDM's square bits on its screens.
  it('a caQtDM byte draws square cells unless the node says otherwise', () => {
    expect(mapIRWidget('pv-byte-led', { pv: 'X' }, 'caqtdm-converter')?.props.square).toBe(true);
    expect(
      mapIRWidget('pv-byte-led', { pv: 'X', square: false }, 'caqtdm-converter')?.props.square
    ).toBe(false);
  });

  it('other sources read the node and keep the round default', () => {
    for (const source of [undefined, 'builder', 'bob-converter', 'edl-converter', 'ui-converter']) {
      expect(mapIRWidget('pv-byte-led', { pv: 'X' }, source)?.props.square).toBeUndefined();
      expect(mapIRWidget('pv-byte-led', { pv: 'X', square: true }, source)?.props.square).toBe(
        true
      );
    }
    expect(irMapManifest()['pv-byte-led'].consumes).toContain('square');
  });
});

describe('looks a converted screen takes from its source alone', () => {
  // The Screen IR declares none of these props: the viewer derives them from
  // the screen's source type and never reads a node's own value for one.
  const OTHERS = [undefined, 'builder', 'bob-converter', 'edl-converter', 'ui-converter'];

  it('a caQtDM entry writes an exponent as printf does, whatever the node says', () => {
    const type = 'pv-text-input';
    expect(mapIRWidget(type, { pv: 'X' }, 'caqtdm-converter')?.props.exponentForm).toBe('printf');
    expect(
      mapIRWidget(type, { pv: 'X', exponentForm: 'short' }, 'caqtdm-converter')?.props.exponentForm
    ).toBe('printf');
    for (const source of OTHERS) {
      expect(
        mapIRWidget(type, { pv: 'X', exponentForm: 'printf' }, source)?.props.exponentForm
      ).toBeUndefined();
    }
  });

  it('a caQtDM circular gauge draws its value in the dial, whatever the node says', () => {
    expect(mapIRWidget('pv-meter', { pv: 'X' }, 'caqtdm-converter')?.props.valuePlacement).toBe(
      'dial'
    );
    expect(
      mapIRWidget('pv-meter', { pv: 'X', valuePlacement: 'foot' }, 'caqtdm-converter')?.props
        .valuePlacement
    ).toBe('dial');
    for (const source of OTHERS) {
      expect(
        mapIRWidget('pv-meter', { pv: 'X', valuePlacement: 'dial' }, source)?.props.valuePlacement
      ).toBeUndefined();
    }
  });
});

describe("caQtDM's dial steps and readout spaces", () => {
  const OTHERS = [undefined, 'builder', 'bob-converter', 'edl-converter', 'ui-converter'];

  it('a caQtDM meter ticks its range in ten steps, as caMeter and caCircularGauge do', () => {
    expect(mapIRWidget('pv-meter', { pv: 'X' }, 'caqtdm-converter')?.props.scaleDivisions).toBe(10);
    for (const source of OTHERS) {
      expect(mapIRWidget('pv-meter', { pv: 'X' }, source)?.props.scaleDivisions).toBeUndefined();
    }
  });

  it("a meter's own steps survive on every source, caQtDM's included", () => {
    expect(
      mapIRWidget('pv-meter', { pv: 'X', scaleDivisions: 5 }, 'caqtdm-converter')?.props
        .scaleDivisions
    ).toBe(5);
    for (const source of OTHERS) {
      expect(
        mapIRWidget('pv-meter', { pv: 'X', scaleDivisions: 4 }, source)?.props.scaleDivisions
      ).toBe(4);
    }
  });

  it("a caQtDM readout keeps its text's spaces, as a QLineEdit shows them", () => {
    expect(mapIRWidget('pv-label', { pv: 'X' }, 'caqtdm-converter')?.props.preserveSpaces).toBe(
      true
    );
    for (const source of OTHERS) {
      expect(
        mapIRWidget('pv-label', { pv: 'X', preserveSpaces: true }, source)?.props.preserveSpaces
      ).toBeUndefined();
    }
  });
});

describe('exponentForm on a readout, meter and tank', () => {
  // The Screen IR declares exponentForm for these: a node's own value is read
  // on every source, and an unstated one is caQtDM's printf on its screens.
  const TYPES = ['pv-label', 'pv-meter', 'pv-tank'];

  it('a caQtDM screen writes printf unless the node says otherwise', () => {
    for (const type of TYPES) {
      expect(mapIRWidget(type, { pv: 'X' }, 'caqtdm-converter')?.props.exponentForm).toBe('printf');
      expect(
        mapIRWidget(type, { pv: 'X', exponentForm: 'short' }, 'caqtdm-converter')?.props
          .exponentForm
      ).toBe('short');
    }
  });

  it('other sources read the node and state nothing of their own', () => {
    for (const type of TYPES) {
      for (const source of [
        undefined,
        'builder',
        'bob-converter',
        'edl-converter',
        'ui-converter',
      ]) {
        expect(mapIRWidget(type, { pv: 'X' }, source)?.props.exponentForm).toBeUndefined();
        expect(
          mapIRWidget(type, { pv: 'X', exponentForm: 'printf' }, source)?.props.exponentForm
        ).toBe('printf');
      }
    }
  });
});

describe('launcher button icons', () => {
  it.each(['related-display-button', 'shell-command-button'])(
    'an unlabeled Qt %s shows its icon',
    (type) => {
      for (const source of ['caqtdm-converter', 'ui-converter']) {
        expect(mapIRWidget(type, {}, source)?.props.showIcon).toBe(true);
        expect(mapIRWidget(type, { label: '' }, source)?.props.showIcon).toBe(true);
      }
    }
  );

  it.each(['related-display-button', 'shell-command-button'])(
    'a Phoebus or EDM %s does not',
    (type) => {
      for (const source of [undefined, 'bob-converter', 'edl-converter']) {
        expect(mapIRWidget(type, {}, source)?.props.showIcon).toBeUndefined();
      }
    }
  );

  it.each(['caqtdm-converter', 'ui-converter'])(
    'a labelled %s launcher shows no icon unless its shell command states one',
    (source) => {
      expect(
        mapIRWidget('shell-command-button', { label: 'Go' }, source)?.props.showIcon
      ).toBeUndefined();
      expect(
        mapIRWidget('shell-command-button', { label: 'Go', showIcon: true }, source)?.props.showIcon
      ).toBe(true);
      expect(mapIRWidget('shell-command-button', { showIcon: false }, source)?.props.showIcon).toBe(
        false
      );
    }
  );

  it('a stated showIcon reaches the related display button on every source', () => {
    for (const source of [undefined, 'bob-converter', 'caqtdm-converter', 'ui-converter']) {
      expect(
        mapIRWidget('related-display-button', { label: 'Go', showIcon: true }, source)?.props
          .showIcon
      ).toBe(true);
      expect(
        mapIRWidget('related-display-button', { showIcon: false }, source)?.props.showIcon
      ).toBe(false);
    }
    expect(
      mapIRWidget('related-display-button', { label: 'Go' }, 'caqtdm-converter')?.props.showIcon
    ).toBeUndefined();
    expect(irMapManifest()['related-display-button'].consumes).toContain('showIcon');
  });

  it('a stated showIcon reaches the shell command button', () => {
    expect(mapIRWidget('shell-command-button', { showIcon: true })?.props.showIcon).toBe(true);
  });
});

describe("the Group's fill, frame and title", () => {
  // The Screen IR declares them on a group-box, a group's fill and frame
  // line, and a tab widget's page colour and font size; a Qt container
  // (frame, qwidget-container, scroll-area) declares none of them, so its
  // node's own value never reaches the Group.
  const GROUP_CHROME = {
    label: 'Title',
    foregroundColor: '#ff0000',
    lineColor: '#00ff00',
    backgroundColor: '#0000ff',
    fontSize: 20,
    fontWeight: 'bold',
    fontStyle: 'italic',
    titleStyle: 'bar',
  };

  it.each(['frame', 'qwidget-container', 'scroll-area'])(
    'a %s takes no fill, frame line, title or font from its node',
    (type) => {
      for (const source of [undefined, 'caqtdm-converter', 'ui-converter']) {
        const props = mapIRWidget(type, GROUP_CHROME, source)?.props;
        for (const key of Object.keys(GROUP_CHROME)) expect(props).not.toHaveProperty(key);
      }
    }
  );

  it('a group-box keeps all of them', () => {
    const props = mapIRWidget('group-box', {
      ...GROUP_CHROME,
      label: undefined,
      title: 'T',
    })?.props;
    expect(props).toMatchObject({ ...GROUP_CHROME, label: 'T' });
  });

  it('a group keeps its fill and frame line, and a tab widget its page colour', () => {
    expect(mapIRWidget('group', GROUP_CHROME)?.props).toMatchObject({
      lineColor: '#00ff00',
      backgroundColor: '#0000ff',
    });
    expect(mapIRWidget('tabs', GROUP_CHROME)?.props).toMatchObject({
      backgroundColor: '#0000ff',
      fontSize: 20,
    });
  });
});

describe('props only a mapper sets', () => {
  // The Group's Qt chrome and a button's launch icon are the viewer's own:
  // the Screen IR declares none of them on these types, so a node's own value
  // is never passed through to the widget.
  const CHROME = {
    clipChildren: true,
    scrollX: 'scroll',
    scrollY: 'scroll',
    frameShape: 'box',
    frameShadow: 'sunken',
  };

  it.each(['group', 'group-box', 'tabs', 'qwidget-container'])(
    '%s takes no clipping, scrolling or frame from its node',
    (type) => {
      const props = mapIRWidget(type, { ...CHROME, clipChildren: false })?.props;
      for (const key of ['scrollX', 'scrollY', 'frameShape', 'frameShadow']) {
        expect(props).not.toHaveProperty(key);
      }
      expect(props?.clipChildren).toBe(type === 'qwidget-container' ? true : undefined);
    }
  );

  it("a frame's edge comes from its shape and shadow, not from the Group's names", () => {
    const props = mapIRWidget('frame', { ...CHROME, shape: 'no-frame' })?.props;
    expect(props).toMatchObject({ clipChildren: true, frameShape: 'no-frame' });
    expect(props).not.toHaveProperty('frameShadow');
    expect(props).not.toHaveProperty('scrollX');
  });

  it("a scroll area's bars come from its policies, not from the Group's names", () => {
    const props = mapIRWidget('scroll-area', { ...CHROME, verticalPolicy: 'always-off' })?.props;
    expect(props).toMatchObject({ scrollX: 'auto', scrollY: 'hidden' });
    for (const key of ['clipChildren', 'frameShape', 'frameShadow']) {
      expect(props).not.toHaveProperty(key);
    }
  });

  it.each(['pv-button', 'regular-button'])(
    '%s reads no showIcon: the Screen IR does not declare it there',
    (type) => {
      for (const source of [undefined, 'bob-converter', 'caqtdm-converter']) {
        expect(mapIRWidget(type, { showIcon: true }, source)?.props).not.toHaveProperty('showIcon');
        expect(
          mapIRWidget(type, { label: 'Go', showIcon: true }, source)?.props
        ).not.toHaveProperty('showIcon');
      }
    }
  );
});

describe('the caQtDM page and write-safety fields reach the widget under their IR names', () => {
  // The generic pass-through carries each field unchanged; later tasks read
  // these exact names off the widget props. Each case also runs under the
  // caQtDM source so no source default replaces a stated value.
  const pageChannel = {
    channel: 'loc://page',
    trigger: 'change',
    initialValue: 2,
    axis: 'row',
  };
  const selectsPage = { target: 'stack1', axis: 'column', offset: 1, page: 3 };
  const cases: readonly (readonly [type: string, field: string, value: unknown])[] = [
    ['tabs', 'pageChannel', pageChannel],
    ['tabs', 'pageGrid', { columns: 2 }],
    ['pv-radio-group', 'selectsPage', selectsPage],
    ['pv-enum-combobox', 'selectsPage', selectsPage],
    ['pv-button', 'selectsPage', selectsPage],
    ['pv-radio-group', 'firstState', 2],
    ['pv-radio-group', 'lastState', 5],
    ['pv-text-input', 'minValue', -1.5],
    ['pv-text-input', 'maxValue', 10],
    ['pv-text-input', 'limitsFromPV', true],
    ['pv-text-input', 'limitsFromPV', false],
    ['pv-enum-combobox', 'offeredStatesChannel', 'ca://MASK'],
    ['pv-slider', 'minSource', 'channel'],
    ['pv-slider', 'maxSource', 'stated'],
    ['pv-text-input', 'writesBlockedReason', 'Writes are blocked: hidden page.'],
    ['pv-button', 'writesBlockedReason', 'Writes are blocked: hidden page.'],
    ['pv-radio-group', 'writesBlockedReason', 'Writes are blocked: hidden page.'],
    ['pv-enum-combobox', 'writesBlockedReason', 'Writes are blocked: hidden page.'],
    ['pv-slider', 'writesBlockedReason', 'Writes are blocked: hidden page.'],
    ['pv-spinbox', 'writesBlockedReason', 'Writes are blocked: hidden page.'],
    ['regular-button', 'writesBlockedReason', 'Writes are blocked: hidden page.'],
  ];

  it.each(cases)('%s carries %s unchanged', (type, field, value) => {
    for (const source of [undefined, 'caqtdm-converter']) {
      const mapped = mapIRWidget(type, { pv: 'ca://X', [field]: value }, source);
      expect(mapped?.props[field], `${type}.${field} (${source ?? 'native'})`).toEqual(value);
    }
  });

  it('carries the fields by reference, not as a reshaped copy', () => {
    const props = mapIRWidget('tabs', { pageChannel, pageGrid: { columns: 3 } })?.props;
    expect(props?.pageChannel).toBe(pageChannel);
    expect(props?.pageGrid).toEqual({ columns: 3 });
  });

  it('keeps the slider min/max → minValue/maxValue rename beside the passed-through sources', () => {
    const renamed = mapIRWidget('pv-slider', {
      pv: 'ca://X',
      min: 0,
      max: 5,
      minSource: 'stated',
      maxSource: 'channel',
    })?.props;
    expect(renamed).toMatchObject({
      minValue: 0,
      maxValue: 5,
      minSource: 'stated',
      maxSource: 'channel',
    });
    expect(renamed).not.toHaveProperty('min');
    expect(renamed).not.toHaveProperty('max');
  });

  it('adds none of these fields when the IR leaves them out', () => {
    const fields = [
      'selectsPage',
      'pageChannel',
      'pageGrid',
      'firstState',
      'lastState',
      'minValue',
      'maxValue',
      'limitsFromPV',
      'offeredStatesChannel',
      'minSource',
      'maxSource',
      'writesBlockedReason',
    ];
    for (const type of [
      'tabs',
      'pv-radio-group',
      'pv-enum-combobox',
      'pv-button',
      'pv-text-input',
    ]) {
      for (const source of [undefined, 'caqtdm-converter']) {
        const props = mapIRWidget(type, { pv: 'ca://X' }, source)?.props ?? {};
        for (const field of fields) expect(props, `${type}.${field}`).not.toHaveProperty(field);
      }
    }
  });

  it('consumes none of these fields in the manifest, so ir-map.json is unchanged by them', () => {
    const m = irMapManifest();
    for (const type of ['tabs', 'pv-enum-combobox', 'pv-button', 'pv-text-input']) {
      for (const field of [
        'selectsPage',
        'pageChannel',
        'pageGrid',
        'offeredStatesChannel',
        'minValue',
        'maxValue',
        'writesBlockedReason',
      ]) {
        expect(m[type].consumes, `${type}.${field}`).not.toContain(field);
      }
    }
    expect(m['pv-radio-group'].verbatim).toBe(true);
  });
});

describe('the data widgets: waveform-table, live-image, waterfall-plot', () => {
  it('maps each onto its runtime widget, its props through as the IR names them', () => {
    expect(irRuntimeType('waveform-table')).toBe('WaveformTable');
    expect(irRuntimeType('live-image')).toBe('LiveImage');
    expect(irRuntimeType('waterfall-plot')).toBe('WaterfallPlot');

    const table = mapIRWidget('waveform-table', {
      pv: 'T:WAVE',
      rows: 2,
      columns: 3,
      format: 'hex',
      rowLabels: ['a', 'b'],
      editable: true,
    });
    expect(table?.type).toBe('WaveformTable');
    expect(table?.props).toMatchObject({
      pv: 'T:WAVE',
      rows: 2,
      columns: 3,
      format: 'hex',
      rowLabels: ['a', 'b'],
      editable: true,
    });
    expect(table?.props).not.toHaveProperty('pvName');

    const image = mapIRWidget('live-image', {
      pv: 'C:DATA',
      widthChannel: 'C:W',
      heightChannel: 'C:H',
      encoding: 'rgb8',
      roiReadChannels: ['C:X', 'C:Y'],
      roiWriteChannels: ['C:X1', 'C:Y1', 'C:X2', 'C:Y2'],
      roiWriteType: 'corners',
    });
    expect(image?.type).toBe('LiveImage');
    expect(image?.props).toMatchObject({
      pv: 'C:DATA',
      widthChannel: 'C:W',
      heightChannel: 'C:H',
      encoding: 'rgb8',
      roiReadChannels: ['C:X', 'C:Y'],
      roiWriteChannels: ['C:X1', 'C:Y1', 'C:X2', 'C:Y2'],
      roiWriteType: 'corners',
    });
    expect(image?.props).not.toHaveProperty('pvName');

    const waterfall = mapIRWidget('waterfall-plot', {
      pv: 'W:WAVE',
      countChannel: 'W:N',
      rows: 50,
    });
    expect(waterfall?.type).toBe('WaterfallPlot');
    expect(waterfall?.props).toMatchObject({ pv: 'W:WAVE', countChannel: 'W:N', rows: 50 });
    expect(waterfall?.props).not.toHaveProperty('pvName');
  });

  it('are verbatim manifest entries that consume nothing', () => {
    const m = irMapManifest();
    for (const type of ['waveform-table', 'live-image', 'waterfall-plot']) {
      expect(m[type], type).toEqual({ consumes: [], verbatim: true });
    }
  });

  it('carry the registry name and category, a description and no children', () => {
    expect(irMetaFor('waveform-table', 'WaveformTable')).toMatchObject({
      displayName: 'Waveform Table',
      category: 'display',
      supportsChildren: false,
    });
    expect(irMetaFor('live-image', 'LiveImage')).toMatchObject({
      displayName: 'Live Image',
      category: 'chart',
      supportsChildren: false,
    });
    expect(irMetaFor('waterfall-plot', 'WaterfallPlot')).toMatchObject({
      displayName: 'Waterfall Plot',
      category: 'chart',
      supportsChildren: false,
    });
    for (const type of ['waveform-table', 'live-image', 'waterfall-plot']) {
      expect(IR_DESCRIPTIONS[type], type).toMatch(/\S/);
    }
  });
});
