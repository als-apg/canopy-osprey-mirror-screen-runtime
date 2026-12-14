// The sidebar's section order: the operator's arrangement over the default,
// sections the arrangement does not name keeping their default neighbours,
// moves that keep the place of a section not shown now, and one stored value
// per page that survives a reload.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SECTION_ORDER_STORAGE_NAME,
  getSectionOrder,
  mergeOrder,
  moveSection,
  orderedSections,
  placeSection,
  readSectionOrder,
  resetSectionOrderStore,
  sectionOrderKey,
  setSectionOrder,
  subscribeSectionOrder,
} from './sectionOrder.js';

vi.hoisted(() => {
  let usable = false;
  try {
    usable = typeof globalThis.localStorage?.getItem === 'function';
  } catch {
    // Treat a throwing getter as unusable.
  }
  if (usable) return;
  const store = new Map<string, string>();
  const memory = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, String(value)),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  };
  for (const target of [globalThis, globalThis.window]) {
    if (target)
      Object.defineProperty(target, 'localStorage', { value: memory, configurable: true });
  }
});

const DEFAULT = ['tools', 'drafts', 'pinned', 'recent', 'browse'];

beforeEach(() => {
  localStorage.clear();
  resetSectionOrderStore();
});

afterEach(() => {
  localStorage.clear();
  resetSectionOrderStore();
});

describe('mergeOrder', () => {
  it('keeps the primary order and slots each other id after its secondary predecessor', () => {
    expect(mergeOrder(['b', 'a'], ['a', 'x', 'b', 'y'])).toEqual(['b', 'y', 'a', 'x']);
  });

  it('puts an id with no placed predecessor first', () => {
    expect(mergeOrder(['b'], ['x', 'b'])).toEqual(['x', 'b']);
  });

  it('never repeats an id', () => {
    expect(mergeOrder(['a', 'a', 'b'], ['b', 'a'])).toEqual(['a', 'b']);
  });
});

describe('orderedSections', () => {
  it('is the default without a stored order', () => {
    expect(orderedSections(DEFAULT, [])).toEqual(DEFAULT);
  });

  it('follows the stored order and ignores ids not shown', () => {
    expect(orderedSections(DEFAULT, ['browse', 'gone', 'tools'])).toEqual([
      'browse',
      'tools',
      'drafts',
      'pinned',
      'recent',
    ]);
  });

  it('puts a section the order does not name after its default predecessor', () => {
    const shown = ['tools', 'drafts', 'pinned', 'collection:new', 'browse'];
    expect(orderedSections(shown, ['browse', 'drafts', 'pinned', 'tools'])).toEqual([
      'browse',
      'drafts',
      'pinned',
      'collection:new',
      'tools',
    ]);
  });
});

describe('placeSection', () => {
  it('moves a section in front of another', () => {
    expect(placeSection([], DEFAULT, 'browse', 'drafts')).toEqual([
      'tools',
      'browse',
      'drafts',
      'pinned',
      'recent',
    ]);
  });

  it('moves a section to the end', () => {
    expect(placeSection([], DEFAULT, 'tools', null)).toEqual([
      'drafts',
      'pinned',
      'recent',
      'browse',
      'tools',
    ]);
  });

  it('keeps the place of a section not shown now', () => {
    const stored = ['tools', 'drafts', 'pinned', 'recent', 'browse'];
    const shown = ['tools', 'drafts', 'pinned', 'browse'];
    expect(placeSection(stored, shown, 'browse', 'drafts')).toEqual([
      'tools',
      'browse',
      'drafts',
      'pinned',
      'recent',
    ]);
  });
});

describe('moveSection', () => {
  it('moves a section one place up or down among the shown ones', () => {
    expect(moveSection([], DEFAULT, 'pinned', -1)).toEqual([
      'tools',
      'pinned',
      'drafts',
      'recent',
      'browse',
    ]);
    expect(moveSection([], DEFAULT, 'pinned', 1)).toEqual([
      'tools',
      'drafts',
      'recent',
      'pinned',
      'browse',
    ]);
  });

  it('leaves the order alone at either end', () => {
    expect(moveSection([], DEFAULT, 'tools', -1)).toEqual(DEFAULT);
    expect(moveSection([], DEFAULT, 'browse', 1)).toEqual(DEFAULT);
  });
});

describe('the stored order', () => {
  it('is stored under the page key and read back after a reload', () => {
    setSectionOrder(['browse', 'tools']);
    expect(JSON.parse(localStorage.getItem(sectionOrderKey()) ?? 'null')).toEqual([
      'browse',
      'tools',
    ]);
    resetSectionOrderStore();
    expect(getSectionOrder()).toEqual(['browse', 'tools']);
    expect(sectionOrderKey()).toContain(SECTION_ORDER_STORAGE_NAME);
  });

  it('reads anything but a list of strings as no order', () => {
    localStorage.setItem(sectionOrderKey(), '{"a":1}');
    expect(readSectionOrder()).toEqual([]);
    localStorage.setItem(sectionOrderKey(), 'not json');
    expect(readSectionOrder()).toEqual([]);
    localStorage.setItem(sectionOrderKey(), '["a",2,"b"]');
    expect(readSectionOrder()).toEqual(['a', 'b']);
  });

  it('tells its subscribers of a change', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeSectionOrder(listener);
    setSectionOrder(['tools']);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    setSectionOrder(['browse']);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('holds a change the storage refuses for this page view', () => {
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    try {
      setSectionOrder(['browse', 'tools']);
      expect(getSectionOrder()).toEqual(['browse', 'tools']);
    } finally {
      spy.mockRestore();
    }
  });
});
