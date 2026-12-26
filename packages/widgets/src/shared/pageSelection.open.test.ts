// The pages a host asks a reopened screen for: the page store gives each to its
// container once, now or when the container's screen instance is there.

import { describe, expect, it, vi } from 'vitest';
import { PageSelectionStore } from './pageSelection.js';
import type { PageSpec } from './pageSelection.js';

const TOP: PageSpec = { pages: 3, activeTab: 0 };
const specs = (spec: PageSpec = TOP) => new Map([['t', spec]]);
const asked = (page: number, key = '#t') => new Map([[key, page]]);

describe('the pages a host asks for', () => {
  it('show from the first drawing on, before the instance is bound', () => {
    const store = new PageSelectionStore(asked(2));
    expect(store.shown('', 'one', 't', TOP)).toBe(2);
    store.bind('', 'one', specs());
    expect(store.shown('', 'one', 't', TOP)).toBe(2);
  });

  it('move a container that is there already, at each request', () => {
    const store = new PageSelectionStore();
    store.bind('', 'one', specs());
    const heard = vi.fn();
    store.subscribe(heard);
    store.open(asked(1));
    expect(store.shown('', 'one', 't', TOP)).toBe(1);
    expect(heard).toHaveBeenCalledTimes(1);
    store.click('', 'one', 't', TOP, 0);
    store.open(asked(1));
    expect(store.shown('', 'one', 't', TOP)).toBe(1);
  });

  it('are used once: another document or other macros open on the first page', () => {
    const store = new PageSelectionStore(asked(2));
    store.bind('', 'one', specs());
    store.bind('', 'two', specs());
    expect(store.shown('', 'two', 't', TOP)).toBe(0);
    store.bind('', 'one', specs());
    expect(store.shown('', 'one', 't', TOP)).toBe(0);
  });

  it('wait for an embedded screen that loads later', () => {
    const store = new PageSelectionStore();
    store.bind('', 'one', specs());
    store.open(asked(1, '/0:emb#t'));
    expect(store.shown('', 'one', 't', TOP)).toBe(0);
    store.bind('/0:emb', 'child', specs());
    expect(store.shown('/0:emb', 'child', 't', TOP)).toBe(1);
  });

  it.each([-1, 3, 1.5])('ignore %d, which is no page', (page) => {
    const store = new PageSelectionStore(asked(page));
    store.bind('', 'one', specs());
    expect(store.shown('', 'one', 't', TOP)).toBe(0);
  });

  it('set the row and the column of a grid too', () => {
    const grid: PageSpec = { pages: 6, activeTab: 0, columns: 3 };
    const store = new PageSelectionStore(asked(5));
    store.bind('', 'one', specs(grid));
    expect(store.position('', 'one', 't', grid)).toEqual({ shown: 5, row: 1, column: 2 });
  });

  it('give way to the page channel, a sender and a click afterwards', () => {
    const spec: PageSpec = {
      ...TOP,
      channel: { channel: 'P', trigger: 'change', initialValue: 0, axis: 'page' },
    };
    const store = new PageSelectionStore(asked(2));
    store.bind('', 'one', specs(spec));
    // The channel holds what the container opened on: no change, no move.
    store.sample('', 'one', 't', spec, { connected: true, value: 0 });
    expect(store.shown('', 'one', 't', spec)).toBe(2);
    store.sample('', 'one', 't', spec, { connected: true, value: 1 });
    expect(store.shown('', 'one', 't', spec)).toBe(1);
    store.select('', 'one', 't', spec, 2);
    expect(store.shown('', 'one', 't', spec)).toBe(2);
    store.click('', 'one', 't', spec, 0);
    expect(store.shown('', 'one', 't', spec)).toBe(0);
  });
});
