// The row of a page (pageTabs.ts), on the top edge of the pane, above the
// screen and outside its zoom: the way up at the left, then one tab for each
// screen of the page, then the identifier of the thing at the right end.
// Each part shows only when the open screen states it.
//
// The row sits in the pane and not in the header with the screen's title:
// a workspace whose header the host draws, and a single tile, show no
// header of the viewer's, and a tile's header drops its title when narrow.
//
// The way up (`‹ Sector 1`) and each tab are links to a screen. A click opens
// it in place of the open screen, as a link in the screen does, so Back
// returns to the screen before. With Ctrl or Cmd held, or a middle click, it
// opens beside the open screen instead (a new workspace tab, or a window
// where there is no workspace). The tab of the open screen is marked
// `aria-current="page"`, and a click on it does nothing. The identifier is
// text that can be selected and copied.
//
// The tabs scroll sideways when the pane is narrower than the row, and the
// current tab is kept in view.

import { useContext, useLayoutEffect, useRef } from 'react';
import type { MouseEvent } from 'react';
import { ActionHostContext } from '@slaclab/canopy-screen-runtime';
import type { StatedPage } from './pageTabs.js';
import './PageTabs.css';

/** Click and middle-click handlers of a link to the screen at `path`. */
function linkHandlers(go: (path: string, beside: boolean) => void, path: string) {
  return {
    onClick: (event: MouseEvent) => go(path, event.ctrlKey || event.metaKey),
    onAuxClick: (event: MouseEvent) => {
      if (event.button !== 1) return;
      event.preventDefault();
      go(path, true);
    },
  };
}

export function PageTabs({ page }: { page: StatedPage }) {
  const { tabs, id, up } = page;
  const host = useContext(ActionHostContext);
  const openTab = useRef<HTMLButtonElement | null>(null);
  // The open screen's tab stays in view when the row is wider than the pane.
  useLayoutEffect(() => {
    openTab.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [tabs]);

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
    <div className="page-tabs" data-testid="page-tabs">
      {up && (
        <button
          type="button"
          className="page-tabs__up"
          aria-label={`Up to ${up.label}`}
          title={`Up to ${up.label}`}
          {...linkHandlers(go, up.path)}
        >
          {`‹ ${up.label}`}
        </button>
      )}
      {tabs && (
        <nav className="page-tabs__tabs" aria-label="Views of this page">
          {tabs.tabs.map((entry, index) => {
            const current = index === tabs.current;
            const link = linkHandlers(go, entry.path);
            return (
              <button
                key={entry.label}
                ref={current ? openTab : undefined}
                type="button"
                className={'page-tabs__tab' + (current ? ' page-tabs__tab--current' : '')}
                aria-current={current ? 'page' : undefined}
                onClick={current ? undefined : link.onClick}
                onAuxClick={link.onAuxClick}
              >
                {entry.label}
              </button>
            );
          })}
        </nav>
      )}
      {id !== null && (
        <span className="page-tabs__id" title="Identifier" data-testid="page-id">
          {id}
        </span>
      )}
    </div>
  );
}
