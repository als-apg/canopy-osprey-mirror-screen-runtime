// A prop the IR leaves unstated means what the screen's source tool draws:
// the renderer hands each node its screen's source type, so the mapping can
// fill in that tool's default, while a native screen keeps the widget set's.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';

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

function doc(sourceType: string, child: WidgetNode): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 's',
    metadata: { title: 's', source: { type: sourceType }, size: { width: 600, height: 600 } },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 600, height: 600 },
      children: [child],
    },
  };
}

function draw(sourceType: string, child: WidgetNode): HTMLElement {
  const { container } = render(
    <PVServiceProvider service={service}>
      <ScreenRenderer screen={doc(sourceType, child)} />
    </PVServiceProvider>
  );
  return container.querySelector(`[data-node-id="${child.id}"]`) as HTMLElement;
}

describe('a line with no points', () => {
  // wmsignal_toolbox_resize's empty caPolyLine.
  const polyline: WidgetNode = {
    id: 'w-010',
    type: 'line',
    props: { lineStyle: 'solid' },
    geometry: { x: 380, y: 400, width: 150, height: 150 },
  };

  it('draws nothing on a converted caQtDM screen', () => {
    const path = draw('caqtdm-converter', polyline).querySelector('svg path');
    expect(path?.getAttribute('d')).toBe('');
  });

  it('draws the builder default on a native screen', () => {
    const path = draw('builder', polyline).querySelector('svg path');
    expect(path?.getAttribute('d')).toBe('M 0 0 L 150 150');
  });
});

describe('an image with no stretch mode', () => {
  // tests' caimage: pvss2.jpg in a 366×146 box.
  const image: WidgetNode = {
    id: 'w-066',
    type: 'image-view',
    props: { src: 'pvss2.jpg' },
    geometry: { x: 0, y: 0, width: 366, height: 146 },
  };

  it('fills its box on a caQtDM screen', () => {
    expect(draw('caqtdm-converter', image).querySelector('img')?.style.objectFit).toBe('fill');
  });

  it('keeps its aspect ratio elsewhere', () => {
    expect(draw('bob-converter', image).querySelector('img')?.style.objectFit).toBe('contain');
  });
});

describe('a launcher button with no label', () => {
  // tests' cashellcommand: no label, a 170×70 box.
  const shell: WidgetNode = {
    id: 'w-740',
    type: 'shell-command-button',
    props: { fontSize: 56 },
    geometry: { x: 0, y: 0, width: 170, height: 70 },
  };
  const related: WidgetNode = {
    id: 'w-4',
    type: 'related-display-button',
    props: { file: 'a.screen.json' },
    geometry: { x: 0, y: 0, width: 170, height: 70 },
  };

  it('draws its icon on a caQtDM screen', () => {
    // A caShellCommand's icon is a badge, where caQtDM draws exclamation.png
    // (cashellcommand.cpp:30; ND-108).
    expect(draw('caqtdm-converter', shell).querySelector('button img')).not.toBeNull();
    cleanup();
    // A caRelatedDisplay's is a folder, where caQtDM draws fileopen.png
    // (carelateddisplay.cpp:30).
    expect(draw('caqtdm-converter', related).querySelector('button img')).not.toBeNull();
  });

  it('stays blank on a Phoebus screen', () => {
    expect(draw('bob-converter', related).querySelector('button svg')).toBeNull();
  });
});

describe('a readout with an exponential format', () => {
  // A 56.5656 readout in exponential with two decimals.
  const readout = (props: Record<string, unknown>): WidgetNode => ({
    id: 'w-200',
    type: 'pv-label',
    props: {
      pv: 'TEST:EXP',
      format: 'exponential',
      precision: 2,
      precisionFromPV: false,
      showUnits: false,
      ...props,
    },
    geometry: { x: 0, y: 0, width: 200, height: 30 },
  });

  function shown(sourceType: string, props: Record<string, unknown> = {}): string {
    const node = draw(sourceType, readout(props));
    act(() => service.put('TEST:EXP', 56.5656));
    return node.textContent ?? '';
  }

  it('writes printf on a caQtDM screen that states no exponent form', () => {
    expect(shown('caqtdm-converter')).toContain('5.66e+01');
  });

  it("keeps a caQtDM screen's stated short form", () => {
    expect(shown('caqtdm-converter', { exponentForm: 'short' })).toContain('5.66E1');
  });

  it('keeps a stated printf on a screen from another source', () => {
    expect(shown('bob-converter', { exponentForm: 'printf' })).toContain('5.66e+01');
    cleanup();
    expect(shown('builder', { exponentForm: 'printf' })).toContain('5.66e+01');
  });

  it('writes the short form elsewhere when the node states none', () => {
    expect(shown('bob-converter')).toContain('5.66E1');
  });
});
