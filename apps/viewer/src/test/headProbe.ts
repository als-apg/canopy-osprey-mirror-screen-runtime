// The head of a screen as ScreenPage renders it, for the tests that put a
// probe in ScreenPage's place: the real PageHead, with the tab's zoom (the
// manual scale, else 100%) and the target the probe reports.

import { createElement } from 'react';
import { useHref } from 'react-router-dom';
import { PageHead } from '../PageHead.js';
import { EMPTY_PAGE } from '../pageTabs.js';
import type { ScreenTarget } from '../screenActions/types.js';
import { urlForKey } from '../workspace/workspaceUrl.js';
import { useZoom } from '../ZoomContext.js';
import { stepZoom } from '../zoom.js';

export function ProbeHead({
  tabKey,
  title,
  screen,
}: {
  tabKey?: string;
  title: string;
  screen: ScreenTarget | null;
}) {
  const zoom = useZoom();
  const scale = zoom.mode === 'manual' ? zoom.scale : 1;
  const href = useHref(urlForKey(tabKey ?? null));
  return createElement(PageHead, {
    page: EMPTY_PAGE,
    title,
    screen,
    tabKey,
    link: new URL(href, window.location.href).href,
    zoom: {
      scale,
      fitWidth: zoom.mode === 'width',
      fit: zoom.mode === 'fit',
      onZoomOut: () => zoom.setManual(stepZoom(scale, -1)),
      onZoomIn: () => zoom.setManual(stepZoom(scale, 1)),
      onFitWidth: zoom.setFitWidth,
      onFit: zoom.setFit,
      onActualSize: zoom.setActual,
    },
  });
}
