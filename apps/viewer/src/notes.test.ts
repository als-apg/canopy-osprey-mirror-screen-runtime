// Notes on the data: which nodes the `item: note` mark names, how many a
// screen draws (its embeds included), and the one choice that shows them.

import { beforeEach, describe, expect, it } from 'vitest';
import type { ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { countNotes, isNote, resetNotes, setNotesShown, useNotesShown } from './notes.js';
import { act, renderHook } from '@testing-library/react';

function node(id: string, comment?: string, children?: WidgetNode[]): WidgetNode {
  return {
    id,
    type: children ? 'group' : 'text-label',
    props: { text: id },
    geometry: { x: 0, y: 0, width: 10, height: 10 },
    ...(comment === undefined ? {} : { meta: { comment } }),
    ...(children ? { children } : {}),
  };
}

function screen(id: string, children: WidgetNode[]): ScreenJSON {
  return {
    schemaVersion: '1.1',
    kind: 'screen',
    id,
    metadata: { title: id, source: { type: 'hand-authored' }, size: { width: 99, height: 99 } },
    macros: [],
    root: {
      id: `${id}-root`,
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 99, height: 99 },
      children,
    },
  } as unknown as ScreenJSON;
}

beforeEach(() => resetNotes());

describe('isNote', () => {
  it.each([
    ['the mark alone', 'item: note'],
    ['the mark beside other items', 'layer: back; item: note'],
    ['the mark before other items', 'item: note; frame: w-0017'],
    ['the mark on a line of its own', 'Drawn from located_in\nitem: note'],
    ['the mark with no space', 'item:note'],
  ])('takes %s', (_what, comment) => {
    expect(isNote(node('n', comment))).toBe(true);
  });

  it.each([
    ['another item value', 'item: legend'],
    ['a longer value', 'item: notes'],
    ['a value that goes on', 'item: note-taking'],
    ['a key that ends in item', 'subitem: note'],
    ['a hyphenated key', 'line-item: note'],
    ['other items only', 'layer: back; frame: w-0017'],
    ['an empty comment', ''],
  ])('leaves %s', (_what, comment) => {
    expect(isNote(node('n', comment))).toBe(false);
  });

  it('leaves a node with no comment', () => {
    expect(isNote(node('n'))).toBe(false);
  });
});

describe('countNotes', () => {
  it('counts the notes of the screen and of the screens it embeds', async () => {
    const embedded = screen('e', [node('e-note', 'item: note'), node('e-plain')]);
    const top = screen('top', [
      node('note', 'layer: over; item: note'),
      node('legend', 'item: legend'),
      node('plain'),
      {
        id: 'embed',
        type: 'embedded-display',
        props: { file: 'e.screen.json' },
        geometry: { x: 0, y: 0, width: 50, height: 50 },
      },
    ]);
    const resolveScreen = (ref: string) =>
      ref === 'e.screen.json' ? Promise.resolve(embedded) : Promise.reject(new Error(ref));
    expect(await countNotes(top, { resolveScreen })).toBe(2);
    expect(await countNotes(top)).toBe(1);
  });

  it('counts a note inside another note once', async () => {
    const top = screen('top', [node('outer', 'item: note', [node('inner', 'item: note')])]);
    expect(await countNotes(top)).toBe(1);
  });

  it('counts a note that holds an embed once, the notes of the embedded screen left out', async () => {
    const embedded = screen('e', [node('e-note', 'item: note')]);
    const embed = {
      id: 'embed',
      type: 'embedded-display',
      props: { file: 'e.screen.json' },
      geometry: { x: 0, y: 0, width: 50, height: 50 },
    };
    const top = screen('top', [{ ...node('outer', 'item: note', []), children: [embed] }]);
    const resolveScreen = (ref: string) =>
      ref === 'e.screen.json' ? Promise.resolve(embedded) : Promise.reject(new Error(ref));
    expect(await countNotes(top, { resolveScreen })).toBe(1);
  });

  it('does not count a note that is never drawn (visible: false)', async () => {
    const hidden = { ...node('hidden', 'item: note'), props: { text: 'x', visible: false } };
    expect(await countNotes(screen('top', [hidden]))).toBe(0);
  });

  it('is zero for a screen with no notes', async () => {
    expect(await countNotes(screen('top', [node('plain'), node('l', 'item: legend')]))).toBe(0);
  });
});

describe('the choice to show notes', () => {
  it('is off at first and tells every reader when it changes', () => {
    const one = renderHook(() => useNotesShown());
    const two = renderHook(() => useNotesShown());
    expect(one.result.current).toBe(false);
    act(() => setNotesShown(true));
    expect(one.result.current).toBe(true);
    expect(two.result.current).toBe(true);
  });
});
