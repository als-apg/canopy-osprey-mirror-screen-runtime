// The xy-plot alignGroup: a caCartesianPlot's `alignGroup` (caQtDM's
// `CartesianPlotsVerticalAlign`) reaches the XYPlot widget through mapIRWidget
// as stated, a number or a macro the screen's macros resolve; a PyDM or Phoebus
// xy-plot without it maps as before. The plots of one window share the groups;
// the width itself is XYPlot.test.ts's.

import { createElement } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { mapIRWidget } from './irMap.js';
import { ScreenRenderer } from './ScreenRenderer.js';

const CURVES = [{ x_channel: 'SIM:X', y_channel: 'SIM:Y' }];

describe('xy-plot alignGroup through mapIRWidget', () => {
  it('passes a numeric alignGroup as stated', () => {
    for (const source of [undefined, 'caqtdm-converter']) {
      const stated = { curves: CURVES, alignGroup: 2 };
      const m = mapIRWidget('xy-plot', stated, source);
      expect(m?.type).toBe('XYPlot');
      expect(m?.props).toMatchObject(stated);
    }
  });

  it('passes a macro alignGroup as stated, for the screen macros to resolve', () => {
    const stated = { curves: CURVES, alignGroup: '$(GROUP)' };
    expect(mapIRWidget('xy-plot', stated, 'caqtdm-converter')?.props).toMatchObject(stated);
  });

  it('maps a PyDM xy-plot without the field unchanged', () => {
    const stated = {
      title: 'Orbit',
      curves: [{ name: 'a', x_channel: null, y_channel: 'ca://Y', lineStyle: 1, symbol: 'o' }],
      xAxis: { name: 'Axis X', label: 'pos', autoRange: true },
      yAxes: [{ name: 'Axis 1', label: null, autoRange: true }],
    };
    const m = mapIRWidget('xy-plot', stated, 'pydm-converter');
    expect(m?.props).toEqual(stated);
    expect(m?.props).not.toHaveProperty('alignGroup');
  });

  it('maps a Phoebus xy-plot without the field unchanged', () => {
    const stated = {
      title: 'Phoebus',
      curves: [{ x_channel: 'pva://X', y_channel: 'pva://Y', color: '#0000ff' }],
      yAxes: [{ name: 'y', autoRange: true }],
    };
    const m = mapIRWidget('xy-plot', stated, 'bob-converter');
    expect(m?.props).toEqual(stated);
    expect(m?.props).not.toHaveProperty('alignGroup');
  });
});

// One window is the top screen with every screen it includes: the screen
// renderer marks the top screen's root, the plots of an included screen draw
// inside it, and a second rendered screen is a window of its own.

let service: MockPVService;
beforeAll(() => registerBuiltinWidgets());
beforeEach(() => {
  service = new MockPVService();
  service.connect();
});
afterEach(() => {
  cleanup();
  service.disconnect();
});

function wrap(children: ReactNode) {
  return createElement(PVServiceProvider, { service, children });
}

function plot(id: string, x: number): WidgetNode {
  return {
    id,
    type: 'xy-plot',
    props: { curves: [{ x_channel: 'SIM:X', y_channel: 'SIM:Y' }], alignGroup: 1 },
    geometry: { x, y: 0, width: 150, height: 100 },
  } as WidgetNode;
}

function doc(id: string, children: WidgetNode[]): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id,
    metadata: {
      title: id,
      source: { type: 'caqtdm-converter' },
      size: { width: 400, height: 300 },
    },
    macros: [],
    root: {
      id: `${id}-root`,
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 400, height: 300 },
      children,
    },
  } as ScreenJSON;
}

const windowOf = (el: Element) => el.closest('[data-canopy-window]');

describe('xy-plot align group: the window', () => {
  it('puts a plot of an included screen in the window of the screen including it', async () => {
    const child = doc('child', [plot('inner', 0)]);
    const top = doc('top', [
      plot('outer', 0),
      {
        id: 'embed',
        type: 'embedded-display',
        props: { file: 'child.screen.json' },
        geometry: { x: 0, y: 150, width: 300, height: 120 },
      } as WidgetNode,
    ]);
    const resolveScreen = () => Promise.resolve(child);
    const { container } = render(
      wrap(createElement(ScreenRenderer, { screen: top, resolveScreen }))
    );
    await screen.findByTestId('embedded-screen');
    const outer = container.querySelector('[data-node-id="outer"]')!;
    const inner = await screen.findByText(
      (_, el) => el?.getAttribute('data-node-id')?.endsWith('inner') ?? false
    );
    const root = screen.getByTestId('screen-root');
    expect(windowOf(outer)).toBe(root);
    expect(windowOf(inner)).toBe(root);
  });

  it('makes each rendered screen a window of its own', () => {
    const { container } = render(
      wrap(
        createElement(
          'div',
          null,
          createElement(ScreenRenderer, { screen: doc('a', [plot('pa', 0)]) }),
          createElement(ScreenRenderer, { screen: doc('b', [plot('pb', 0)]) })
        )
      )
    );
    const a = windowOf(container.querySelector('[data-node-id="pa"]')!);
    const b = windowOf(container.querySelector('[data-node-id="pb"]')!);
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(a).not.toBe(b);
  });
});
