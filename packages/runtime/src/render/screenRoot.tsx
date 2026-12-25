// How a screen root is painted: its fonts, its canvas and the zone of its mode.

import type { CSSProperties, ReactNode } from 'react';
import { Theme } from '@carbon/react';
import type { ScreenJSON } from '@slaclab/canopy-screen-ir';
import { RENDER_PROFILES } from '@slaclab/canopy-screen-widgets';
import type { RenderMode } from '@slaclab/canopy-screen-widgets';
import { CONVERTED_SOURCES } from './sources.js';
import { screenCanvasOf } from './screenMode.js';

/**
 * The face a screen draws in: the profile's screen font if it was converted
 * from Phoebus, EDM, caQtDM or a Qt Designer file.
 */
export function screenFontOf(screen: ScreenJSON, mode: RenderMode): string | null {
  return CONVERTED_SOURCES.has(screen.metadata.source.type)
    ? RENDER_PROFILES[mode].screenFont
    : null;
}

/**
 * A screen's font where it differs from the one around it: the face, and the
 * `--canopy-font-screen` the widgets that set their own face (readouts,
 * entries, buttons) draw in; a native screen inside a converted one returns
 * to the house font.
 */
export function screenFontStyle(own: string | null, around: string | null): CSSProperties {
  if (own === around) return {};
  return own === null
    ? ({ '--canopy-font-screen': 'initial', fontFamily: 'var(--canopy-font-ui)' } as CSSProperties)
    : ({ '--canopy-font-screen': own, fontFamily: own } as CSSProperties);
}

/**
 * The face `fontFace: fixed-width` draws in, as `--canopy-font-fixed`: on a
 * caQtDM screen caQtDM's own fixed face, "Lucida Sans Typewriter", then
 * monospace where it is not installed; monospace on every other screen. Set
 * on every screen and embed, so an embed draws in its own source's face.
 */
export function fixedFontStyle(screen: ScreenJSON): CSSProperties {
  const face =
    screen.metadata.source.type === 'caqtdm-converter'
      ? "'Lucida Sans Typewriter', monospace"
      : 'monospace';
  return { '--canopy-font-fixed': face } as CSSProperties;
}

/**
 * A Carbon theme zone for the nodes of a screen in a stated light mode, so
 * Carbon's tokens resolve light under the dark viewer theme too. It draws no
 * box (`display: contents`): positions and sizes are the screen's.
 */
export function LightZone({ children }: { children: ReactNode }) {
  return (
    <Theme theme="white" style={{ display: 'contents' }}>
      {children}
    </Theme>
  );
}

/** A screen root's canvas paint; nothing where it paints none. */
export function canvasStyle(canvas: string | undefined): CSSProperties {
  return canvas === undefined ? {} : { backgroundColor: canvas };
}

/**
 * The box of a screen drawn as a window of its own (the top screen, a hover
 * display): its authored size, clipped, in its own fonts, over its canvas.
 */
export function windowRootStyle(screen: ScreenJSON, screenFont: string | null): CSSProperties {
  return {
    position: 'relative',
    width: screen.metadata.size.width,
    height: screen.metadata.size.height,
    overflow: 'hidden',
    ...screenFontStyle(screenFont, null),
    ...fixedFontStyle(screen),
    ...canvasStyle(screenCanvasOf(screen)),
  };
}

/** The nodes of a screen root, in a {@link LightZone} where its mode is stated light. */
export function ModeZone({ mode, children }: { mode: string | null; children: ReactNode }) {
  return mode === 'light' ? <LightZone>{children}</LightZone> : children;
}
