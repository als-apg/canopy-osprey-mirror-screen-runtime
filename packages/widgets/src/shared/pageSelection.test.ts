// The page-selection store: one entry per container of a screen instance,
// made at first use from the container's spec.

import { describe, expect, it } from 'vitest';
import { PageSelectionStore, pageChannelOf, pageSpecOf } from './pageSelection.js';

const live = (value: number) => ({ connected: true, value });

describe('pageSpecOf', () => {
  it('reads pages, a grid and a page channel, with their defaults', () => {
    expect(
      pageSpecOf({
        tabs: ['a', 'b', 'c'],
        activeTab: 9,
        pageGrid: { columns: 2 },
        pageChannel: { channel: ' X ', trigger: 'rise' },
      })
    ).toEqual({
      pages: 3,
      activeTab: 2,
      columns: 2,
      channel: { channel: 'X', trigger: 'rise', initialValue: 0, axis: 'page' },
    });
    expect(pageSpecOf({})).toBeUndefined();
    expect(pageSpecOf({ tabs: ['a'], pageGrid: { columns: 0 } })?.columns).toBeUndefined();
  });

  it('a page channel with no channel or an unknown trigger is none', () => {
    expect(pageChannelOf({ pageChannel: { channel: '', trigger: 'change' } })).toBeUndefined();
    expect(pageChannelOf({ pageChannel: { channel: 'X', trigger: 'sometimes' } })).toBeUndefined();
  });
});

describe('PageSelectionStore', () => {
  const spec = pageSpecOf({
    tabs: ['a', 'b', 'c'],
    pageChannel: { channel: 'X', trigger: 'change' },
  })!;

  it('keeps one entry per instance and container', () => {
    const store = new PageSelectionStore();
    store.sample('/0:e', 't', 'n', spec, live(2));
    expect(store.shown('/0:e', 't', 'n', spec)).toBe(2);
    expect(store.shown('/1:e', 't', 'n', spec)).toBe(0);
  });

  it('notifies only when the page shown changes', () => {
    const store = new PageSelectionStore();
    let calls = 0;
    store.subscribe(() => (calls += 1));
    store.sample('', 't', 'n', spec, live(1));
    store.sample('', 't', 'n', spec, live(1.2));
    store.sample('', 't', 'n', spec, { connected: false, value: 2 });
    store.sample('', 't', 'n', spec, { connected: true, value: Number.NaN });
    expect(calls).toBe(1);
  });

  it('rounds half away from zero for rise and fall', () => {
    const rise = pageSpecOf({ tabs: ['a', 'b'], pageChannel: { channel: 'X', trigger: 'rise' } })!;
    const store = new PageSelectionStore();
    store.sample('', 't', 'r', rise, live(0.49));
    expect(store.shown('', 't', 'r', rise)).toBe(0);
    store.sample('', 't', 'r', rise, live(1.5)); // rounds to 2: no edge
    store.sample('', 't', 'r', rise, live(-0.5)); // rounds to -1
    store.sample('', 't', 'r', rise, live(0.5)); // -1 -> 1: no edge
    expect(store.shown('', 't', 'r', rise)).toBe(0);
  });

  it('a new token for an instance drops its entries; the same token keeps them', () => {
    const store = new PageSelectionStore();
    store.bind('', 'a');
    store.sample('', 'a', 'n', spec, live(2));
    store.bind('', 'a');
    expect(store.shown('', 'a', 'n', spec)).toBe(2);
    store.bind('', 'b');
    store.bind('', 'a');
    expect(store.shown('', 'a', 'n', spec)).toBe(0);
  });

  it('a row or column of a container with no grid is ignored', () => {
    const store = new PageSelectionStore();
    store.select('', 't', 'n', spec, 1, 'row');
    expect(store.shown('', 't', 'n', spec)).toBe(0);
  });
});

describe('a page channel at open', () => {
  // caQtDM's calc takes its initialValue as its previous value
  // (setInitialValue writes thisValue, cacalc.h:115-116), so the open's own
  // setValue(initialValue) finds no edge (cacalc.cpp:110-121).
  const paged = (trigger: string, initialValue: number) =>
    pageSpecOf({
      tabs: ['a', 'b', 'c'],
      activeTab: 2,
      pageChannel: { channel: 'X', trigger, initialValue },
    })!;

  for (const trigger of ['rise', 'fall']) {
    for (const initialValue of [0, 1, 2]) {
      it(`${trigger} with initialValue ${initialValue} selects nothing: activeTab stays`, () => {
        const store = new PageSelectionStore();
        expect(store.shown('', 't', 'n', paged(trigger, initialValue))).toBe(2);
      });
    }
  }

  it('rise with initialValue 1 needs a 0 to 1 edge after the open', () => {
    const rise = paged('rise', 1);
    const store = new PageSelectionStore();
    store.sample('', 't', 'n', rise, live(1));
    expect(store.shown('', 't', 'n', rise)).toBe(2);
    store.sample('', 't', 'n', rise, live(0));
    store.sample('', 't', 'n', rise, live(1));
    expect(store.shown('', 't', 'n', rise)).toBe(1);
  });

  it('fall with initialValue 1: a first sample of 0 is the edge, page 0', () => {
    const fall = paged('fall', 1);
    const store = new PageSelectionStore();
    store.sample('', 't', 'n', fall, live(0));
    expect(store.shown('', 't', 'n', fall)).toBe(0);
  });

  it('first selects trunc(initialValue) at open and never again', () => {
    const first = paged('first', 1.7);
    const store = new PageSelectionStore();
    expect(store.shown('', 't', 'n', first)).toBe(1);
    store.sample('', 't', 'n', first, live(0));
    expect(store.shown('', 't', 'n', first)).toBe(1);
  });

  it('change selects trunc(initialValue) at open, then follows the channel', () => {
    const change = paged('change', 1.7);
    const store = new PageSelectionStore();
    expect(store.shown('', 't', 'n', change)).toBe(1);
    store.sample('', 't', 'n', change, live(1.2));
    expect(store.shown('', 't', 'n', change)).toBe(1);
    store.sample('', 't', 'n', change, live(0));
    expect(store.shown('', 't', 'n', change)).toBe(0);
  });
});
