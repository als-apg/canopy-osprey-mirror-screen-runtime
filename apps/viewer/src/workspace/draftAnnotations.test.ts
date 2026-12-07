// What a host may say about the drafts (draftAnnotations.ts): the body it
// answers with, read strictly, and the texts derived from it.

import { describe, expect, it } from 'vitest';
import {
  DRAFT_ANNOTATIONS_MAX,
  DRAFT_LINK_LABEL,
  DRAFT_STATE_MAX,
  DRAFT_SUMMARY,
  draftAnnotator,
  draftLinkLabel,
  draftSummaryOf,
  parseDraftAnnotations,
} from './draftAnnotations.js';

const FULL = {
  screen: 'drafts/beam-status',
  state: 'In review',
  detail: 'Panels › diagnostics',
  href: 'https://example.org/requests/41',
  hrefLabel: 'Open request !41',
  summary: 'Proposed by alice for Panels › diagnostics.',
};

describe('parseDraftAnnotations', () => {
  it('reads an item with every field, by screen', () => {
    const body = parseDraftAnnotations({ items: [FULL], draftSummary: 'Ask for a review.' })!;
    const { screen, ...note } = FULL;
    expect([...body.byScreen]).toEqual([[screen, note]]);
    expect(body.draftSummary).toBe('Ask for a review.');
  });

  it('keeps a state alone and leaves out what is not usable', () => {
    const body = parseDraftAnnotations({
      items: [
        {
          screen: 'drafts/a',
          state: 'In review',
          detail: 7,
          href: 'javascript:alert(1)',
          hrefLabel: '',
          summary: 'x'.repeat(301),
        },
      ],
      draftSummary: 3,
    })!;
    expect(body.byScreen.get('drafts/a')).toEqual({ state: 'In review' });
    expect('draftSummary' in body).toBe(false);
  });

  it.each([
    ['no screen', { state: 'In review' }],
    ['an empty screen', { screen: '', state: 'In review' }],
    ['no state', { screen: 'drafts/a' }],
    ['a blank state', { screen: 'drafts/a', state: '  ' }],
    ['a state that is too long', { screen: 'drafts/a', state: 'x'.repeat(DRAFT_STATE_MAX + 1) }],
    ['a non-object', 'drafts/a'],
  ])('drops an item with %s', (_name, item) => {
    expect(parseDraftAnnotations({ items: [item] })!.byScreen.size).toBe(0);
  });

  it('lets the first item of a screen win and stops at the cap', () => {
    const twice = parseDraftAnnotations({
      items: [
        { screen: 'drafts/a', state: 'First' },
        { screen: 'drafts/a', state: 'Second' },
      ],
    })!;
    expect(twice.byScreen.get('drafts/a')?.state).toBe('First');
    const many = parseDraftAnnotations({
      items: Array.from({ length: DRAFT_ANNOTATIONS_MAX + 5 }, (_, i) => ({
        screen: `drafts/${i}`,
        state: 'In review',
      })),
    })!;
    expect(many.byScreen.size).toBe(DRAFT_ANNOTATIONS_MAX);
  });

  it.each([null, 'x', [], {}, { items: {} }])('is null for the body %j', (body) => {
    expect(parseDraftAnnotations(body)).toBeNull();
  });
});

describe('the texts of a draft', () => {
  it('names the link by the host label, else by the default', () => {
    expect(draftLinkLabel({ state: 'In review', hrefLabel: 'Open request !41' })).toBe(
      'Open request !41'
    );
    expect(draftLinkLabel({ state: 'In review' })).toBe(DRAFT_LINK_LABEL);
  });

  it('summarises a plain draft by the host sentence, else by the default', () => {
    expect(draftSummaryOf(undefined, 'Ask for a review.')).toBe('Ask for a review.');
    expect(draftSummaryOf(undefined, undefined)).toBe(DRAFT_SUMMARY);
    expect(DRAFT_SUMMARY).toBe('Only in the draft store.');
  });

  it('summarises an annotated draft by its summary, else its detail', () => {
    expect(draftSummaryOf({ state: 'In review', summary: 'S', detail: 'D' }, 'x')).toBe('S');
    expect(draftSummaryOf({ state: 'In review', detail: 'D' }, 'x')).toBe('→ D');
    expect(draftSummaryOf({ state: 'In review' }, 'x')).toBe('');
  });
});

describe('draftAnnotator', () => {
  it('is the first entry that annotates the drafts', () => {
    const plain = { id: 'a', label: 'A', url: '/a' };
    const first = { id: 'b', label: 'B', url: '/b', annotates: 'drafts' as const };
    const second = { id: 'c', label: 'C', url: '/c', annotates: 'drafts' as const };
    expect(draftAnnotator([plain, first, second])).toBe(first);
    expect(draftAnnotator([plain])).toBeUndefined();
    expect(draftAnnotator(undefined)).toBeUndefined();
  });
});
