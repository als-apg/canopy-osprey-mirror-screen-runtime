// A caQtDM screen's titled group box is a plain QGroupBox (caQtDM has no
// subclass): Qt's QCommonStyle::subControlRect(CC_GroupBox) moves only the top
// of SC_GroupBoxFrame down, by half the title height, so the frame's top line
// runs through the middle of the title while left, right and bottom stay at
// the box's edge. A Phoebus or PyDM group box draws as before (frame inset on
// all four sides, Phoebus's GroupRepresentation).

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import { ScreenRenderer } from './ScreenRenderer.js';

function group(props: Record<string, PropertyValue>): WidgetNode {
  return {
    id: 'g',
    type: 'group-box',
    props,
    geometry: { x: 0, y: 0, width: 200, height: 80 },
    children: [],
  };
}

function doc(source: string, node: WidgetNode): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'groups',
    metadata: { title: 'g', source: { type: source }, size: { width: 220, height: 100 } },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { backgroundColor: '#bbbbbb' },
      geometry: { x: 0, y: 0, width: 220, height: 100 },
      children: [node],
    },
  };
}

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

function show(source: string, node: WidgetNode) {
  render(
    <PVServiceProvider service={service}>
      <ScreenRenderer screen={doc(source, node)} />
    </PVServiceProvider>
  );
  const title = screen.getByText('Beam');
  return { title, frame: title.parentElement as HTMLElement };
}

const BOX = { title: 'Beam', foregroundColor: '#ff0000', lineColor: '#0000ff', fontSize: 14 };

describe('a caQtDM group box', () => {
  it('keeps the frame at the box edge on the left, right and bottom', () => {
    const { frame } = show('caqtdm-converter', group(BOX));
    expect(frame.tagName).toBe('FIELDSET');
    expect(frame.style.left).toBe('0px');
    expect(frame.style.right).toBe('0px');
    expect(frame.style.bottom).toBe('0px');
    expect(frame.style.top).toBe('0px');
    expect(frame.style.inset).not.toBe('9px');
  });

  it('runs the top line through the middle of a title one title height tall', () => {
    // 2 + floor(1.2 * 14) = 18: the fieldset draws its top border through the
    // legend's middle, 9 px down, half the title height.
    const { title } = show('caqtdm-converter', group(BOX));
    expect(title.tagName).toBe('LEGEND');
    expect(title.style.height).toBe('18px');
    expect(title.style.color).toBe('rgb(255, 0, 0)');
  });

  it('keeps the frame in its line colour', () => {
    const { frame } = show('caqtdm-converter', group(BOX));
    expect(frame.style.borderColor).toBe('rgb(0, 0, 255)');
  });

  it('a title bar is untouched by the look', () => {
    show('caqtdm-converter', group({ ...BOX, titleStyle: 'bar' }));
    expect(screen.getByText('Beam').tagName).toBe('DIV');
  });
});

describe('a group box from another source', () => {
  for (const source of ['bob-converter', 'ui-converter']) {
    it(`${source}: the frame still sits half the title height inside every edge`, () => {
      const { frame, title } = show(source, group(BOX));
      expect(frame.style.inset).toBe('9px');
      expect(title.style.marginLeft).toBe('8px');
    });

    it(`${source}: a stated groupFrame draws no caQtDM look`, () => {
      const { frame } = show(source, group({ ...BOX, groupFrame: 'qt' }));
      expect(frame.style.inset).toBe('9px');
    });
  }
});
