// places: a visit recorded as its page's first tab, Recent's rows (one per
// page, with the context and every member they stand for), and the tab row's
// context, shown only on titles two open tabs share.

import { describe, expect, it } from 'vitest';
import type { PlaceLookup, ScreenPlace } from '../screenPlaces.js';
import { groupRecent, tabPlaces, visitMember } from './places.js';

const PATH = ['Facility overview', 'Accumulator ring'];

const KNOWN: Record<string, ScreenPlace> = {
  'library/gen/card/qf1': { path: [...PATH, 'AR01'], first: null },
  'library/gen/card/qf1-channels': { path: [...PATH, 'AR01'], first: 'library/gen/card/qf1' },
  'library/gen/card/qf1-3': { path: [...PATH, 'AR03'], first: null },
  'library/gen/home': { path: ['Facility overview'], first: null },
};
const places: PlaceLookup = (screen) => KNOWN[screen] ?? null;

describe('visitMember', () => {
  it('records a later tab as its first tab, macros kept', () => {
    expect(
      visitMember({ screen: 'library/gen/card/qf1-channels', macros: { P: '1' } }, places)
    ).toEqual({ screen: 'library/gen/card/qf1', macros: { P: '1' } });
  });

  it('keeps a first tab, an unknown screen and a tool as they are', () => {
    const first = { screen: 'library/gen/card/qf1' };
    const unknown = { screen: 'library/gen/other' };
    const tool = { tool: 'trace' };
    expect(visitMember(first, places)).toBe(first);
    expect(visitMember(unknown, places)).toBe(unknown);
    expect(visitMember(tool, places)).toBe(tool);
  });
});

describe('groupRecent', () => {
  it('makes the tabs of one page one row, in the place of the newest', () => {
    const later = { screen: 'library/gen/card/qf1-channels' };
    const first = { screen: 'library/gen/card/qf1' };
    const other = { screen: 'library/gen/card/qf1-3' };
    const rows = groupRecent([later, other, first], places);
    expect(rows.map((row) => row.member)).toEqual([first, other]);
    expect(rows[0]!.members).toEqual([later, first]);
    expect(rows.map((row) => row.context)).toEqual(['AR01', 'AR03']);
    expect(rows[0]!.place?.path).toEqual([...PATH, 'AR01']);
  });

  it('shows no context for the top page alone, an unknown screen or a tool', () => {
    const rows = groupRecent(
      [{ screen: 'library/gen/home' }, { screen: 'library/gen/old' }, { tool: 'trace' }],
      places
    );
    expect(rows.map((row) => row.context)).toEqual([null, null, null]);
    expect(rows.map((row) => row.place)).toEqual([KNOWN['library/gen/home'], null, null]);
  });
});

describe('tabPlaces', () => {
  it('shows the context only on a title two open tabs share', () => {
    const placed = tabPlaces(
      [
        { key: 'library/gen/card/qf1', title: 'Quadrupole QF1' },
        { key: 'library/gen/card/qf1-3', title: 'Quadrupole QF1' },
        { key: 'library/gen/home', title: 'Facility overview' },
        { key: '@trace:1', title: 'Data browser' },
      ],
      places
    );
    expect([...placed.values()].map((tab) => tab.context)).toEqual(['AR01', 'AR03', null, null]);
  });

  it('gives every tab the title and its whole path as the tooltip', () => {
    const placed = tabPlaces(
      [
        { key: 'library/gen/card/qf1?P=1', title: 'Quadrupole QF1' },
        { key: 'library/gen/old', title: 'Old' },
      ],
      places
    );
    expect(placed.get('library/gen/card/qf1?P=1')).toEqual({
      context: null,
      tooltip: 'Quadrupole QF1\nFacility overview › Accumulator ring › AR01',
      place: KNOWN['library/gen/card/qf1'],
    });
    expect(placed.get('library/gen/old')?.tooltip).toBe('Old');
  });

  it('shows no context on equal titles whose places are not known', () => {
    const placed = tabPlaces(
      [
        { key: 'library/gen/a', title: 'Same' },
        { key: 'library/gen/b', title: 'Same' },
      ],
      places
    );
    expect([...placed.values()].map((tab) => tab.context)).toEqual([null, null]);
  });
});
