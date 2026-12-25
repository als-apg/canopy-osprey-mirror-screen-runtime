// A group's chrome as Phoebus draws it: the title in the group's foreground
// and font, the frame in its line colour, the box filled with its background.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import { ScreenRenderer } from './ScreenRenderer.js';

function group(type: string, props: Record<string, PropertyValue>): WidgetNode {
  return { id: 'g', type, props, geometry: { x: 0, y: 0, width: 200, height: 80 }, children: [] };
}

function doc(node: WidgetNode): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'groups',
    metadata: { title: 'g', source: { type: 'bob-converter' }, size: { width: 220, height: 100 } },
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

function show(node: WidgetNode) {
  render(
    <PVServiceProvider service={service}>
      <ScreenRenderer screen={doc(node)} />
    </PVServiceProvider>
  );
}

const BOX = {
  title: 'Beam',
  foregroundColor: '#ff0000',
  lineColor: '#0000ff',
  backgroundColor: '#bbbbbb',
  fontSize: 14,
  fontWeight: 'bold',
};

describe('a group box', () => {
  it('draws its title in its foreground and font', () => {
    show(group('group-box', BOX));
    const title = screen.getByText('Beam');
    expect(title.tagName).toBe('LEGEND');
    expect(title.style.color).toBe('rgb(255, 0, 0)');
    expect(title.style.fontSize).toBe('14px');
    expect(title.style.fontWeight).toBe('bold');
  });

  it('draws its frame in its line colour, half the title height inside the box', () => {
    show(group('group-box', BOX));
    const frame = screen.getByText('Beam').parentElement as HTMLElement;
    expect(frame.tagName).toBe('FIELDSET');
    expect(frame.style.borderColor).toBe('rgb(0, 0, 255)');
    // 2 + floor(1.2 * 14) = 18: the frame sits 9 px in, the title starts 18 px in.
    expect(frame.style.inset).toBe('9px');
    expect(screen.getByText('Beam').style.marginLeft).toBe('8px');
  });

  it('fills the box with its background', () => {
    show(group('group-box', BOX));
    const box = screen.getByText('Beam').parentElement!.parentElement as HTMLElement;
    expect(box.style.backgroundColor).toBe('rgb(187, 187, 187)');
  });

  it('draws the frame in the foreground when it has no line colour', () => {
    show(group('group-box', { title: 'Beam', foregroundColor: '#ff0000' }));
    const frame = screen.getByText('Beam').parentElement as HTMLElement;
    expect(frame.style.borderColor).toBe('rgb(255, 0, 0)');
  });
});

describe('a title-bar group', () => {
  it('puts the title in a bar filled with the line colour', () => {
    show(group('group-box', { ...BOX, titleStyle: 'bar' }));
    const bar = screen.getByText('Beam');
    expect(bar.tagName).toBe('DIV');
    expect(bar.style.color).toBe('rgb(255, 0, 0)');
    expect(bar.style.backgroundColor).toBe('rgb(0, 0, 255)');
    expect(bar.style.height).toBe('18px');
    expect((bar.parentElement as HTMLElement).style.borderTopColor).toBe('rgb(0, 0, 255)');
  });
});

describe('an untitled group', () => {
  it('with a line colour draws a frame at the box edge', () => {
    const { container } = render(
      <PVServiceProvider service={service}>
        <ScreenRenderer screen={doc(group('group', { lineColor: '#0000ff' }))} />
      </PVServiceProvider>
    );
    const frames = [...container.querySelectorAll<HTMLElement>('[aria-hidden]')].filter(
      (el) => el.style.borderTopStyle === 'solid'
    );
    expect(frames).toHaveLength(1);
    expect(frames[0].style.borderTopColor).toBe('rgb(0, 0, 255)');
  });

  it('without one draws nothing', () => {
    const { container } = render(
      <PVServiceProvider service={service}>
        <ScreenRenderer screen={doc(group('group', {}))} />
      </PVServiceProvider>
    );
    const frames = [...container.querySelectorAll<HTMLElement>('[aria-hidden]')].filter(
      (el) => el.style.borderTopStyle === 'solid'
    );
    expect(frames).toHaveLength(0);
  });
});

describe('a Qt frame', () => {
  it('draws its edge in its line colour and fills its box, never as the Group draws a group', () => {
    const { container } = render(
      <PVServiceProvider service={service}>
        <ScreenRenderer
          screen={doc(
            group('frame', {
              shape: 'panel',
              shadow: 'raised',
              lineWidth: 2,
              lineColor: '#808080',
              backgroundColor: '#0000ff',
            })
          )}
        />
      </PVServiceProvider>
    );
    expect(container.querySelector('fieldset')).toBeNull();
    const edge = container.querySelector<HTMLElement>('[data-frame-shape="panel"]')!;
    expect(edge.style.borderTopWidth).toBe('2px');
    expect(edge.style.borderTopColor).toBe('rgb(192, 192, 192)');
    expect(edge.style.borderBottomColor).toBe('rgb(64, 64, 64)');
    const fill = container.querySelector<HTMLElement>('[data-frame-fill]')!;
    expect(fill.style.backgroundColor).toBe('rgb(0, 0, 255)');
    // The Group's own box stays unfilled: the fill is the frame's.
    expect((fill.parentElement as HTMLElement).style.backgroundColor).toBe('transparent');
  });
});
