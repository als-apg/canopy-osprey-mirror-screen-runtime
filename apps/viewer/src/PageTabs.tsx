// The tab row of a page: one entry for each screen the open screen names as
// a tab of its page (pageTabs.ts), on the top edge of the pane, above the
// screen and outside its zoom.
//
// A tab is a link to a screen. A click opens it in place of the open screen,
// as a link in the screen does, so Back returns to the tab before. With Ctrl
// or Cmd held, or a middle click, it opens beside the open screen instead (a
// new workspace tab, or a window where there is no workspace). The entry of
// the open screen is marked `aria-current="page"` and does nothing.
//
// The row scrolls sideways when the pane is narrower than its tabs, and the
// current entry is kept in view.

import { useContext, useLayoutEffect, useRef } from 'react';
import type { MouseEvent } from 'react';
import { ActionHostContext } from '@slaclab/canopy-screen-runtime';
import type { PageTabs as Tabs } from './pageTabs.js';
import './PageTabs.css';

export function PageTabs({ page }: { page: Tabs }) {
  const { tabs, current: open } = page;
  const host = useContext(ActionHostContext);
  const openTab = useRef<HTMLButtonElement | null>(null);
  // The open screen's tab stays in view when the row is wider than the pane.
  useLayoutEffect(() => {
    openTab.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [tabs, open]);

  const go = (path: string, beside: boolean) => {
    void (async () => {
      const url = await host.resolveManifest(path);
      if (url === null || url === undefined) {
        host.showError(`No screen for ${path}`);
        return;
      }
      if (beside) host.openWindow(url);
      else host.navigate(url);
    })().catch((err: unknown) => {
      host.showError(err instanceof Error ? err.message : String(err));
    });
  };

  return (
    <nav className="page-tabs" aria-label="Views of this page" data-testid="page-tabs">
      {tabs.map((entry, index) => {
        const current = index === open;
        return (
          <button
            key={entry.label}
            ref={current ? openTab : undefined}
            type="button"
            className={'page-tabs__tab' + (current ? ' page-tabs__tab--current' : '')}
            aria-current={current ? 'page' : undefined}
            onClick={(event: MouseEvent) => {
              if (!current) go(entry.path, event.ctrlKey || event.metaKey);
            }}
            onAuxClick={(event: MouseEvent) => {
              if (event.button !== 1) return;
              event.preventDefault();
              go(entry.path, true);
            }}
          >
            {entry.label}
          </button>
        );
      })}
    </nav>
  );
}
