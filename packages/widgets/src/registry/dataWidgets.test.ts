// The data widgets reach the renderer and other packages through the
// widget registry, WIDGET_CATALOG and the package index: a widget missing from
// any of the three renders as nothing or cannot be imported by name.
import { describe, it, expect } from 'vitest';
import * as widgets from '../index.js';
import { widgetRegistry } from './WidgetRegistry.js';
import { registerBuiltinWidgets } from './registerBuiltins.js';
import { ALL_WIDGET_TYPES, WIDGET_CATALOG } from '../types.js';
import { WaveformTable } from '../tables/WaveformTable.js';
import { PVTable } from '../tables/PVTable.js';
import { LiveImage } from '../image/LiveImage.js';
import { WaterfallPlot } from '../image/WaterfallPlot.js';
import { AnalogClock } from '../drawing/AnalogClock.js';
import {
  COPY_CSV_LABEL,
  PASTE_CSV_LABEL,
  createTableMenuHandle,
  isTableMenuHandle,
} from '../tables/tableMenuBridge.js';

describe('package index exports the data widgets', () => {
  it.each([
    ['WaveformTable', WaveformTable],
    ['LiveImage', LiveImage],
    ['WaterfallPlot', WaterfallPlot],
    ['PVTable', PVTable],
    ['AnalogClock', AnalogClock],
  ] as const)('exports %s', (name, component) => {
    expect((widgets as Record<string, unknown>)[name]).toBe(component);
  });

  it('exports the table-menu bridge the renderer hands each table', () => {
    expect(widgets.createTableMenuHandle).toBe(createTableMenuHandle);
    expect(widgets.isTableMenuHandle).toBe(isTableMenuHandle);
    expect(widgets.COPY_CSV_LABEL).toBe(COPY_CSV_LABEL);
    expect(widgets.PASTE_CSV_LABEL).toBe(PASTE_CSV_LABEL);
    const handle: widgets.TableMenuHandle = widgets.createTableMenuHandle();
    expect(widgets.isTableMenuHandle(handle)).toBe(true);
  });
});

describe('WIDGET_CATALOG lists the data widgets', () => {
  it('lists WaveformTable beside PVTable as an indicator', () => {
    expect(WIDGET_CATALOG.indicators).toContain('WaveformTable');
    expect(WIDGET_CATALOG.indicators).toContain('PVTable');
  });

  it('lists LiveImage and WaterfallPlot as charts', () => {
    expect(WIDGET_CATALOG.charts).toContain('LiveImage');
    expect(WIDGET_CATALOG.charts).toContain('WaterfallPlot');
  });

  it.each(['WaveformTable', 'LiveImage', 'WaterfallPlot'] as const)(
    '%s is one of ALL_WIDGET_TYPES',
    (type) => {
      expect(ALL_WIDGET_TYPES).toContain(type);
    }
  );
});

describe('registerBuiltinWidgets registers the data widgets', () => {
  registerBuiltinWidgets();

  it.each([
    ['WaveformTable', WaveformTable, 'display'],
    ['LiveImage', LiveImage, 'chart'],
    ['WaterfallPlot', WaterfallPlot, 'chart'],
  ] as const)('registers %s with its component', (type, component, category) => {
    const def = widgetRegistry.get(type);
    expect(def).toBeDefined();
    expect(def!.component).toBe(component);
    expect(def!.category).toBe(category);
  });

  const keys = (type: 'WaveformTable' | 'LiveImage' | 'WaterfallPlot') =>
    widgetRegistry.get(type)!.propsSchema.map((s) => s.key);

  it('lists the waveform table props an editor can set', () => {
    expect(keys('WaveformTable')).toEqual(
      expect.arrayContaining([
        'pv',
        'rows',
        'columns',
        'format',
        'precision',
        'precisionFromPV',
        'alignment',
        'columnWidth',
        'alarmSensitive',
        'editable',
      ])
    );
    const format = widgetRegistry
      .get('WaveformTable')!
      .propsSchema.find((s) => s.key === 'format')!;
    expect(format.options!.map((o) => o.value)).toEqual([
      'decimal',
      'exponential',
      'compact',
      'hex',
      'octal',
      'string',
    ]);
  });

  it('lists the live image props an editor can set', () => {
    expect(keys('LiveImage')).toEqual(
      expect.arrayContaining([
        'pv',
        'widthChannel',
        'heightChannel',
        'encoding',
        'packing',
        'colorMap',
        'levels',
        'minLevel',
        'maxLevel',
        'fit',
        'simpleView',
        'roiReadType',
        'roiWriteType',
      ])
    );
  });

  it('lists the waterfall plot props an editor can set', () => {
    expect(keys('WaterfallPlot')).toEqual(
      expect.arrayContaining([
        'pv',
        'countChannel',
        'count',
        'rows',
        'updateMode',
        'periodMs',
        'colorMap',
        'intensityFromPV',
        'intensityMin',
        'intensityMax',
        'title',
        'showGrid',
      ])
    );
  });

  it('declares no prop key twice', () => {
    for (const type of ['WaveformTable', 'LiveImage', 'WaterfallPlot'] as const) {
      const k = keys(type);
      expect(new Set(k).size).toBe(k.length);
    }
  });
});
