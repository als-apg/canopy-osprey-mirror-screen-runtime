// The strip above an open draft: what the screen is, in one line under the
// screen's head (PageHead.tsx), above the screen. It shows the draft's chip as
// on its row of the Drafts branch (ScreenTree.tsx), one sentence, and, for a
// draft the embedding host has a page about, a link to that page, opened in a
// new browser tab cut off from this one.
//
//   plain draft      "Draft", then the host's `draftSummary`, else
//                    DRAFT_SUMMARY.
//   annotated draft  the host's state, then its `summary` (its detail after
//                    an arrow without one), then "<hrefLabel> ↗".
//
// It is workspace chrome: only the workspace with its tab strip draws it
// (mountSet.tsx MountedScreen), the print stylesheet hides it (index.css), and
// it lies outside the screen's own element, which is all that Export PNG and
// a screenshot capture. A draft whose tab is open but not showing keeps the
// strip, so its box does not change when it shows, without the
// `data-draft-strip` hook: that names the strips on screen. Every value is
// rendered as text.

import { DRAFT_STATE, draftLinkLabel, draftSummaryOf } from './draftAnnotations.js';
import type { DraftAnnotation } from './draftAnnotations.js';
import './draftChip.css';
import './DraftStrip.css';

export interface DraftStripProps {
  /** The draft's screen id, 'drafts/<id>'. */
  screen: string;
  /** What the host says about it, if anything. */
  annotation?: DraftAnnotation;
  /** The host's sentence for a draft it says nothing about. */
  draftSummary?: string;
  /** False for a draft whose tab is open behind another one. */
  showing?: boolean;
}

export function DraftStrip({ screen, annotation, draftSummary, showing = true }: DraftStripProps) {
  const summary = draftSummaryOf(annotation, draftSummary);
  return (
    <div
      className="workspace__draft-strip"
      role="note"
      aria-label="About this draft"
      data-draft-strip={showing ? screen : undefined}
      data-draft-state={annotation ? 'annotated' : 'draft'}
    >
      <span className={`draft-chip draft-chip--${annotation ? 'annotated' : 'draft'}`}>
        {annotation?.state ?? DRAFT_STATE}
      </span>
      <span className="workspace__draft-summary" title={summary}>
        {summary}
      </span>
      {annotation?.href !== undefined && (
        <a
          className="workspace__draft-link"
          href={annotation.href}
          target="_blank"
          rel="noopener noreferrer"
          data-draft-link={showing ? screen : undefined}
        >
          {`${draftLinkLabel(annotation)} ↗`}
        </a>
      )}
    </div>
  );
}
