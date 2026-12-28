// The bar above a tool that the host opened from a record (openRecord.ts). While
// the frame is mounted it says that the record is being opened, why it cannot be,
// or what the operator has to know of the view:
//
//   recorded   that the view shows recorded data, with its time and its targets.
//   live       the recorded targets, when one is not the target now.
//
// Targets are compared by the binding without its generation, and a missing one
// matches nothing. Until the page knows its own binding the host's word counts.

import { useSyncExternalStore } from 'react';
import { useBackendBadge } from '../services.js';
import { backendTarget } from '../workspace/toolFrames.js';
import type { RecordTarget } from '../workspace/toolFrames.js';
import { recordOpenings } from './openRecord.js';
import type { RecordOpening, RecordOpenings, ToolRecordReply } from './openRecord.js';
import { targetName } from './restore.js';

const BAR: React.CSSProperties = {
  flex: 'none',
  padding: '0.25rem 1rem',
  border: '1px solid var(--canopy-border)',
  background: 'var(--canopy-bg-panel)',
  fontSize: '0.875rem',
  overflowWrap: 'anywhere',
};

/** The names of the targets, each once: `A`, `A and B`, `A, B and C`. */
function names(targets: readonly RecordTarget[]): string {
  const all = [...new Set(targets.map(targetName))];
  const last = all.pop() ?? '';
  return all.length === 0 ? last : `${all.join(', ')} and ${last}`;
}

const TIME = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });

function sameMachine(a: string | null, b: string | null): boolean {
  const machine = (binding: string | null) => /^(.+)@[0-9]+$/s.exec(binding ?? '')?.[1];
  return machine(a) !== undefined && machine(a) === machine(b);
}

/** Whether `present` is a target the record was not made on. */
function isOther({ targets, sameTarget }: ToolRecordReply, present: RecordTarget): boolean {
  const binding = present?.binding ?? null;
  if (binding === null) return !sameTarget;
  return targets.some((target) => !sameMachine(target?.binding ?? null, binding));
}

/** What the bar says; null when there is nothing to say. */
export function recordNotice(opening: RecordOpening, present: RecordTarget): string | null {
  const { source, show } = opening.shown;
  if (opening.phase === 'opening') return `Opening the record ${source}`;
  if (opening.phase === 'failed') {
    return `The record ${source} cannot be opened. ${opening.text}`;
  }
  const { reply, linkable } = opening;
  const { targets, span } = reply;
  if (show === 'recorded') {
    // Nothing in the view is recorded: a record without data.
    if (linkable) return null;
    const on = targets.length === 0 ? '' : ` on ${names(targets)}`;
    const at = span === null ? '' : `, ${TIME.formatRange(span.from, span.to)}`;
    return `This view shows data recorded${on}${at}.`;
  }
  if (targets.length === 0 || !isOther(reply, present)) return null;
  const now = present?.binding == null ? '' : ` The target now is ${targetName(present)}.`;
  return `This view was recorded on ${names(targets)}.${now}`;
}

export function RecordBar({
  tabKey,
  openings = recordOpenings,
}: {
  /** The tool tab. */
  tabKey: string;
  openings?: RecordOpenings;
}) {
  const opening = useSyncExternalStore(openings.subscribe, () => openings.get(tabKey));
  const present = backendTarget(useBackendBadge());
  const text = opening === null ? null : recordNotice(opening, present);
  if (text === null) return null;
  return (
    // The notice class of the page column: not printed.
    <div
      className="viewer-invalid-screen"
      data-testid="canopy-record-bar"
      role="status"
      style={BAR}
    >
      {text}
    </div>
  );
}
