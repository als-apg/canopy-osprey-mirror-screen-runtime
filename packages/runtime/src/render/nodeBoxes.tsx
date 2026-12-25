// What stands in a node's box when its widget is not drawn: the placeholder of a
// type the viewer does not draw, an error, and the boundary that catches a crash.

import { Component } from 'react';
import type { CSSProperties, ReactNode } from 'react';

// ── Small labeled boxes (placeholder / error) ───────────────────────────────

const BOX_BASE: CSSProperties = {
  width: '100%',
  height: '100%',
  boxSizing: 'border-box',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 2,
  fontSize: 11,
  textAlign: 'center',
  overflow: 'hidden',
  padding: 4,
  userSelect: 'none',
};

/** A placeholder's text and ground: the host's secondary text on its raised surface. */
export const PLACEHOLDER_TEXT =
  'var(--canopy-host-text-secondary, var(--cds-text-secondary, #525252))';

export const PLACEHOLDER_GROUND = 'var(--canopy-host-bg-elevated, var(--cds-layer-01, #ffffff))';

/** The least box height that holds a placeholder's two lines; lower boxes get one. */
const PLACEHOLDER_TWO_LINES = 36;

/**
 * A stand-in for a widget the viewer cannot draw: `title` (why) over `detail`
 * (the class or type). A box too low for both shows the detail alone on one
 * clipped line; the tooltip always says both.
 */
export function PlaceholderBox({
  title,
  detail,
  height,
  calcBox,
}: {
  title: string;
  detail?: string;
  height: number;
  /** caQtDM's not-converted caCalc: its own empty label box; the value is the hover. */
  calcBox?: string;
}) {
  if (calcBox !== undefined) {
    // caCalc is an ESimpleLabel, black on Qt::lightGray (cacalc.cpp:32-50):
    // with no value it is that plain box, square and unframed.
    return (
      <div
        data-testid="widget-placeholder"
        style={{ width: '100%', height: '100%', background: '#c0c0c0' }}
        title={calcBox}
      />
    );
  }
  const tip = detail ? `${title}: ${detail}` : title;
  // The stand-in lies on whatever canvas the screen paints, so it brings its
  // own ground: the host's raised surface and secondary text, which read at
  // well over 4.5:1 in either theme (#525252 on #ffffff without a host).
  const frame: CSSProperties = {
    ...BOX_BASE,
    border: '1px dashed #8d8d8d',
    color: PLACEHOLDER_TEXT,
    background: PLACEHOLDER_GROUND,
  };
  if (height < PLACEHOLDER_TWO_LINES) {
    return (
      <div
        data-testid="widget-placeholder"
        style={{ ...frame, padding: '0 2px', fontSize: Math.max(8, Math.min(11, height - 4)) }}
        title={tip}
      >
        <span
          style={{
            maxWidth: '100%',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {detail ?? title}
        </span>
      </div>
    );
  }
  return (
    <div data-testid="widget-placeholder" style={frame} title={tip}>
      <span>{title}</span>
      {detail && <span style={{ wordBreak: 'break-all' }}>{detail}</span>}
    </div>
  );
}

/** The file name of a screen ref: its last path segment. */
export function fileNameOf(ref: string): string {
  const path = ref.split(/[?#]/)[0]!;
  return path.slice(path.lastIndexOf('/') + 1) || ref;
}

/**
 * Why a screen could not be loaded, as an operator reads it: the reason
 * without the address it was fetched from (`404 Not Found fetching
 * http://host/x/y.screen.json` is `404 Not Found`). A message that is only an
 * address says the file could not be loaded.
 */
export function loadFailure(message: string): string {
  const reason = message
    .replace(/\s*\bfetching\s+\S+/gi, '')
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[:,;]$/, '')
    .trim();
  return reason === '' ? 'the file could not be loaded' : reason;
}

export function ErrorBox({ title, detail }: { title: string; detail?: string }) {
  return (
    <div
      data-testid="widget-error"
      style={{ ...BOX_BASE, border: '1px solid #da1e28', color: '#da1e28' }}
      title={detail ?? title}
    >
      <span>⚠ {title}</span>
      {detail && <span style={{ wordBreak: 'break-all' }}>{detail}</span>}
    </div>
  );
}

// ── Per-widget error boundary ───────────────────────────────────────────────

interface BoundaryProps {
  widgetId: string;
  widgetType: string;
  children: ReactNode;
}

export class WidgetErrorBoundary extends Component<BoundaryProps, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(`widget '${this.props.widgetId}' (${this.props.widgetType}) crashed:`, error);
  }

  render() {
    if (this.state.error) {
      return (
        <ErrorBox title={`${this.props.widgetType} failed`} detail={this.state.error.message} />
      );
    }
    return this.props.children;
  }
}
