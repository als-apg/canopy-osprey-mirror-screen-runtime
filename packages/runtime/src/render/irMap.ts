// IR widget type → renderable widget mapping for the runtime.
//
// Ported from the builder's src/editor/import/irWidgetMap.ts (the IR ↔ SB
// contract), trimmed to the rendering direction: no editor actions, no
// import report. Each entry maps an IR node's type + props bag onto a widget
// registry type and its component props; keys not consumed by the mapper
// pass through verbatim so newer-than-runtime props survive.
//
// NOT handled here (the renderer special-cases them before lookup):
//  - `absolute-canvas` → a chrome-less positioned container (no component)
//  - `embedded-display` → recursive screen embedding
//  - `macro-chooser` → the macro chooser (macroChooser.tsx), which replaces a
//    macro of the top screen and can reload it
//  - `unknown-widget` and any unmapped IR type → labeled placeholder box
//
// `related-display-button` renders as a plain button; its open-display action
// runs through `dispatchActions` like any widget action.
//
// `irMapManifest()` publishes this table (plus the two renderer-native types)
// as data: which IR props each type consumes and whether it copies its props
// through verbatim. `serializeIrMapManifest()` adds each type's editor
// metadata from irMeta.ts and is checked in as `packages/runtime/ir-map.json`
// (regenerate with `node scripts/emit-ir-map.ts`). The viewer build ships it
// as `dist/ir-map.json`, which slaclab/canopy reads as its widget catalog
// when it packages the viewer.
//
// Two deliberate deviations from the builder's table, both because the
// unified live components are the single render target here:
//  - `pv-button`'s `pv` maps to `controlPV` (what CarbonPVButton writes),
//    not `pvName` (which it ignores);
//  - a button `label` also populates `onLabel`/`offLabel` so the authored
//    text is what CarbonPVButton actually shows.

import type { WidgetProps, WidgetType } from '@slaclab/canopy-screen-widgets';
import { isFormulaRef } from '../formulaRef.js';
import type { IrMeta } from './irMeta.js';
import { applySourceLooks, withSourceDefaults } from './sources.js';

type IRProps = Record<string, unknown>;
type PropMapper = (ir: IRProps, props: WidgetProps) => void;

interface TypeMapEntry {
  type: WidgetType;
  map: PropMapper;
  /** IR prop keys this mapper reads; the generic pass-through skips these. */
  consumes: readonly string[];
}

export interface MappedWidget {
  type: WidgetType;
  props: WidgetProps;
}

// ── Coercion helpers (mirror the builder's) ─────────────────────────────────

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}
function num(v: unknown): number | undefined {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}
function bool(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined;
}
/** A list of strings; any other entry is an empty string, so positions are kept. */
function strings(v: unknown): string[] | undefined {
  return Array.isArray(v) ? v.map((s) => (typeof s === 'string' ? s : '')) : undefined;
}

function put(props: WidgetProps, key: string, value: unknown): void {
  if (value !== undefined) props[key] = value;
}

/** An IR scrollbar policy as the CSS overflow that draws it. */
function scrollPolicy(v: unknown): 'scroll' | 'hidden' | 'auto' {
  return v === 'always-on' ? 'scroll' : v === 'always-off' ? 'hidden' : 'auto';
}

/** The frame shapes and shadows the Screen IR's frame declares. */
const FRAME_SHAPES: readonly string[] = [
  'box',
  'panel',
  'styled-panel',
  'win-panel',
  'horizontal-line',
  'vertical-line',
  'no-frame',
];
const FRAME_SHADOWS: readonly string[] = ['plain', 'raised', 'sunken'];

/** A width in px: a number at least 0. */
function width(v: unknown): number | undefined {
  const n = num(v);
  return n !== undefined && Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** `v` when it is one of the `values` an IR enumeration declares. */
function declared(values: readonly string[], v: unknown): string | undefined {
  return typeof v === 'string' && values.includes(v) ? v : undefined;
}

const FOREGROUND = ['foregroundColor', 'backgroundColor', 'borderColor', 'fontSize', 'fontFamily'];
function copyAppearance(ir: IRProps, props: WidgetProps): void {
  for (const k of FOREGROUND) put(props, k, ir[k]);
}

/** Copy every IR prop through verbatim, under its own key. */
function copyVerbatim(ir: IRProps, props: WidgetProps): void {
  for (const [k, v] of Object.entries(ir)) put(props, k, v);
}

/**
 * Copy every IR prop through verbatim, with the builder's `pv` → `pvName`
 * hand-authoring tolerance for SB-native pv-flavored types.
 */
function copyPvFlavoredVerbatim(ir: IRProps, props: WidgetProps): void {
  for (const [k, v] of Object.entries(ir)) {
    if (k === 'pv' && typeof v === 'string' && ir.pvName === undefined) {
      put(props, 'pvName', v);
    } else {
      put(props, k, v);
    }
  }
}

const TYPE_MAP: Record<string, TypeMapEntry> = {
  'text-label': {
    type: 'StaticLabel',
    map: (ir, p) => {
      put(p, 'text', str(ir.text) ?? str(ir.label));
      if (ir.text !== undefined && ir.label !== undefined) put(p, 'label', ir.label);
      copyAppearance(ir, p);
    },
    consumes: ['text', 'label', ...FOREGROUND],
  },
  'pv-label': {
    type: 'PVTextDisplay',
    map: (ir, p) => {
      put(p, 'pvName', str(ir.pv));
      // Fallback shown by a static (channel-less) PyDMLabel with no PV bound.
      put(p, 'text', str(ir.text));
      put(p, 'format', ir.format);
      put(p, 'precision', num(ir.precision));
      put(p, 'showUnits', bool(ir.showUnits));
      // A formula:// formula channel carries no PV precision, so the authored
      // precision is the only source (EDM without limitsFromDb; PyDM's
      // precision-property fallback) unless the IR says otherwise.
      put(
        p,
        'precisionFromPV',
        bool(ir.precisionFromPV) ?? (isFormulaRef(ir.pv) ? false : undefined)
      );
      copyAppearance(ir, p);
    },
    consumes: ['pv', 'text', 'format', 'precision', 'showUnits', 'precisionFromPV', ...FOREGROUND],
  },
  'pv-text-input': {
    type: 'PVTextInput',
    map: (ir, p) => {
      put(p, 'pvName', str(ir.pv));
      put(p, 'align', str(ir.align));
      put(p, 'confirmOnWrite', bool(ir.confirmOnWrite));
      put(p, 'confirmMessage', str(ir.confirmMessage));
      copyAppearance(ir, p);
      put(p, 'precision', num(ir.precision));
      put(p, 'precisionFromPV', bool(ir.precisionFromPV));
      // "Writes on Enter": false names no key that writes (the entry is inert).
      put(p, 'writeOnEnter', bool(ir.writeOnEnter));
      put(p, 'showUnits', bool(ir.showUnits));
    },
    consumes: [
      'pv',
      'align',
      'confirmOnWrite',
      'confirmMessage',
      'precision',
      'precisionFromPV',
      'writeOnEnter',
      'showUnits',
      ...FOREGROUND,
    ],
  },
  'pv-button': {
    type: 'PVButton',
    map: (ir, p) => {
      // The runtime PVButton reads controlPV (multi-PV button); the IR's
      // `pv` is its control channel and `readbackPV` its state source.
      put(p, 'controlPV', str(ir.pv));
      put(p, 'readbackPV', str(ir.readbackPV));
      put(p, 'buttonType', str(ir.buttonType));
      put(p, 'label', str(ir.label));
      // Authored state labels win; a plain label populates both so the
      // authored text is what the button shows in either state.
      put(p, 'onLabel', str(ir.onLabel) ?? str(ir.label));
      put(p, 'offLabel', str(ir.offLabel) ?? str(ir.label));
      put(p, 'pressValue', ir.pressValue);
      put(p, 'releaseValue', ir.releaseValue);
      put(p, 'transparent', bool(ir.transparent));
      put(p, 'onImage', str(ir.onImage));
      put(p, 'offImage', str(ir.offImage));
    },
    consumes: [
      'pv',
      'readbackPV',
      'buttonType',
      'label',
      'onLabel',
      'offLabel',
      'pressValue',
      'releaseValue',
      'transparent',
      'onImage',
      'offImage',
    ],
  },
  'regular-button': {
    type: 'PVButton',
    map: (ir, p) => {
      put(p, 'label', str(ir.label));
      if (ir.label !== undefined) {
        put(p, 'onLabel', str(ir.label));
        put(p, 'offLabel', str(ir.label));
      }
      put(p, 'pressValue', ir.pressValue);
      put(p, 'releaseValue', ir.releaseValue);
      put(p, 'transparent', bool(ir.transparent));
      // A channel it shows state and alarm of; a click never writes it.
      put(p, 'readbackPV', str(ir.readbackPV));
    },
    consumes: ['label', 'pressValue', 'releaseValue', 'transparent', 'readbackPV'],
  },
  'related-display-button': {
    type: 'PVButton',
    map: (ir, p) => {
      put(p, 'label', str(ir.label));
      if (ir.label !== undefined) {
        put(p, 'onLabel', str(ir.label));
        put(p, 'offLabel', str(ir.label));
      }
      put(p, 'showIcon', bool(ir.showIcon));
    },
    consumes: ['label', 'file', 'macros', 'showIcon'],
  },
  // No browser analog for spawning a process; degrade to a labeled (inert)
  // button so the button and its label survive rather than becoming Unknown.
  'shell-command-button': {
    type: 'PVButton',
    map: (ir, p) => {
      put(p, 'label', str(ir.label));
      if (ir.label !== undefined) {
        put(p, 'onLabel', str(ir.label));
        put(p, 'offLabel', str(ir.label));
      }
      put(p, 'showIcon', bool(ir.showIcon));
    },
    consumes: ['label', 'command', 'showIcon'],
  },
  'pv-checkbox': {
    type: 'PVCheckbox',
    map: (ir, p) => {
      put(p, 'pvName', str(ir.pv));
      put(p, 'label', str(ir.label));
      put(p, 'foregroundColor', str(ir.foregroundColor));
      put(p, 'fontSize', num(ir.fontSize));
      put(p, 'fontWeight', ir.fontWeight);
      put(p, 'fontStyle', ir.fontStyle);
    },
    consumes: ['pv', 'label', 'foregroundColor', 'fontSize', 'fontWeight', 'fontStyle'],
  },
  'pv-enum-combobox': {
    type: 'PVDropdown',
    map: (ir, p) => put(p, 'pvName', str(ir.pv)),
    consumes: ['pv'],
  },
  'pv-slider': {
    type: 'PVSlider',
    map: (ir, p) => {
      put(p, 'pvName', str(ir.pv));
      put(p, 'minValue', num(ir.min));
      put(p, 'maxValue', num(ir.max));
      put(p, 'orientation', ir.orientation);
      put(p, 'showValueLabel', bool(ir.showValue));
      put(p, 'increment', num(ir.increment));
      put(p, 'showScale', bool(ir.showScale));
      put(p, 'limitsFromPV', bool(ir.limitsFromPV));
    },
    consumes: [
      'pv',
      'min',
      'max',
      'orientation',
      'showValue',
      'increment',
      'showScale',
      'limitsFromPV',
    ],
  },
  'pv-progress-bar': {
    type: 'PVProgressBar',
    map: (ir, p) => {
      put(p, 'pvName', str(ir.pv));
      put(p, 'minValue', num(ir.min));
      put(p, 'maxValue', num(ir.max));
      put(p, 'orientation', ir.orientation);
    },
    consumes: ['pv', 'min', 'max', 'orientation'],
  },
  'pv-byte-led': {
    type: 'PVByteIndicator',
    map: (ir, p) => {
      put(p, 'pvName', str(ir.pv));
      put(p, 'numBits', num(ir.numBits));
      put(p, 'startBit', num(ir.shift));
      put(p, 'bigEndian', bool(ir.bigEndian));
      put(p, 'onColor', str(ir.onColor));
      put(p, 'offColor', str(ir.offColor));
      put(p, 'orientation', ir.orientation);
      put(p, 'square', bool(ir.square));
      put(p, 'labels', strings(ir.labels));
      put(p, 'foregroundColor', str(ir.foregroundColor));
      put(p, 'fontSize', num(ir.fontSize));
      put(p, 'fontWeight', ir.fontWeight);
      put(p, 'fontStyle', ir.fontStyle);
    },
    consumes: [
      'pv',
      'numBits',
      'shift',
      'bigEndian',
      'onColor',
      'offColor',
      'orientation',
      'square',
      'labels',
      'foregroundColor',
      'fontSize',
      'fontWeight',
      'fontStyle',
    ],
  },
  'pv-led': {
    type: 'PVLed',
    map: (ir, p) => {
      put(p, 'pvName', str(ir.pv));
      put(p, 'bit', num(ir.bit));
      put(p, 'onColor', str(ir.onColor));
      put(p, 'offColor', str(ir.offColor));
    },
    consumes: ['pv', 'bit', 'onColor', 'offColor'],
  },
  'image-view': {
    type: 'ScreenImage',
    map: (ir, p) => {
      put(p, 'filename', str(ir.src));
      put(p, 'stretchMode', ir.stretchMode);
    },
    consumes: ['src', 'stretchMode'],
  },
  // Containers degrade to Group: children + z-order survive, chrome does not,
  // except a group-box's title, frame and fill, and a Qt frame's edge.
  // The Qt containers (frame, qwidget-container; only the Qt front ends emit
  // them) clip their children to their box, as every QWidget does.
  frame: {
    type: 'Group',
    map: (ir, p) => {
      p.layoutMode = 'absolute';
      p.clipChildren = true;
      // The edge and its fill, on the Group's frame-only props, so they never
      // become the Group's own edge or fill. An unstated shape is the spec's
      // default panel; a value the spec does not list draws no edge. Unstated
      // widths and colour keep Qt's defaults (1 px lines, the default palette).
      put(p, 'frameShape', ir.shape === undefined ? 'panel' : declared(FRAME_SHAPES, ir.shape));
      put(p, 'frameShadow', declared(FRAME_SHADOWS, ir.shadow));
      put(p, 'frameLineWidth', width(ir.lineWidth));
      put(p, 'frameMidLineWidth', width(ir.midLineWidth));
      put(p, 'frameLineColor', str(ir.lineColor));
      put(p, 'frameFill', str(ir.backgroundColor));
    },
    consumes: ['shape', 'shadow', 'lineWidth', 'midLineWidth', 'lineColor', 'backgroundColor'],
  },
  // The .ui converter's top-level QWidget wrapper (e.g. `centralwidget`);
  // without this entry its whole subtree becomes an Unknown placeholder.
  'qwidget-container': {
    type: 'Group',
    map: (_ir, p) => {
      p.layoutMode = 'absolute';
      p.clipChildren = true;
    },
    consumes: [],
  },
  'group-box': {
    type: 'Group',
    map: (ir, p) => {
      p.layoutMode = 'absolute';
      put(p, 'label', str(ir.title));
      put(p, 'foregroundColor', str(ir.foregroundColor));
      put(p, 'lineColor', str(ir.lineColor));
      put(p, 'backgroundColor', str(ir.backgroundColor));
      put(p, 'fontSize', num(ir.fontSize));
      put(p, 'fontWeight', ir.fontWeight);
      put(p, 'fontStyle', ir.fontStyle);
      put(p, 'titleStyle', ir.titleStyle);
    },
    consumes: [
      'title',
      'foregroundColor',
      'lineColor',
      'backgroundColor',
      'fontSize',
      'fontWeight',
      'fontStyle',
      'titleStyle',
    ],
  },
  // A QScrollArea: a viewport onto its content widget, with the scrollbars
  // its policies ask for (absent = as needed). The Group draws it inside
  // QScrollArea's own edge: the Screen IR declares no frame for it.
  'scroll-area': {
    type: 'Group',
    map: (ir, p) => {
      p.layoutMode = 'absolute';
      p.scrollX = scrollPolicy(ir.horizontalPolicy);
      p.scrollY = scrollPolicy(ir.verticalPolicy);
    },
    consumes: ['horizontalPolicy', 'verticalPolicy'],
  },
  tabs: {
    type: 'Group',
    map: (_ir, p) => {
      p.layoutMode = 'absolute';
    },
    consumes: [],
  },
  // ── Identity entries for SB-native types ──────────────────────────────────
  rectangle: { type: 'Rectangle', map: copyVerbatim, consumes: [] },
  ellipse: { type: 'Ellipse', map: copyVerbatim, consumes: [] },
  arc: { type: 'Arc', map: copyVerbatim, consumes: [] },
  line: { type: 'Line', map: copyVerbatim, consumes: [] },
  polygon: { type: 'Polygon', map: copyVerbatim, consumes: [] },
  group: { type: 'Group', map: copyVerbatim, consumes: [] },
  'pv-toggle': { type: 'PVToggle', map: copyPvFlavoredVerbatim, consumes: [] },
  'pv-radio-group': { type: 'PVRadioGroup', map: copyPvFlavoredVerbatim, consumes: [] },
  'pv-spinbox': { type: 'PVSpinbox', map: copyPvFlavoredVerbatim, consumes: [] },
  'pv-scrollbar': { type: 'PVScrollbar', map: copyPvFlavoredVerbatim, consumes: [] },
  'pv-tabs': { type: 'PVTabs', map: copyPvFlavoredVerbatim, consumes: [] },
  'pv-meter': { type: 'PVMeter', map: copyPvFlavoredVerbatim, consumes: [] },
  'pv-gauge': { type: 'PVGauge', map: copyPvFlavoredVerbatim, consumes: [] },
  'pv-tank': { type: 'PVTank', map: copyPvFlavoredVerbatim, consumes: [] },
  'pv-multi-state-led': { type: 'PVMultiStateLed', map: copyPvFlavoredVerbatim, consumes: [] },
  'strip-chart': { type: 'StripChart', map: copyVerbatim, consumes: [] },
  'pv-thermometer': { type: 'PVThermometer', map: copyPvFlavoredVerbatim, consumes: [] },
  // One row per `channels` item; `names`, `columnWidths` and the precision
  // and limit props pass through as the IR names them.
  'pv-table': { type: 'PVTable', map: copyVerbatim, consumes: [] },
  'analog-clock': { type: 'AnalogClock', map: copyPvFlavoredVerbatim, consumes: [] },
  // The data widgets read `pv` under that name (no `pvName` tolerance), and
  // their channel lists (`roiReadChannels`, `roiWriteChannels`) and label
  // arrays pass through as the IR names them.
  'waveform-table': { type: 'WaveformTable', map: copyVerbatim, consumes: [] },
  'live-image': { type: 'LiveImage', map: copyVerbatim, consumes: [] },
  'waterfall-plot': { type: 'WaterfallPlot', map: copyVerbatim, consumes: [] },
  // Curve/axis config passes through; WaveformPlot subscribes to each curve's channels.
  'waveform-plot': {
    type: 'WaveformPlot',
    map: (ir, p) => {
      put(p, 'title', str(ir.title));
      put(p, 'curves', ir.curves);
      put(p, 'yAxes', ir.yAxes);
      put(p, 'xLabels', ir.xLabels);
    },
    consumes: ['title', 'curves', 'yAxes', 'xLabels'],
  },
  // Scalar PVs gathered into arrays: each curve lists one channel per sample.
  // `xValues` gives each sample slot its place on the x axis; without it the
  // samples stand at equal steps. `xRange` (`[lowest, highest]`) fixes the x
  // axis of a plot with `xValues`.
  'pv-array-plot': {
    type: 'PVArrayPlot',
    map: (ir, p) => {
      put(p, 'title', str(ir.title));
      put(p, 'curves', ir.curves);
      put(p, 'yAxes', ir.yAxes);
      put(p, 'xLabels', ir.xLabels);
      put(p, 'xValues', ir.xValues);
      put(p, 'xRange', ir.xRange);
      put(p, 'mode', str(ir.mode));
      put(p, 'scale', num(ir.scale));
    },
    consumes: ['title', 'curves', 'yAxes', 'xLabels', 'xValues', 'xRange', 'mode', 'scale'],
  },
  // Scatter/XY curves (PyDM-shaped): each curve pairs an x and a y channel.
  'xy-plot': {
    type: 'XYPlot',
    map: (ir, p) => {
      put(p, 'title', str(ir.title));
      put(p, 'curves', ir.curves);
      put(p, 'xAxis', ir.xAxis);
      put(p, 'yAxes', ir.yAxes);
      put(p, 'showLegend', bool(ir.showLegend));
      put(p, 'foregroundColor', str(ir.foregroundColor));
      put(p, 'backgroundColor', str(ir.backgroundColor));
    },
    consumes: [
      'title',
      'curves',
      'xAxis',
      'yAxes',
      'showLegend',
      'foregroundColor',
      'backgroundColor',
    ],
  },
};

/**
 * Widget props that only a mapper sets: the viewer's own Qt container chrome
 * (clipping, scrolling, a frame's edge) and a button's launch icon. The
 * Screen IR declares none of them except where an IR type consumes one
 * (shell-command-button's showIcon), so a node's own value for one is dropped
 * before mapping and never reaches the widget through the pass-through.
 */
const MAPPER_ONLY: Partial<Record<WidgetType, readonly string[]>> = {
  Group: [
    'clipChildren',
    'scrollX',
    'scrollY',
    'frameShape',
    'frameShadow',
    'frameLineWidth',
    'frameMidLineWidth',
    'frameLineColor',
    'frameFill',
  ],
  PVButton: ['showIcon'],
};

/** The Group's fill, frame line, title and title font. */
const GROUP_CHROME: readonly string[] = [
  'label',
  'foregroundColor',
  'lineColor',
  'backgroundColor',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'titleStyle',
];

/**
 * Per IR type, Group props the Screen IR does not declare for it: the Qt
 * containers declare none of the Group's chrome (a group-box, a group and a
 * tab widget declare theirs), so a node's own value for one is dropped
 * before mapping. A Qt frame's `lineColor` and `backgroundColor` are its
 * own edge colour and fill, which its mapper hands to the frame, so a frame
 * never draws through the Group's edge or fill.
 */
const UNDECLARED: Readonly<Record<string, readonly string[]>> = {
  frame: GROUP_CHROME.filter((key) => key !== 'lineColor' && key !== 'backgroundColor'),
  'qwidget-container': GROUP_CHROME,
  'scroll-area': GROUP_CHROME,
};

/**
 * `irProps` without the {@link MAPPER_ONLY} keys `entry` does not consume
 * and the {@link UNDECLARED} keys of `type`.
 */
function withoutMapperOnly(type: string, entry: TypeMapEntry, irProps: IRProps): IRProps {
  const drop = [
    ...(MAPPER_ONLY[entry.type] ?? []).filter((key) => !entry.consumes.includes(key)),
    ...(UNDECLARED[type] ?? []),
  ].filter((key) => key in irProps);
  if (drop.length === 0) return irProps;
  const kept = { ...irProps };
  for (const key of drop) delete kept[key];
  return kept;
}

// IR alarm flags → the widget set's names. The IR (widget registry qtPropMap)
// calls PyDM's alarmSensitiveContent `alarmSensitive` (EDM fgAlarm) and
// alarmSensitiveBorder `alarmBorder`. Translated only when present — the
// render mode owns the defaults — and an explicit widget-named prop wins.
const ALARM_ALIASES: readonly (readonly [irKey: string, widgetKey: string])[] = [
  ['alarmSensitive', 'alarmSensitiveContent'],
  ['alarmBorder', 'alarmSensitiveBorder'],
];

/**
 * Map an IR node's type + (macro-resolved, rule-patched) props onto a widget
 * registry type + component props. Returns undefined for IR types with no
 * mapping (`unknown-widget` included) — the renderer shows a placeholder.
 * `source` is the screen's `metadata.source.type`: what its tool draws for
 * a prop the node leaves unstated (sources.ts) is filled in first, and the
 * looks the viewer takes from the source alone are set last.
 */
export function mapIRWidget(
  type: string,
  stated: Record<string, unknown>,
  source?: string
): MappedWidget | undefined {
  const entry = TYPE_MAP[type];
  if (!entry) return undefined;
  const irProps = withoutMapperOnly(type, entry, withSourceDefaults(type, stated, source));

  const props: WidgetProps = {};
  entry.map(irProps, props);

  const aliased: string[] = [];
  for (const [irKey, widgetKey] of ALARM_ALIASES) {
    const flag = bool(irProps[irKey]);
    if (flag === undefined) continue;
    aliased.push(irKey);
    if (!(widgetKey in props) && irProps[widgetKey] === undefined) props[widgetKey] = flag;
  }

  const consumed = entry.consumes;
  for (const [key, value] of Object.entries(irProps)) {
    if (!consumed.includes(key) && !aliased.includes(key) && !(key in props)) props[key] = value;
  }
  applySourceLooks(type, irProps, props, source);
  return { type: entry.type, props };
}

export interface IrMapManifestEntry {
  /** IR prop keys the runtime reads for this type. */
  consumes: string[];
  /** True when every IR prop is copied through verbatim (SB-native identity types). */
  verbatim: boolean;
}

/**
 * Types the renderer draws itself before the TYPE_MAP lookup (see
 * ScreenRenderer): the keys are the props it reads for each.
 */
const RENDERER_NATIVE: Record<string, readonly string[]> = {
  'absolute-canvas': ['backgroundColor'],
  'embedded-display': ['file', 'macros', 'resize'],
  'macro-chooser': [
    'macroName',
    'entry',
    'choices',
    'pv',
    'reloadOnChange',
    'addsMissingMacro',
    'nameChannel',
    'valueChannel',
    'indexChannel',
  ],
};

/**
 * The IR types this runtime renders, keyed by IR type, sorted for a stable
 * diff: the consumed prop keys and whether the entry copies props verbatim.
 */
export function irMapManifest(): Record<string, IrMapManifestEntry> {
  const all: Record<string, IrMapManifestEntry> = {};
  for (const [type, entry] of Object.entries(TYPE_MAP)) {
    all[type] = {
      consumes: [...new Set(entry.consumes)],
      verbatim: entry.map === copyVerbatim || entry.map === copyPvFlavoredVerbatim,
    };
  }
  for (const [type, consumes] of Object.entries(RENDERER_NATIVE)) {
    all[type] = { consumes: [...consumes], verbatim: false };
  }
  const sorted: Record<string, IrMapManifestEntry> = {};
  for (const type of Object.keys(all).sort()) sorted[type] = all[type];
  return sorted;
}

/** The runtime widget type an IR type renders as; undefined for renderer-native and unmapped types. */
export function irRuntimeType(irType: string): WidgetType | undefined {
  return TYPE_MAP[irType]?.type;
}

/** One `ir-map.json` entry: the manifest fields plus the type's editor metadata. */
export type IrMapFileEntry = IrMapManifestEntry & IrMeta;

/** Looks up an IR type's editor metadata (irMeta.ts's `irMetaFor`). */
export type IrMetaLookup = (irType: string, runtimeType?: WidgetType) => IrMeta;

/**
 * The manifest with every entry's editor metadata, keyed and sorted as
 * `irMapManifest()`. The lookup is passed in rather than imported so this
 * module keeps type-only imports, which `scripts/emit-ir-map.ts` relies on to
 * run under plain `node`.
 */
export function irMapFile(metaFor: IrMetaLookup): Record<string, IrMapFileEntry> {
  const file: Record<string, IrMapFileEntry> = {};
  for (const [type, entry] of Object.entries(irMapManifest())) {
    const meta = metaFor(type, irRuntimeType(type));
    file[type] = {
      ...entry,
      displayName: meta.displayName,
      description: meta.description,
      category: meta.category,
      supportsChildren: meta.supportsChildren,
    };
  }
  return file;
}

/** The exact text of the checked-in `ir-map.json`. */
export function serializeIrMapManifest(metaFor: IrMetaLookup): string {
  return `${JSON.stringify(irMapFile(metaFor), null, 2)}\n`;
}
