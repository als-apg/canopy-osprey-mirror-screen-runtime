// The bars a scroll area draws are known when it is first drawn, not a frame
// later: Qt lays out its bars before the area is shown. A ResizeObserver
// reports only in a later rendering frame, so here it never reports; the
// first commit must already measure the content (a viewport 100 px high over
// 300 px of content: an as-needed bar, and a thumb shorter than its track).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { QtScrollViewport } from './QtScrollViewport.js';

const geometry = {
  scrollHeight: (el: HTMLElement) => (el.hasAttribute('data-scroll-viewport') ? 300 : 0),
  clientHeight: (el: HTMLElement) =>
    el.hasAttribute('data-scroll-viewport') ? parseFloat(el.style.height) : 0,
  scrollWidth: (el: HTMLElement) =>
    el.hasAttribute('data-scroll-viewport') ? parseFloat(el.style.width) : 0,
  clientWidth: (el: HTMLElement) =>
    el.hasAttribute('data-scroll-viewport') ? parseFloat(el.style.width) : 0,
  // The content box: as wide as it is drawn, at the viewport's left edge.
  offsetWidth: (el: HTMLElement) => parseFloat(el.style.width) || 0,
  offsetLeft: () => 0,
};

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  for (const [key, get] of Object.entries(geometry)) {
    Object.defineProperty(HTMLElement.prototype, key, {
      configurable: true,
      get(this: HTMLElement) {
        return get(this);
      },
    });
  }
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  for (const key of Object.keys(geometry)) {
    delete (HTMLElement.prototype as unknown as Record<string, unknown>)[key];
  }
});

function draw(scrollY: 'auto' | 'scroll', scrollX: 'auto' | 'hidden' = 'hidden') {
  const { container } = render(
    <QtScrollViewport inset={0} width={200} height={100} scrollX={scrollX} scrollY={scrollY}>
      <div style={{ width: 180, height: 300 }} />
    </QtScrollViewport>
  );
  return container;
}

describe('a scroll area when first drawn', () => {
  it('draws the as-needed bar its content needs', () => {
    expect(draw('auto').querySelector('[data-scroll-bar="vertical"]')).not.toBeNull();
  });

  // 180 px of content fits beside the bar down (200 - 15): no bar across,
  // though the viewport, still 200 px wide before the bar down takes its
  // room, reports itself as the content's width.
  it('draws no bar across for content that fits beside the bar down', () => {
    const area = draw('auto', 'auto');
    expect(area.querySelector('[data-scroll-bar="vertical"]')).not.toBeNull();
    expect(area.querySelector('[data-scroll-bar="horizontal"]')).toBeNull();
  });

  it("sizes an always-on bar's thumb to the content", () => {
    const thumb = draw('scroll').querySelector<HTMLElement>(
      '[data-scroll-bar="vertical"] [data-scroll-thumb]'
    );
    expect(thumb).not.toBeNull();
    expect(parseFloat(thumb!.style.height)).toBeLessThan(100);
  });
});
