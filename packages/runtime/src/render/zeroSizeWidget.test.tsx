// A Qt widget with no width or no height paints nothing: Qt clips a widget's
// painting to its rect, and an empty rect is never painted (QWidget::rect,
// QWidgetPrivate::drawWidget). CameraExpert's w-044, a caTextEntry 0 wide,
// shows nothing in caQtDM; its web control, which keeps a least size of its
// own, must not show a square at the box's corner either. Other sources keep
// their boxes as before.

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';

beforeAll(() => {
  registerBuiltinWidgets();
});

afterEach(() => {
  cleanup();
});

function doc(type: string, children: WidgetNode[]): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'top',
    metadata: {
      title: 'top',
      source: { type },
      size: { width: 400, height: 300 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 400, height: 300 },
      children,
    },
  } as ScreenJSON;
}

const entry = (id: string, width: number, height: number): WidgetNode =>
  ({
    id,
    type: 'pv-text-input',
    props: { pvName: 'CAM:CAMROI_X_START' },
    geometry: { x: 0, y: 0, width, height },
  }) as WidgetNode;

function wrapper(id: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`[data-node-id="${id}"]`);
  if (!el) throw new Error(`no node ${id}`);
  return el;
}

function show(type: string, nodes: WidgetNode[]) {
  const service = new MockPVService();
  service.connect();
  render(
    <PVServiceProvider service={service}>
      <ScreenRenderer screen={doc(type, nodes)} />
    </PVServiceProvider>
  );
}

describe('a Qt widget of no width or height', () => {
  it('caQtDM: draws nothing outside its empty box; a sized one is not cut', () => {
    show('caqtdm-converter', [
      entry('w-044', 0, 15),
      entry('flat', 120, 0),
      entry('sized', 120, 15),
    ]);
    expect(wrapper('w-044').style.overflow).toBe('hidden');
    expect(wrapper('flat').style.overflow).toBe('hidden');
    expect(wrapper('sized').style.overflow).toBe('');
    // Still mounted: its channel is read as in caQtDM, where the widget exists.
    expect(wrapper('w-044').getAttribute('data-pv')).toBe('CAM:CAMROI_X_START');
  });

  it('another source does not cut at its empty box', () => {
    show('hand-authored', [entry('zero', 0, 15)]);
    expect(wrapper('zero').style.overflow).toBe('');
  });
});
