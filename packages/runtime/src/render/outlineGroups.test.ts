// The outlines of nearly coincident siblings whose `visible` rule has no
// answer are drawn once, around all of their boxes (ND-106).

import { describe, expect, it } from 'vitest';
import { OutlineGroupStore, nearlySameBox } from './outlineGroups.js';

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe('nearlySameBox', () => {
  it('the same box, or one a few pixels off: yes', () => {
    expect(nearlySameBox(box(0, 0, 100, 20), box(0, 0, 100, 20))).toBe(true);
    expect(nearlySameBox(box(432, 143, 120, 20), box(436, 145, 118, 20))).toBe(true);
  });

  it('two of nearly one size, one a little larger (CameraExpert w-110, w-111): yes', () => {
    expect(nearlySameBox(box(1250, 179, 175, 31), box(1250, 182, 206, 38))).toBe(true);
  });

  it('a small box inside a much larger one: no, each is its own mark', () => {
    expect(nearlySameBox(box(0, 0, 200, 50), box(10, 10, 50, 20))).toBe(false);
  });

  it('side by side, touching or overlapping a little: no', () => {
    expect(nearlySameBox(box(0, 0, 100, 20), box(100, 0, 100, 20))).toBe(false);
    expect(nearlySameBox(box(0, 0, 100, 20), box(50, 0, 100, 20))).toBe(false);
    expect(nearlySameBox(box(0, 0, 100, 20), box(0, 30, 100, 20))).toBe(false);
  });

  it('an empty box: no', () => {
    expect(nearlySameBox(box(0, 0, 0, 20), box(0, 0, 100, 20))).toBe(false);
  });
});

describe('OutlineGroupStore', () => {
  it('one member draws, around every box of its group; the top-most, then left-most', () => {
    const store = new OutlineGroupStore();
    store.set('p', 'w-114', box(469, 146, 100, 20));
    store.set('p', 'w-115', box(432, 143, 140, 22));
    store.set('p', 'w-116', box(460, 144, 110, 22));
    for (const id of ['w-114', 'w-115', 'w-116']) {
      expect(store.drawn('p', id, box(0, 0, 1, 1))).toEqual({
        drawer: 'w-115',
        box: box(432, 143, 140, 23),
      });
    }
  });

  it('groups through chains of nearly same pairs', () => {
    const store = new OutlineGroupStore();
    store.set('p', 'a', box(0, 0, 100, 20));
    store.set('p', 'b', box(10, 0, 100, 20));
    store.set('p', 'c', box(20, 0, 100, 20));
    expect(nearlySameBox(box(0, 0, 100, 20), box(20, 0, 100, 20))).toBe(true);
    store.set('p', 'd', box(30, 0, 100, 20));
    expect(store.drawn('p', 'd', box(0, 0, 1, 1))).toEqual({
      drawer: 'a',
      box: box(0, 0, 130, 20),
    });
  });

  it('other parents and boxes apart stay apart', () => {
    const store = new OutlineGroupStore();
    store.set('p', 'a', box(0, 0, 100, 20));
    store.set('q', 'b', box(0, 0, 100, 20));
    store.set('p', 'c', box(0, 40, 100, 20));
    expect(store.drawn('p', 'a', box(0, 0, 1, 1)).drawer).toBe('a');
    expect(store.drawn('q', 'b', box(0, 0, 1, 1)).drawer).toBe('b');
    expect(store.drawn('p', 'c', box(0, 0, 1, 1))).toEqual({
      drawer: 'c',
      box: box(0, 40, 100, 20),
    });
  });

  it('a member that leaves hands the outline back; only its parent hears of it', () => {
    const store = new OutlineGroupStore();
    let heard = 0;
    let other = 0;
    store.subscribe('p', () => heard++);
    store.subscribe('q', () => other++);
    store.set('p', 'a', box(0, 0, 100, 20));
    store.set('p', 'b', box(2, 2, 100, 20));
    expect(store.drawn('p', 'b', box(2, 2, 100, 20)).drawer).toBe('a');
    store.delete('p', 'a');
    expect(store.drawn('p', 'b', box(2, 2, 100, 20))).toEqual({
      drawer: 'b',
      box: box(2, 2, 100, 20),
    });
    expect(heard).toBe(3);
    expect(other).toBe(0);
    // The same box again changes nothing.
    store.set('p', 'b', box(2, 2, 100, 20));
    expect(heard).toBe(3);
  });

  it('a member not registered yet draws its own box', () => {
    expect(new OutlineGroupStore().drawn('p', 'a', box(1, 2, 3, 4))).toEqual({
      drawer: 'a',
      box: box(1, 2, 3, 4),
    });
  });

  it('names each member of a group with its reason, the drawer first; a lone member none of its own', () => {
    const store = new OutlineGroupStore();
    store.set('p', 'w-115', box(432, 143, 140, 22), 'lost');
    store.set('p', 'w-114', box(469, 146, 100, 20), 'refused');
    store.set('p', 'w-1', box(0, 300, 50, 20), 'lost');
    expect(store.members('p', 'w-114')).toEqual([
      { id: 'w-115', reason: 'lost' },
      { id: 'w-114', reason: 'refused' },
    ]);
    expect(store.members('p', 'w-1')).toEqual([{ id: 'w-1', reason: 'lost' }]);
    expect(store.members('p', 'w-9')).toEqual([]);
  });
});
