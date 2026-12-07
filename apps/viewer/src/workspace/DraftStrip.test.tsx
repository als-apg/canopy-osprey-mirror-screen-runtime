// The strip above an open draft (DraftStrip.tsx): the chip, one sentence and,
// for a draft the host has a page about, a link to it.

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DraftStrip } from './DraftStrip.js';

afterEach(cleanup);

const strip = () => document.querySelector<HTMLElement>('[data-draft-strip]')!;

describe('DraftStrip', () => {
  it('says a plain draft is only in the draft store', () => {
    render(<DraftStrip screen="drafts/vacuum" />);
    expect(strip().getAttribute('data-draft-strip')).toBe('drafts/vacuum');
    expect(strip().getAttribute('data-draft-state')).toBe('draft');
    expect(strip().querySelector('.draft-chip')?.textContent).toBe('Draft');
    expect(strip().querySelector('.workspace__draft-summary')?.textContent).toBe(
      'Only in the draft store.'
    );
    expect(strip().querySelector('[data-draft-link]')).toBeNull();
  });

  it('uses the host sentence for a plain draft when there is one', () => {
    render(<DraftStrip screen="drafts/vacuum" draftSummary="Ask the agent to propose it." />);
    expect(strip().querySelector('.workspace__draft-summary')?.textContent).toBe(
      'Ask the agent to propose it.'
    );
  });

  it('shows the host state, summary and link of an annotated draft', () => {
    render(
      <DraftStrip
        screen="drafts/beam-status"
        draftSummary="Ask the agent to propose it."
        annotation={{
          state: 'In review',
          detail: 'Panels › diagnostics',
          href: 'https://example.org/requests/41',
          hrefLabel: 'Open request !41',
          summary: 'Proposed by alice for Panels › diagnostics.',
        }}
      />
    );
    expect(strip().getAttribute('data-draft-state')).toBe('annotated');
    const chip = strip().querySelector('.draft-chip')!;
    expect(chip.textContent).toBe('In review');
    expect(chip.classList.contains('draft-chip--annotated')).toBe(true);
    expect(strip().querySelector('.workspace__draft-summary')?.textContent).toBe(
      'Proposed by alice for Panels › diagnostics.'
    );
    const link = strip().querySelector<HTMLAnchorElement>('[data-draft-link]')!;
    expect(link.textContent).toBe('Open request !41 ↗');
    expect(link.getAttribute('href')).toBe('https://example.org/requests/41');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });

  it('keeps its box but not its hooks behind another tab', () => {
    const { container } = render(
      <DraftStrip
        screen="drafts/a"
        showing={false}
        annotation={{ state: 'In review', href: 'https://example.org/requests/41' }}
      />
    );
    expect(container.querySelector('.workspace__draft-strip')).not.toBeNull();
    expect(document.querySelector('[data-draft-strip]')).toBeNull();
    expect(document.querySelector('[data-draft-link]')).toBeNull();
  });

  it('has no link without an href, and falls back to the detail', () => {
    render(
      <DraftStrip
        screen="drafts/a"
        annotation={{ state: 'In review', detail: 'Panels › diagnostics' }}
      />
    );
    expect(strip().querySelector('[data-draft-link]')).toBeNull();
    expect(strip().querySelector('.workspace__draft-summary')?.textContent).toBe(
      '→ Panels › diagnostics'
    );
  });
});
