// The colour mode a screen draws in. A screen whose metadata states
// `colorMode: light` (every caQtDM screen: Qt draws its windows light) draws
// in the light mode of its colours under either viewer theme; a screen
// without it follows the viewer. An embedded screen's own `colorMode`
// governs its subtree; an embed root without one takes the screen around it,
// never the viewer's mode directly.
//
// The context carries the stated mode, or null for "the viewer's": a screen
// that follows the viewer keeps one context value across theme flips, so a
// flip re-renders no widget (the roots mirror the viewer mode imperatively,
// and the leaves that need it, a portaled hover chip, subscribe themselves).

import { createContext, useContext, useSyncExternalStore } from 'react';
import type { ScreenColorMode, ScreenJSON } from '@slaclab/canopy-screen-ir';
import { getMode, subscribe as subscribeMode } from '../theme/modeStore.js';
import type { ThemeMode } from '../theme/modeStore.js';
import { sourceCanvasDefault } from './sources.js';

/** A screen's stated mode; null where it follows the viewer's. */
type ScreenModeValue = ScreenColorMode | null;

/**
 * The mode of the screen around a node, provided at every screen root, embed
 * root and hover display root. Outside any screen: the viewer's.
 */
export const ScreenModeContext = createContext<ScreenModeValue>(null);

/**
 * The mode of a screen root: its own `metadata.colorMode` when stated, else
 * `enclosing` (the embedding screen's mode for an embed root; null, the
 * viewer's, for a top screen or a hover display root).
 */
export function screenModeOf(screen: ScreenJSON, enclosing: ScreenModeValue): ScreenModeValue {
  return screen.metadata.colorMode ?? enclosing;
}

/**
 * The canvas a screen root paints under its nodes: its source's light canvas
 * (caQtDM's `#efefef`) where the screen states the light mode, else none. A
 * top screen or hover display root paints it; an embed root only where its
 * mode differs from its host's (a caInclude is transparent in caQtDM).
 */
export function screenCanvasOf(screen: ScreenJSON): string | undefined {
  return screen.metadata.colorMode === 'light'
    ? sourceCanvasDefault(screen.metadata.source.type)
    : undefined;
}

const noSubscribe = () => () => {};

/**
 * The mode `stated` draws in: itself, else the viewer's, re-rendering the
 * caller on a flip only where it follows the viewer.
 */
export function useDrawnMode(stated: ScreenModeValue): ThemeMode {
  const viewer = useSyncExternalStore(
    stated === null ? subscribeMode : noSubscribe,
    getMode,
    getMode
  );
  return stated ?? viewer;
}

/**
 * The mode the nodes around the caller draw in (`useDrawnMode` of the
 * enclosing screen's). For leaves drawn outside the screen (a portaled hover
 * chip).
 */
export function useScreenMode(): ThemeMode {
  return useDrawnMode(useContext(ScreenModeContext));
}
