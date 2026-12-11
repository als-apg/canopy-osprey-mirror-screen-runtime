// Global test setup (vite.config.ts `test.setupFiles`), run before every test
// file. jsdom has no ResizeObserver, and dockview-core constructs one for
// every grid it builds. This installs a no-op observer only when none exists,
// so a test that needs its own (vi.stubGlobal) still overrides it, and
// vi.unstubAllGlobals() restores this one.

import { resetChannelIndex } from '../workspace/channelIndexClient.js';
import { inProcessChannelIndex } from './channelIndexInProcess.js';

if (typeof globalThis.ResizeObserver === 'undefined') {
  class NoopResizeObserver implements ResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  globalThis.ResizeObserver = NoopResizeObserver;
}

// jsdom has no Worker either: the channel index's worker runs in-process.
resetChannelIndex(inProcessChannelIndex);
