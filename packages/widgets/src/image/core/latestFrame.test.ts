// latestFrame: one animation frame at a time, latest value wins, never queued.
import { describe, expect, it, vi } from 'vitest';
import { latestFrame } from './latestFrame.js';

function fakeRaf() {
  const queue = new Map<number, (t: number) => void>();
  let next = 1;
  return {
    request: vi.fn((cb: (t: number) => void) => {
      queue.set(next, cb);
      return next++;
    }),
    cancel: vi.fn((h: number) => {
      queue.delete(h);
    }),
    flush() {
      const due = [...queue.values()];
      queue.clear();
      for (const cb of due) cb(0);
    },
    get size() {
      return queue.size;
    },
  };
}

describe('latestFrame', () => {
  it('draws only the latest value pushed before the frame', () => {
    const raf = fakeRaf();
    const draw = vi.fn();
    const f = latestFrame<number>(draw, raf.request, raf.cancel);
    f.push(1);
    f.push(2);
    f.push(3);
    expect(raf.request).toHaveBeenCalledTimes(1);
    expect(f.pending).toBe(true);
    raf.flush();
    expect(draw.mock.calls).toEqual([[3]]);
    expect(f.pending).toBe(false);
  });

  it('requests a new frame for pushes after a draw', () => {
    const raf = fakeRaf();
    const draw = vi.fn();
    const f = latestFrame<string>(draw, raf.request, raf.cancel);
    f.push('a');
    raf.flush();
    f.push('b');
    expect(raf.size).toBe(1);
    raf.flush();
    expect(draw.mock.calls).toEqual([['a'], ['b']]);
  });

  it('does nothing on a frame with nothing pushed', () => {
    const raf = fakeRaf();
    const draw = vi.fn();
    latestFrame(draw, raf.request, raf.cancel);
    raf.flush();
    expect(draw).not.toHaveBeenCalled();
    expect(raf.request).not.toHaveBeenCalled();
  });

  it('cancel drops the waiting value and its frame', () => {
    const raf = fakeRaf();
    const draw = vi.fn();
    const f = latestFrame<number>(draw, raf.request, raf.cancel);
    f.push(1);
    f.cancel();
    expect(raf.cancel).toHaveBeenCalledTimes(1);
    expect(f.pending).toBe(false);
    raf.flush();
    expect(draw).not.toHaveBeenCalled();
    f.push(2);
    raf.flush();
    expect(draw.mock.calls).toEqual([[2]]);
  });

  it('defaults to the browser requestAnimationFrame', () => {
    const request = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => 7);
    const draw = vi.fn();
    latestFrame(draw).push(1);
    expect(request).toHaveBeenCalledTimes(1);
    request.mockRestore();
  });
});
