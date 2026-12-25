// A scope's subscriptions to its parent's channels, held across a hand-over.

import type { SubscribeOptions } from '@slaclab/canopy-client';
import type { PVListener, PVService } from '@slaclab/canopy-screen-widgets';

/**
 * A parent channel, held across a hand-over within one commit. React runs a
 * commit's cleanups before its new effects: when the pages of a tab are
 * switched and both read one channel, the leaving page releases before the
 * arriving page subscribes. Were that release the channel's last hold, the
 * parent would drop the channel and forget its value, and every reader would
 * read it lost until the server answered again: a lost cue blinks, a formula
 * input reported lost ends its seed, a caCartesianPlot's count cap lifts and
 * stays lifted while its count channel holds still. In caQtDM every tab page
 * lives at once and the channel stays connected. So the last hold this scope
 * has on a channel is released at the end of the task (a microtask, after the
 * commit), and a subscribe within it keeps the channel held: the parent is
 * never asked to drop and re-add it. Any other release, and every release
 * from `suspend()` until `resume()`, reaches the parent at once, and
 * `releaseHeld()` lets go of the holds still kept.
 */
export class HeldChannels {
  private readonly parent: PVService;
  /** Per channel, the readers that hold it. */
  private readonly holds = new Map<string, number>();
  /** Last holds kept to the end of the task. */
  private readonly heldReleases = new Set<() => void>();
  /** Every release reaches the parent at once. */
  private suspended = false;

  constructor(parent: PVService) {
    this.parent = parent;
  }

  subscribe(pvName: string, listener: PVListener, options?: SubscribeOptions): () => void {
    const stop = this.parent.subscribe(pvName, listener, options);
    this.holds.set(pvName, (this.holds.get(pvName) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (this.holds.get(pvName) ?? 1) - 1;
      if (left > 0) {
        this.holds.set(pvName, left);
        stop();
        return;
      }
      this.holds.delete(pvName);
      if (this.suspended) {
        stop();
        return;
      }
      const release = () => {
        if (this.heldReleases.delete(release)) stop();
      };
      this.heldReleases.add(release);
      queueMicrotask(release);
    };
  }

  /** From here on a release keeps the channel held to the end of the task. */
  resume(): void {
    this.suspended = false;
  }

  /** From here on every release reaches the parent at once. */
  suspend(): void {
    this.suspended = true;
  }

  /** Lets go now of the holds kept to the end of the task. */
  releaseHeld(): void {
    for (const release of [...this.heldReleases]) release();
  }
}
