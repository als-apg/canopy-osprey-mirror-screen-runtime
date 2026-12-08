// Where an open tab or a Recent row is, from the places the loaded screens
// stated (screenPlaces.ts).
//
//   visit      a screen member that is a later tab of a page is recorded in
//              Recent as the page's first tab (its macros kept), so the tabs
//              of one thing make one Recent row. A screen whose place is not
//              known yet is recorded as it is.
//   Recent     each member is shown as its page's first tab, and members that
//              come to the same row are one row, in the place of the newest;
//              the row keeps every member it stands for (Remove takes them
//              all). The row shows the context of its screen after the title,
//              and the whole path in its tooltip.
//   tab row    a screen tab whose title another open tab has too shows its
//              context after the title; every screen tab with a known place
//              has the title and the whole path as its tooltip.

import { placeContext, placeTooltip, screenPlace } from '../screenPlaces.js';
import type { PlaceLookup, ScreenPlace } from '../screenPlaces.js';
import { memberKey } from './collections.js';
import type { Member, MemberKey } from './collections.js';
import { parseTabKey } from './tabs.js';

/** The member a visit of `member` is recorded as: its page's first tab, else itself. */
export function visitMember(member: Member, places: PlaceLookup = screenPlace): Member {
  const first = 'screen' in member ? places(member.screen)?.first : null;
  return first ? { ...member, screen: first } : member;
}

/** One row of Recent. */
export interface RecentRow {
  /** What the row shows and opens. */
  member: Member;
  /** Every stored member the row stands for, newest first. */
  members: readonly Member[];
  /** The text after the title; null for none. */
  context: string | null;
  /** The row's place, for its tooltip. */
  place: ScreenPlace | null;
}

/** Recent's rows for its stored members, newest first (see the header). */
export function groupRecent(recent: readonly Member[], places: PlaceLookup): RecentRow[] {
  const rows = new Map<MemberKey | Member, RecentRow & { members: Member[] }>();
  for (const stored of recent) {
    const member = visitMember(stored, places);
    let key: MemberKey | Member;
    try {
      key = memberKey(member);
    } catch {
      key = member;
    }
    const row = rows.get(key);
    if (row) {
      row.members.push(stored);
      continue;
    }
    const place = 'screen' in member ? places(member.screen) : null;
    rows.set(key, { member, members: [stored], context: placeContext(place), place });
  }
  return [...rows.values()];
}

/** What a tab of the row shows beside its title. */
export interface TabPlace {
  /** Shown after the title; null when the title is unique or the place unknown. */
  context: string | null;
  /** The title, and the whole path when the place is known. */
  tooltip: string;
  /** Where its screen is; null when it is not known (or the tab is a tool's). */
  place: ScreenPlace | null;
}

/** The place of every tab of `tabs` (see the header), by key. */
export function tabPlaces(
  tabs: readonly { key: string; title: string }[],
  places: PlaceLookup
): ReadonlyMap<string, TabPlace> {
  const counts = new Map<string, number>();
  for (const { title } of tabs) counts.set(title, (counts.get(title) ?? 0) + 1);
  const out = new Map<string, TabPlace>();
  for (const { key, title } of tabs) {
    const parsed = parseTabKey(key);
    const place = parsed?.kind === 'screen' ? places(`${parsed.category}/${parsed.id}`) : null;
    out.set(key, {
      context: (counts.get(title) ?? 0) > 1 ? placeContext(place) : null,
      tooltip: placeTooltip(title, place),
      place,
    });
  }
  return out;
}
