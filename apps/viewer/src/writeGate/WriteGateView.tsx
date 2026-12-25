// The screen's write gate in React: created per screen, provided to the
// widgets and the action dispatcher through the widgets' WriteGate context,
// and rendered as one confirmation dialog (Carbon modal) and the summary
// toasts (Carbon toasts).
//
// DOM contract (read by the run drivers): data-testid `canopy-write-dialog`
// on the dialog, `canopy-write-confirm` / `canopy-write-decline` on its two
// buttons, `canopy-write-toast` on each toast's text (exactly the summary)
// with `data-outcome` set to the summary's outcome ('confirmed' for
// "written", an outcome kind, 'coalesced', or 'guarded' for a run the window's
// input guard refused: "screen just changed, nothing sent").
// Further dialog hooks: the dialog carries `data-target-kind` ('machine' |
// 'simulation' | 'test' | 'unknown') and `data-target-notice` for what is
// written to, named in its first line (class `canopy-write-target`), and
// `data-kind` 'consequence' for a write the screen marks as one with
// consequences; `canopy-write-title`, `canopy-write-text` (the screen's
// sentence), `canopy-write-current` (each "now" value) and
// `canopy-write-value` (each value about to be written).
//
// The dialog, top to bottom: the target; a title that is a question saying
// what happens; the screen's sentence, when it gives one; the writes; Cancel
// and the confirm button, which says the action. One change is drawn as
// labelled rows (channel, now, writes, and for a value the operator chose the
// step it makes and the channel's control limits), several as a table with
// right-aligned "now" and "writes" columns. "now" is the value the channel
// holds, read live from the screen's PV service while the dialog is open; a
// channel with no live value says "not connected". A write on elements of an
// array writes "[index] current → new" per changed element (at most five, then
// "and N more") in `canopy-write-value`, the array's length beside it
// (`canopy-write-elements`, "of N elements"), or `canopy-write-array` while the
// channel's readback cannot carry the write; its one-change form has no "now"
// row, and "now" never shows the whole array. The wording is built in
// dialogWords.ts.
//
// A run with row selection (its `select` option) is always drawn as the table,
// with a checkbox before each write (`canopy-write-select`): the title, the
// confirm button and what is sent follow the selection, and the confirm button
// is disabled with none selected. Its notice (`canopy-write-notice`) stands
// above the table, and the rows that cannot be restored follow the writes with
// their reason and no checkbox (`canopy-write-not-restorable`). In any run a
// write's own text is a row under it (`canopy-write-row-text`, `data-kind`
// 'consequence' for a warning), and the confirm button is in the danger style
// while a write that is to be sent warns.
//
// Keys: focus starts on Cancel, and nothing makes the confirm button the
// answer to Enter. Escape and the close mark decline. The dialog opens inside
// the event that asked for it (a text input's Enter keydown), and the browser
// delivers the rest of that key press to the button that now holds focus;
// Cancel ignores an Enter it did not see go down, so the key that opened the
// dialog cannot answer it.
// The password prompt (a node with a write password, asked before its write
// or its click's actions): data-testid `canopy-password-dialog`, its title
// `canopy-password-title`, the field `canopy-password-input`, the buttons
// `canopy-password-submit` / `canopy-password-cancel`, and
// `canopy-password-wrong` after a wrong entry. The field is uncontrolled: the
// typed text is read once at submit, handed to the gate and cleared; it is in
// no React state and no attribute.
// Each toast sits in a `canopy-write-toasts__item` wrapper that holds it (the
// gate's holdToast/releaseToast) while hovered or focused.
//
// Where the toasts go (toastHost.tsx): under a workspace's WriteToastHost
// they are portalled into its one shared, viewport-level column, as one group
// per screen (`data-screen-title`), each toast headed by the screen's tab
// title (`canopy-write-toast-screen`, outside the contract element); without
// one they render in place, in the screen's own fixed stack, as before. The
// dialog always renders in place: a fixed, viewport-level child of its
// screen, hidden and inert with it.

import {
  Fragment,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type React from 'react';
import { createPortal } from 'react-dom';
import { WarningFilled } from '@carbon/icons-react';
import {
  Button,
  Checkbox,
  ComposedModal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  TextInput,
  ToastNotification,
} from '@carbon/react';
import type { PVData, PVWriteOrigin } from '@slaclab/canopy-client';
import { PVServiceContext } from '@slaclab/canopy-react';
import { BIT_NOT_A_STATE, WriteGate, bitRefusal } from '@slaclab/canopy-screen-widgets';
import type { PlanRequest, WriteRequest, WriteValue } from '@slaclab/canopy-screen-widgets';
import {
  ARRAY_NOT_KNOWN,
  changeCount,
  dialogTitle,
  dialogVerb,
  differenceText,
  elementChangesText,
  elementTargets,
  elementWords,
  enteredNote,
  planArgumentText,
  planTitle,
  planVerb,
  waitNote,
  isPulse,
  limitsText,
  nowText,
  unitOf,
  wordNote,
  writtenText,
} from './dialogWords.js';
import { createWriteGate, ELEMENT_READBACK } from './gate.js';
import type {
  DialogSelection,
  PasswordPromptState,
  ScreenWriteGate,
  WriteBackend,
  WriteDialogState,
  WriteToastState,
} from './gate.js';
import { TOASTS_STYLE, useWriteToastHost } from './toastHost.js';
import './WriteGateView.css';

/**
 * The gate of one open screen, or null without a backend (mock and fixture
 * mode): the widgets then write straight through. A new gate per `key` (the
 * screen); queued runs are dropped when the screen changes or unmounts.
 */
export function useScreenWriteGate(
  backend: WriteBackend | undefined,
  origin: PVWriteOrigin,
  key: string
): ScreenWriteGate | null {
  const gate = useMemo(
    () => (backend ? createWriteGate(backend, origin) : null),
    // origin: kept current below, without a new gate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [backend, key]
  );
  const screen = origin.screen;
  const rev = origin.rev ?? null;
  useLayoutEffect(() => {
    gate?.setOrigin({ screen, rev });
  }, [gate, screen, rev]);
  useEffect(() => {
    if (!gate) return;
    gate.activate();
    return () => gate.dispose();
  }, [gate]);
  return gate;
}

const NO_GATE = {
  subscribe: () => () => {},
  getSnapshot: () => null,
};

function toastKind(t: WriteToastState): 'success' | 'warning' | 'error' {
  switch (t.outcome) {
    case 'confirmed':
      return 'success';
    case 'mismatch':
    case 'unconfirmed':
    case 'unknown':
    case 'coalesced':
    case 'guarded':
      return 'warning';
    default:
      return 'error';
  }
}

/** The live data of a channel, or undefined while it has delivered none. */
type Live = (pv: string) => PVData | undefined;

/**
 * The live data of each channel `writes` names, read from the PV service in
 * context (each channel subscribed once, while mounted). With no service no
 * channel has any. A channel a write on elements targets is read in the
 * numbers form (`ELEMENT_READBACK`), as the gate reads it when it sends,
 * so the dialog's `[i] current → new` and "of N elements" count a CHAR array's
 * bytes, not the characters of its text.
 */
function useLiveValues(writes: readonly WriteRequest[]): Live {
  const service = useContext(PVServiceContext);
  const numbers = new Set(writes.filter((w) => elementTargets(w) !== null).map((w) => w.pv));
  // One line per channel: its name, and a tab when it is read as numbers.
  const key = [...new Set(writes.map((w) => w.pv))]
    .map((pv) => (numbers.has(pv) ? `${pv}\t` : pv))
    .join('\n');
  const [received, setReceived] = useState<{ key: string; data: Record<string, PVData> }>({
    key,
    data: {},
  });
  useEffect(() => {
    if (!service || key === '') return;
    let active = true;
    const stops = key.split('\n').map((line) => {
      const pv = line.endsWith('\t') ? line.slice(0, -1) : line;
      const options = line.endsWith('\t') ? ELEMENT_READBACK : undefined;
      return service.subscribe(
        pv,
        (data) => {
          if (active) {
            setReceived((prev) => ({
              key,
              data: { ...(prev.key === key ? prev.data : {}), [pv]: data },
            }));
          }
        },
        options
      );
    });
    return () => {
      active = false;
      for (const stop of stops) stop();
    };
  }, [service, key]);
  return (pv) =>
    (received.key === key ? received.data[pv] : undefined) ??
    service?.getSnapshot(pv, numbers.has(pv) ? ELEMENT_READBACK : undefined);
}

/** The "now" value of a channel: what it holds, or plainly that it holds nothing. */
function Now({ data }: { data: PVData | undefined }) {
  const now = nowText(data);
  return (
    <code
      className={now.known ? undefined : 'canopy-write-dialog__none'}
      data-testid="canopy-write-current"
      data-known={now.known ? 'true' : 'false'}
    >
      {now.text}
    </code>
  );
}

/**
 * The value a write sends, emphasised, and the text it was typed as when that
 * reads differently. A write on one bit shows the bit and, beside it, the word
 * it sends if confirmed now (`sends`, from the channel's live value).
 */
function Written({
  write,
  data,
  sends,
}: {
  write: WriteRequest;
  data: PVData | undefined;
  sends: WriteValue | null;
}) {
  if (elementTargets(write) !== null)
    return <ElementsWritten write={write} data={data} sends={sends} />;
  const unit = unitOf(data);
  const entered = enteredNote(write);
  return (
    <>
      <strong data-testid="canopy-write-value">{writtenText(write, unit)}</strong>
      {entered === null ? '' : ` ${entered}`}
      {write.bit !== undefined && (
        <span
          className="canopy-write-dialog__more"
          data-testid="canopy-write-word"
          data-known={sends === null ? 'false' : 'true'}
        >
          {wordNote(
            sends,
            bitRefusal(data?.connected ? data.value : undefined, [write.bit], {
              valueKind: data?.valueKind,
              states: data?.enumChoices,
            }) === BIT_NOT_A_STATE
          )}
        </span>
      )}
    </>
  );
}

/**
 * A write on elements: each changed element "[index] current → new" against
 * the channel's live array, the array's length, and that it is not sent while
 * the gate cannot build it (`sends` null).
 */
function ElementsWritten({
  write,
  data,
  sends,
}: {
  write: WriteRequest;
  data: PVData | undefined;
  sends: WriteValue | null;
}) {
  const words = elementWords(write, data);
  return (
    <>
      <strong data-testid="canopy-write-value">{elementChangesText(words)}</strong>
      {words.of !== null && (
        <span className="canopy-write-dialog__more" data-testid="canopy-write-elements">
          {words.of}
        </span>
      )}
      {sends === null && (
        <span className="canopy-write-dialog__more" data-testid="canopy-write-array">
          {ARRAY_NOT_KNOWN}
        </span>
      )}
    </>
  );
}

/**
 * One change as labelled rows; a row whose content is not known is left out.
 * `sets`: the value is one the operator chose (an entry, a slider, a staged
 * value), so the step it makes and the channel's limits are shown; the fixed
 * value of a press has neither row.
 */
function WriteRows({
  writes,
  live,
  gate,
  sets,
}: {
  writes: readonly WriteRequest[];
  live: Live;
  gate: ScreenWriteGate;
  sets: boolean;
}) {
  const write = writes[0]!;
  const data = live(write.pv);
  const unit = unitOf(data);
  const difference = sets ? differenceText(data, write) : null;
  const limits = sets && typeof write.value === 'number' ? gate.controlLimits(write.pv) : null;
  const release = isPulse(writes) ? writes[1]! : null;
  // A table too, with its labels as row headers: the host contract reads the
  // dialog's values at `.canopy-write-dialog__writes td`.
  return (
    <table className="canopy-write-dialog__writes canopy-write-dialog__rows">
      <tbody>
        <tr className="canopy-write-dialog__row">
          <th scope="row">channel</th>
          <td>
            <code>{write.pv}</code>
          </td>
        </tr>
        {/* A write on elements says each element's current value in its writes row. */}
        {elementTargets(write) === null && (
          <tr className="canopy-write-dialog__row">
            <th scope="row">now</th>
            <td>
              <Now data={data} />
            </td>
          </tr>
        )}
        <tr className="canopy-write-dialog__row">
          <th scope="row">writes</th>
          <td>
            <code>
              <Written write={write} data={data} sends={gate.sends(write)} />
              {write.release ? ' (release)' : ''}
              {difference !== null && (
                <span className="canopy-write-dialog__more" data-testid="canopy-write-difference">
                  {difference}
                </span>
              )}
              {release !== null && (
                <span className="canopy-write-dialog__more" data-testid="canopy-write-release">
                  then {writtenText(release, unit)} (release)
                </span>
              )}
            </code>
          </td>
        </tr>
        {limits !== null && (
          <tr className="canopy-write-dialog__row">
            <th scope="row">limits</th>
            <td>
              <code data-testid="canopy-write-limits">{limitsText(limits, unit)}</code>
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

/** The cells of a write whose own text follows: the line is drawn under the text. */
const TEXT_FOLLOWS: React.CSSProperties = { borderBlockEnd: 'none' };
const ROW_TEXT: React.CSSProperties = { paddingBlockStart: 0 };
const ROW_WARNING: React.CSSProperties = {
  color: 'var(--canopy-status-warning)',
  marginInlineEnd: '0.5rem',
  verticalAlign: 'text-bottom',
};
const SELECT_CELL: React.CSSProperties = { inlineSize: '2rem', verticalAlign: 'top' };
const REASON_CELL: React.CSSProperties = { paddingInlineStart: '1.125rem', textAlign: 'end' };

/** Whether a write's own text is a warning. */
function warns(write: WriteRequest): boolean {
  return write.say?.kind === 'consequence';
}

/** Whether a write's row has something of its own to say. */
function speaks(write: WriteRequest): boolean {
  return write.say?.text !== undefined || warns(write);
}

/** What a write says of itself, with a warning mark when it is one. */
function RowText({ write }: { write: WriteRequest }) {
  const warning = warns(write);
  return (
    <span data-testid="canopy-write-row-text" data-kind={warning ? 'consequence' : undefined}>
      {warning && <WarningFilled size={16} aria-label="Warning" style={ROW_WARNING} />}
      {write.say?.text ?? 'This write has consequences'}
    </span>
  );
}

/**
 * Several changes as a table: the channel, and right-aligned "now" and
 * "writes". With `selection` each write has a checkbox (`onSelect`), and the
 * rows that cannot be restored follow.
 */
function WritesTable({
  dialogId,
  writes,
  live,
  gate,
  selection,
}: {
  dialogId: number;
  writes: readonly WriteRequest[];
  live: Live;
  gate: ScreenWriteGate;
  selection: DialogSelection | null;
}) {
  return (
    <table className="canopy-write-dialog__writes canopy-write-dialog__columns">
      <thead>
        <tr>
          {selection !== null && (
            <th scope="col">
              <span className="cds--visually-hidden">write</span>
            </th>
          )}
          <th scope="col">channel</th>
          <th scope="col" className="canopy-write-dialog__n">
            now
          </th>
          <th scope="col" className="canopy-write-dialog__n">
            writes
          </th>
        </tr>
      </thead>
      <tbody>
        {writes.map((w, i) => {
          const data = live(w.pv);
          const text = speaks(w);
          const cell = text ? TEXT_FOLLOWS : undefined;
          return (
            <Fragment key={i}>
              <tr>
                {selection !== null && (
                  <td style={{ ...SELECT_CELL, ...cell }}>
                    <Checkbox
                      id={`canopy-write-select-${dialogId}-${i}`}
                      data-testid="canopy-write-select"
                      hideLabel
                      labelText={
                        w.bit === undefined ? `Write ${w.pv}` : `Write ${w.pv} bit ${w.bit.index}`
                      }
                      checked={selection.selected[i] === true}
                      onChange={(_, { checked }) => gate.selectWrite(dialogId, i, checked)}
                    />
                  </td>
                )}
                <td style={cell}>
                  <code>{w.pv}</code>
                </td>
                <td className="canopy-write-dialog__n" style={cell}>
                  <Now data={data} />
                </td>
                <td className="canopy-write-dialog__n" style={cell}>
                  <code>
                    <Written write={w} data={data} sends={gate.sends(w)} />
                    {w.release ? ' (release)' : ''}
                    {waitNote(w) === null ? '' : ` ${waitNote(w)}`}
                  </code>
                </td>
              </tr>
              {text && (
                <tr>
                  {selection !== null && <td style={ROW_TEXT} />}
                  <td colSpan={3} style={ROW_TEXT}>
                    <RowText write={w} />
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
        {selection?.notRestorable?.map((row, i) => (
          <tr key={`not-restorable-${i}`} data-testid="canopy-write-not-restorable">
            <td style={SELECT_CELL} />
            <td>
              <code>{row.channel}</code>
            </td>
            <td colSpan={2} className="canopy-write-dialog__none" style={REASON_CELL}>
              not restorable: {row.reason}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The plan a dialog asks about: its name, then each argument, as labelled rows. */
function PlanRows({ plan }: { plan: PlanRequest }) {
  return (
    <table
      className="canopy-write-dialog__writes canopy-write-dialog__rows"
      data-testid="canopy-plan"
    >
      <tbody>
        <tr className="canopy-write-dialog__row">
          <th scope="row">plan</th>
          <td>
            <code>
              <strong>{plan.plan}</strong>
            </code>
          </td>
        </tr>
        {Object.entries(plan.args).map(([name, value]) => (
          <tr className="canopy-write-dialog__row" key={name}>
            <th scope="row">{name}</th>
            <td>
              <code>{planArgumentText(value)}</code>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The dialog's first line: what is written to, in words. Its marker is painted by kind. */
function targetText(dialog: WriteDialogState): string {
  let text = dialog.machine ?? 'Control target (not named)';
  if (dialog.targetKind === 'machine') text += ' \u00b7 the machine';
  else if (dialog.targetKind !== null) text += ' \u00b7 not the machine';
  if (dialog.targetNotice === 'fallback') text += ' \u00b7 fallback (no target record)';
  else if (dialog.targetNotice === 'unservable') text += ' \u00b7 cannot be served';
  return text;
}

/** The confirmation dialog of `gate`. */
function WriteDialog({ gate, dialog }: { gate: ScreenWriteGate; dialog: WriteDialogState }) {
  const live = useLiveValues(dialog.writes);
  const say = dialog.say;
  const consequence = say?.kind === 'consequence';
  const plan = dialog.plan;
  const selection = dialog.selection;
  // The writes a confirm sends: what the title and the button speak of.
  const toSend =
    selection === null
      ? dialog.writes
      : dialog.writes.filter((_, i) => selection.selected[i] === true);
  const asTable =
    selection !== null || changeCount(dialog.writes) !== 1 || dialog.writes.some(speaks);
  const title =
    plan !== null ? planTitle(plan.plan, say) : dialogTitle(toSend, say, (pv) => unitOf(live(pv)));
  // Whether Cancel saw the Enter that is down go down on itself.
  const ownEnter = useRef(false);
  return (
    <ComposedModal
      open
      size="sm"
      className="canopy-write-dialog"
      data-testid="canopy-write-dialog"
      data-kind={consequence ? 'consequence' : undefined}
      data-target-kind={dialog.targetKind ?? 'unknown'}
      data-target-notice={dialog.targetNotice ?? undefined}
      preventCloseOnClickOutside
      onClose={() => {
        gate.decline(dialog.id);
        return false;
      }}
    >
      <ModalHeader
        label={targetText(dialog)}
        labelClassName="canopy-write-target"
        title={<span data-testid="canopy-write-title">{title}</span>}
      />
      <ModalBody>
        {say?.text !== undefined && (
          <p
            className={
              consequence
                ? 'canopy-write-dialog__text canopy-write-dialog__text--consequence'
                : 'canopy-write-dialog__text'
            }
            data-testid="canopy-write-text"
          >
            {say.text}
          </p>
        )}
        {selection?.notice !== undefined && (
          <p className="canopy-write-dialog__text" data-testid="canopy-write-notice">
            {selection.notice}
          </p>
        )}
        {plan !== null ? (
          <PlanRows plan={plan} />
        ) : !asTable ? (
          <WriteRows
            writes={dialog.writes}
            live={live}
            gate={gate}
            sets={say?.action === 'set' || say?.action === 'apply'}
          />
        ) : (
          <WritesTable
            dialogId={dialog.id}
            writes={dialog.writes}
            live={live}
            gate={gate}
            selection={selection}
          />
        )}
      </ModalBody>
      <ModalFooter>
        <Button
          kind="secondary"
          size="sm"
          data-testid="canopy-write-decline"
          data-modal-primary-focus
          onKeyDown={(e: React.KeyboardEvent) => {
            if (e.key !== 'Enter') return;
            // The auto-repeat of the key that opened the dialog.
            if (e.repeat && !ownEnter.current) e.preventDefault();
            else ownEnter.current = true;
          }}
          onKeyPress={(e: React.KeyboardEvent) => {
            // The rest of the key press that opened the dialog.
            if (e.key === 'Enter' && !ownEnter.current) e.preventDefault();
          }}
          onKeyUp={(e: React.KeyboardEvent) => {
            if (e.key === 'Enter') ownEnter.current = false;
          }}
          onClick={() => gate.decline(dialog.id)}
        >
          Cancel
        </Button>
        <Button
          kind={consequence || toSend.some(warns) ? 'danger' : 'primary'}
          size="sm"
          data-testid="canopy-write-confirm"
          disabled={selection !== null && toSend.length === 0}
          onClick={() => gate.confirm(dialog.id)}
        >
          {plan !== null ? planVerb(say) : dialogVerb(toSend, say)}
        </Button>
      </ModalFooter>
    </ComposedModal>
  );
}

/** The password prompt of `gate`: the node's title or label, its sentence, one field. */
function PasswordDialog({ gate, prompt }: { gate: ScreenWriteGate; prompt: PasswordPromptState }) {
  const field = useRef<HTMLInputElement>(null);
  const say = prompt.say;
  const label = say?.label?.trim();
  const title = say?.title ?? (label ? `Password for ${label}` : 'Password');
  const submit = () => {
    const input = field.current;
    if (input === null) return;
    const typed = input.value;
    input.value = '';
    gate.enterPassword(prompt.id, typed);
  };
  return (
    <ComposedModal
      open
      size="xs"
      className="canopy-write-dialog"
      data-testid="canopy-password-dialog"
      preventCloseOnClickOutside
      onClose={() => {
        gate.cancelPassword(prompt.id);
        return false;
      }}
    >
      <ModalHeader title={<span data-testid="canopy-password-title">{title}</span>} />
      <ModalBody>
        {say?.text !== undefined && <p className="canopy-write-dialog__text">{say.text}</p>}
        <TextInput
          id={`canopy-password-${prompt.id}`}
          ref={field}
          type="password"
          autoComplete="off"
          labelText="Password"
          data-testid="canopy-password-input"
          data-modal-primary-focus
          invalid={prompt.wrong}
          invalidText={
            <span data-testid="canopy-password-wrong">Wrong password; nothing written</span>
          }
          onKeyDown={(e: React.KeyboardEvent) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            submit();
          }}
        />
      </ModalBody>
      <ModalFooter>
        <Button
          kind="secondary"
          size="sm"
          data-testid="canopy-password-cancel"
          onClick={() => gate.cancelPassword(prompt.id)}
        >
          Cancel
        </Button>
        <Button kind="primary" size="sm" data-testid="canopy-password-submit" onClick={submit}>
          Continue
        </Button>
      </ModalFooter>
    </ComposedModal>
  );
}

/** The dialog and toasts of `gate` (nothing when null). */
export function WriteGateView({ gate }: { gate: ScreenWriteGate | null }) {
  const source = gate ?? NO_GATE;
  const state = useSyncExternalStore(source.subscribe, source.getSnapshot);
  const host = useWriteToastHost();
  const live = !!gate && !!state && state.toasts.length > 0;
  const onLive = host?.onLive;
  // Tell the workspace while this screen has a toast, so it stays mounted
  // (its gate, and with it the toast, would go with it).
  useEffect(() => {
    if (!onLive) return;
    onLive(live);
    return () => {
      if (live) onLive(false);
    };
  }, [onLive, live]);
  if (!gate || !state) return null;
  const dialog = state.dialog;
  const column = host?.element ?? null;
  const toastList = state.toasts.map((t) => (
    <div
      key={t.id}
      className="canopy-write-toasts__item"
      onMouseEnter={() => gate.holdToast(t.id)}
      onMouseLeave={() => gate.releaseToast(t.id)}
      onFocus={() => gate.holdToast(t.id)}
      onBlur={() => gate.releaseToast(t.id)}
    >
      <ToastNotification
        kind={toastKind(t)}
        lowContrast
        role="status"
        title=""
        onClose={() => {
          gate.dismissToast(t.id);
          return false;
        }}
      >
        {column && (
          <div className="canopy-write-toast__screen" data-testid="canopy-write-toast-screen">
            {host!.title}
          </div>
        )}
        {/* The contract element: its text is exactly the summary (the
            run drivers compare it; Carbon's icon title and the screen
            title stay outside). */}
        <span
          className="canopy-write-toast__text"
          data-testid="canopy-write-toast"
          data-outcome={t.outcome}
        >
          {t.text}
        </span>
      </ToastNotification>
    </div>
  ));
  let toasts: React.ReactNode = null;
  if (state.toasts.length > 0) {
    toasts = column ? (
      createPortal(
        <div className="canopy-write-toasts__screen" data-screen-title={host!.title}>
          {toastList}
        </div>,
        column
      )
    ) : (
      <div className="canopy-write-toasts" style={TOASTS_STYLE}>
        {toastList}
      </div>
    );
  }
  return (
    <>
      {state.password && (
        <PasswordDialog key={state.password.id} gate={gate} prompt={state.password} />
      )}
      {dialog && <WriteDialog key={dialog.id} gate={gate} dialog={dialog} />}
      {toasts}
    </>
  );
}

/** Provides `gate` to the screen below and renders its dialog and toasts. */
export function ScreenWriteGateProvider({
  gate,
  children,
}: {
  gate: ScreenWriteGate | null;
  children: React.ReactNode;
}) {
  return (
    <WriteGate.Provider value={gate}>
      {children}
      <WriteGateView gate={gate} />
    </WriteGate.Provider>
  );
}
