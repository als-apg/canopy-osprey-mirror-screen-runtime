// What the head of a screen (PageHead.tsx) works with besides the screen and
// its page: the zoom of the pane, the tab's Back/Forward, and the controls a
// workspace gives each of its screen tabs (PageHeadContext). The /s/ page
// gives its one head its own controls.

import { createContext } from 'react';
import type { ViewerConfig } from './config.js';
import type { ScreenTarget } from './screenActions/types.js';
import type { ScreenVerbRegistry, ShortcutRelay } from './screenActions/useScreenActions.js';

export interface ScreenZoom {
  /** The scale in effect (the fit result in a fit mode). */
  scale: number;
  /** Fit width: the screen as wide as its pane, the rest scrolls. */
  fitWidth: boolean;
  /** Fit page: the whole screen in view. */
  fit: boolean;
  onZoomOut(): void;
  onZoomIn(): void;
  onFitWidth(): void;
  onFit(): void;
  onActualSize(): void;
}

/** One direction of a tab's Back/Forward history. */
export interface ScreenHistoryStep {
  /** False when that stack is empty: the button shows disabled. */
  enabled: boolean;
  /** The target's title when it is open in another tab: the click switches there. */
  switchTo?: string;
  onClick(): void;
}

/** A screen tab's Back and Forward. */
export interface ScreenHistory {
  back: ScreenHistoryStep;
  forward: ScreenHistoryStep;
}

/** Whether the open screen is pinned, and the switch. */
export interface ScreenPin {
  pinned: boolean;
  toggle(): void;
}

/** What a head acts with beyond its screen. */
export interface PageHeadControls {
  config?: Readonly<Partial<ViewerConfig>>;
  /** The data browser's PV chooser, when the host has one. */
  plotInDataBrowser?: (screen: ScreenTarget) => void;
  /** The tab's Back and Forward; none (the /s/ page), no buttons. */
  history?: ScreenHistory;
  /** The pin of the screen; none without collections. */
  pin?: ScreenPin;
  /**
   * Where the head hands over its action runner: the workspace's one shortcut
   * listener runs the focused tab's through it. Null: the head binds the
   * shortcuts itself (the /s/ page).
   */
  relay: ShortcutRelay | null;
  /** Where the head publishes its verbs under its tab key, for a host header. */
  verbs?: ScreenVerbRegistry;
}

/**
 * The workspace's controls for the head of the screen tab `key`, or null for
 * none (a bare workspace: the head shows the page and no controls).
 */
export type PageHeadSource = (key: string) => PageHeadControls | null;

export const PageHeadContext = createContext<PageHeadSource | null>(null);
