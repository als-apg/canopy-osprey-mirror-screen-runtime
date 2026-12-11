// screenPlaces: what a loaded screen's page teaches about itself and its
// tabs, the context after a title, the tooltip, the stored record across a
// reload and its cap.

import './test/memoryStorage.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StatedPage } from './pageTabs.js';
import { EMPTY_PAGE } from './pageTabs.js';
import {
  MAX_PLACES,
  PLACES_STORAGE_NAME,
  learnPage,
  placeContext,
  placeText,
  placeTooltip,
  resetPlaces,
  screenOfDocument,
  screenPlace,
  subscribePlaces,
} from './screenPlaces.js';
import { storageKey } from './storageScope.js';

const doc = (id: string) => `library/screens/${id}.screen.json`;

const PATH = [
  { label: 'Facility overview', path: doc('gen/home') },
  { label: 'Accumulator ring', path: doc('gen/place/ar') },
  { label: 'AR01', path: doc('gen/place/ar01') },
];

function devicePage(current: number): StatedPage {
  return {
    ...EMPTY_PAGE,
    path: PATH,
    tabs: {
      tabs: [
        { label: 'Operate', path: doc('gen/card/qf1') },
        { label: 'Channels', path: doc('gen/card/qf1-channels') },
      ],
      current,
    },
  };
}

afterEach(() => {
  resetPlaces();
});

describe('screenOfDocument', () => {
  it('turns a listed document path back into its screen', () => {
    expect(screenOfDocument('library/screens/gen/card/qf1.screen.json')).toBe(
      'library/gen/card/qf1'
    );
    expect(screenOfDocument('screens/mine/x.screen.json')).toBe('drafts/mine/x');
    expect(screenOfDocument('library/gen/x.json')).toBeNull();
  });
});

describe('learnPage', () => {
  it('learns the path of a screen and of every tab of its page, later tabs naming the first', () => {
    learnPage('library/gen/card/qf1-channels', devicePage(1));
    const path = ['Facility overview', 'Accumulator ring', 'AR01'];
    expect(screenPlace('library/gen/card/qf1')).toEqual({ path, first: null });
    expect(screenPlace('library/gen/card/qf1-channels')).toEqual({
      path,
      first: 'library/gen/card/qf1',
    });
  });

  it('forgets a screen that states no path and no tabs', () => {
    learnPage('library/gen/card/qf1', devicePage(0));
    learnPage('library/gen/card/qf1', EMPTY_PAGE);
    expect(screenPlace('library/gen/card/qf1')).toBeNull();
    expect(screenPlace('library/gen/card/qf1-channels')).not.toBeNull();
  });

  it('notifies only when a place changes', () => {
    const listener = vi.fn();
    const stop = subscribePlaces(listener);
    learnPage('library/gen/card/qf1', devicePage(0));
    expect(listener).toHaveBeenCalledTimes(1);
    learnPage('library/gen/card/qf1', devicePage(0));
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
  });

  it('keeps the places across a reload, the newest MAX_PLACES', async () => {
    for (let i = 0; i <= MAX_PLACES; i++) {
      learnPage(`library/gen/s${i}`, { ...EMPTY_PAGE, path: PATH });
    }
    // A fresh copy of the module is a reload: it reads the stored record.
    vi.resetModules();
    const fresh = await import('./screenPlaces.js');
    expect(fresh.screenPlace('library/gen/s0')).toBeNull();
    expect(fresh.screenPlace(`library/gen/s${MAX_PLACES}`)?.path).toHaveLength(3);
    const stored = JSON.parse(localStorage.getItem(storageKey(PLACES_STORAGE_NAME))!);
    expect(stored).toHaveLength(MAX_PLACES);
  });

  it('ignores a stored record of another shape', async () => {
    localStorage.setItem(storageKey(PLACES_STORAGE_NAME), JSON.stringify([['x', 'y', null]]));
    // A fresh copy of the module is a reload: it reads the stored record.
    vi.resetModules();
    const fresh = await import('./screenPlaces.js');
    expect(fresh.screenPlace('x')).toBeNull();
  });
});

describe('several browser tabs', () => {
  const KEY = () => storageKey(PLACES_STORAGE_NAME);
  const row = (screen: string, label: string) => [screen, ['Facility overview', label], null];

  it("keeps the other tab's places when it saves its own", () => {
    learnPage('library/gen/mine', { ...EMPTY_PAGE, path: PATH });
    // The other tab, loaded before this one learned, writes its own record.
    localStorage.setItem(KEY(), JSON.stringify([row('library/gen/theirs', 'SR02')]));
    learnPage('library/gen/new', { ...EMPTY_PAGE, path: PATH });
    const screens = (JSON.parse(localStorage.getItem(KEY())!) as unknown[][]).map((r) => r[0]);
    expect(screens).toEqual(['library/gen/theirs', 'library/gen/new']);
    expect(screenPlace('library/gen/theirs')?.path).toEqual(['Facility overview', 'SR02']);
  });

  it("reads the other tab's places when it stores them, and tells the subscribers", () => {
    const listener = vi.fn();
    const stop = subscribePlaces(listener);
    expect(screenPlace('library/gen/theirs')).toBeNull();
    localStorage.setItem(KEY(), JSON.stringify([row('library/gen/theirs', 'SR02')]));
    window.dispatchEvent(new StorageEvent('storage', { key: KEY() }));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(screenPlace('library/gen/theirs')?.path).toEqual(['Facility overview', 'SR02']);
    window.dispatchEvent(new StorageEvent('storage', { key: 'something-else' }));
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
  });

  it('keeps for this page view what the storage refused, over what it holds', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    learnPage('library/gen/a', { ...EMPTY_PAGE, path: PATH });
    learnPage('library/gen/b', { ...EMPTY_PAGE, path: PATH });
    expect(screenPlace('library/gen/a')).not.toBeNull();
    expect(screenPlace('library/gen/b')).not.toBeNull();
    setItem.mockRestore();
  });
});

describe('context and tooltip', () => {
  const place = { path: ['Facility overview', 'Accumulator ring', 'AR01'], first: null };

  it('is the last label below the top page, none for the top page alone', () => {
    expect(placeContext(place)).toBe('AR01');
    expect(placeContext({ path: ['Facility overview'], first: null })).toBeNull();
    expect(placeContext(null)).toBeNull();
  });

  it('gives the title and the whole path', () => {
    expect(placeText(place)).toBe('Facility overview › Accumulator ring › AR01');
    expect(placeTooltip('Quadrupole QF1', place)).toBe(
      'Quadrupole QF1\nFacility overview › Accumulator ring › AR01'
    );
    expect(placeTooltip('Quadrupole QF1', null)).toBe('Quadrupole QF1');
  });
});
