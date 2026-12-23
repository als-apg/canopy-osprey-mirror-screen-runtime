// The bar over a screen the host reopened with a source to restore from
// (viewState.ts): it names the source and offers "Restore setpoints", or says
// why they cannot be restored. The rules are in restore.ts. The host is asked
// once per hand-off, when the bar appears; nothing is written before the
// operator's click, and the button waits until the screen is drawn.
//
// Without the route in the viewer's config there is no bar. In the workspace
// the config is the one its heads work with (PageHeadContext), which a bare
// workspace does not give.

import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Button } from '@carbon/react';
import type { ViewerConfig } from '../config.js';
import { PageHeadContext } from '../headControls.js';
import { askRecord, otherScreen, restoreSetpoints, targetName } from './restore.js';
import type { RestoreAsk, RestorePage } from './restore.js';
import type { ScreenHandoff } from './viewState.js';

const BAR: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '1rem',
  padding: '0.25rem 0.25rem 0.25rem 1rem',
  border: '1px solid var(--canopy-border)',
  background: 'var(--canopy-bg-panel)',
  fontSize: '0.875rem',
};
const TEXT: React.CSSProperties = { flex: 1, minInlineSize: 0, overflowWrap: 'anywhere' };

export function RestoreBar({
  handoff,
  tabKey,
  config: own,
  page,
  status,
}: {
  /** The host's hand-off, naming a source. Each one is asked for anew. */
  handoff: ScreenHandoff;
  /** The workspace tab of the screen. */
  tabKey?: string;
  /** The config of a page of its own. */
  config?: Readonly<Partial<ViewerConfig>>;
  /** The page the setpoints are restored on. */
  page: Omit<RestorePage, 'status'>;
  /** Its screen status. */
  status: {
    readonly get: () => RestorePage['status'];
    readonly subscribe: (listener: () => void) => () => void;
  };
}) {
  const source = useContext(PageHeadContext);
  const config = own ?? (tabKey !== undefined ? source?.(tabKey)?.config : undefined);
  const path = config?.recordRestore?.path;
  const id = handoff.restore;
  const drawn = useSyncExternalStore(status.subscribe, status.get) === 'drawn';

  const [asked, setAsked] = useState<{ for: ScreenHandoff; answer: RestoreAsk } | null>(null);
  const [said, setSaid] = useState<{ for: ScreenHandoff; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const latest = useRef(page);
  useLayoutEffect(() => {
    latest.current = page;
  });

  useEffect(() => {
    if (path === undefined || id === null) return;
    const request = new AbortController();
    void askRecord(path, id, request.signal).then((answer) => {
      if (!request.signal.aborted) setAsked({ for: handoff, answer });
    });
    return () => request.abort();
  }, [path, id, handoff]);

  if (path === undefined || id === null) return null;

  const answer = asked?.for === handoff ? asked.answer : null;
  const reply = answer !== null && 'reply' in answer ? answer.reply : null;
  const refused =
    answer !== null && 'refused' in answer
      ? answer.refused
      : reply === null
        ? null
        : (otherScreen(reply, page) ??
          (reply.values.size === 0 ? 'It holds no setpoint to restore' : null));

  const restore = async () => {
    // A second click must not start a second run.
    if (reply === null || running.current) return;
    running.current = true;
    setBusy(true);
    setSaid(null);
    try {
      const text = await restoreSetpoints(reply, () => ({
        ...latest.current,
        status: status.get(),
      }));
      setSaid(text === null ? null : { for: handoff, text });
    } catch {
      setSaid({ for: handoff, text: 'The controls could not be asked' });
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const stopped = said?.for === handoff ? said.text : null;
  const text =
    answer === null
      ? `Reading the setpoints of ${id}`
      : refused !== null
        ? `The setpoints of ${id} cannot be restored. ${refused}.`
        : `Setpoints recorded in ${id} on ${targetName(reply!.target)}.` +
          (stopped === null ? '' : ` Not restored. ${stopped}.`);
  return (
    // The notice class of the page column: its margin, and not printed.
    <div className="viewer-invalid-screen" data-testid="canopy-restore-bar" style={BAR}>
      <span role="status" style={TEXT}>
        {text}
      </span>
      {reply !== null && refused === null && (
        <Button
          size="sm"
          data-testid="canopy-restore"
          disabled={busy || !drawn}
          onClick={() => void restore()}
        >
          Restore setpoints
        </Button>
      )}
    </div>
  );
}
