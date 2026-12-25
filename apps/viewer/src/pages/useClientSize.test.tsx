// The fit area is the pane's client size, taken before paint. A notice that
// mounts above the pane in a later commit (the invalid-screen notice, beside
// the screen it reports on) shrinks the pane without resizing it in a frame
// yet: a ResizeObserver reports only in a later rendering frame, which a busy
// page may not reach for a while, so the screen would be painted at a scale
// fitted to the old size. Here the observer never reports.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { useState } from 'react';
import { useClientSize } from './ScreenPage.js';

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.tagName === 'MAIN' ? Number(this.dataset.height) : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.tagName === 'MAIN' ? 1000 : 0;
    },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientHeight;
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
});

function Pane({ notice }: { notice: boolean }) {
  const [pane, setPane] = useState<HTMLElement | null>(null);
  const size = useClientSize(pane);
  // The notice takes room above the pane in the commit that draws it.
  return (
    <div>
      {notice && <div>notice</div>}
      <main
        ref={setPane}
        data-height={notice ? 473 : 555}
        data-size={`${size.width}x${size.height}`}
      />
    </div>
  );
}

describe('the fit area', () => {
  it('follows a pane that a notice shrinks, in the commit that draws the notice', () => {
    const { container, rerender } = render(<Pane notice={false} />);
    expect(container.querySelector('main')!.getAttribute('data-size')).toBe('1000x555');
    rerender(<Pane notice={true} />);
    expect(container.querySelector('main')!.getAttribute('data-size')).toBe('1000x473');
  });
});
