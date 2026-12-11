// The strip chart's per-trace recording ring and its per-pixel decimation.
import { describe, expect, it } from 'vitest';
import { SampleRing, decimate, type Sample } from './sampleRing.js';

function record(pushes: [number, number | null, number][], rangeMs: number, repeats = false) {
  const ring = new SampleRing();
  for (const [t, v, now] of pushes) ring.push(t, v, now, rangeMs, repeats);
  return ring;
}

describe('SampleRing', () => {
  it('keeps the window and the value held at its start', () => {
    const ring = record(
      [
        [0, 1, 0],
        [5_000, 2, 5_000],
        [12_000, 3, 12_000],
        [20_000, 4, 20_000],
      ],
      10_000
    );
    // Window 10 s to 20 s: the value at 5 s holds at its start.
    expect(ring.toArray()).toEqual([
      [5_000, 2],
      [12_000, 3],
      [20_000, 4],
    ]);
    expect(
      record(
        [
          [0, 1, 0],
          [9_000, 2, 15_000],
        ],
        10_000
      ).toArray()
    ).toEqual([
      [0, 1],
      [9_000, 2],
    ]);
  });

  it('does not repeat a value, and records a gap', () => {
    const ring = record(
      [
        [0, 1, 0],
        [1_000, 1, 1_000],
      ],
      10_000
    );
    expect(ring.toArray()).toEqual([[0, 1]]);
    ring.push(2_000, null, 2_000, 10_000);
    ring.push(3_000, null, 3_000, 10_000);
    expect(ring.toArray()).toEqual([
      [0, 1],
      [2_000, null],
    ]);
  });

  it('keeps a repeated value when asked (points drawn per sample)', () => {
    const ring = record(
      [
        [0, 1, 0],
        [1_000, 1, 1_000],
        [2_000, null, 2_000],
        [3_000, null, 3_000],
      ],
      10_000,
      true
    );
    expect(ring.toArray()).toEqual([
      [0, 1],
      [1_000, 1],
      [2_000, null],
    ]);
  });

  it('keeps only the window over 100,000 samples', () => {
    const ring = new SampleRing();
    for (let i = 0; i < 100_000; i++) ring.push(i, i, i, 10_000);
    const all = ring.toArray();
    expect(all.length).toBeLessThanOrEqual(10_002);
    expect(all[0]![0]).toBe(89_998);
    expect(all[all.length - 1]).toEqual([99_999, 99_999]);
  });

  it('bounds a channel faster than the window resolution, keeping its extremes', () => {
    const ring = new SampleRing();
    const rangeMs = 10_000;
    // 100 samples per ms: far more than the window's 16,384 buckets hold.
    for (let i = 0; i < 1_000_000; i++) {
      const t = i / 100;
      const v = i === 500_000 ? 1e6 : i === 600_000 ? -1e6 : Math.sin(i);
      ring.push(t, v, t, rangeMs);
    }
    const all = ring.toArray();
    expect(all.length).toBeLessThanOrEqual(3 * 16_385 + 1);
    const values = all.map(([, v]) => v);
    expect(values).toContain(1e6);
    expect(values).toContain(-1e6);
    expect(all[all.length - 1]![1]).toBe(Math.sin(999_999));
    for (let i = 1; i < all.length; i++) expect(all[i]![0]).toBeGreaterThanOrEqual(all[i - 1]![0]);
  });
});

describe('decimate', () => {
  it('reduces to first/min/max/last per pixel column, keeping a gap', () => {
    const ring = new SampleRing();
    const n = 100_000;
    for (let i = 0; i < n; i++) {
      const v = i === 50_000 ? null : i === 12_345 ? 500 : i === 77_777 ? -500 : Math.sin(i / 10);
      ring.push(i, v, i, n, true);
    }
    const data: Sample[] = decimate(ring, 0, n, 200);
    // Four per column, and the gap's column split in two runs around it.
    expect(data.length).toBeLessThanOrEqual(4 * 200 + 5);
    const values = data.map(([, v]) => v);
    expect(values).toContain(500);
    expect(values).toContain(-500);
    expect(data).toContainEqual([50_000, null]);
    for (let i = 1; i < data.length; i++)
      expect(data[i]![0]).toBeGreaterThanOrEqual(data[i - 1]![0]);
  });

  it('passes a short trace through unchanged', () => {
    const ring = record(
      [
        [0, 1, 0],
        [1_000, 2, 1_000],
        [2_000, null, 2_000],
      ],
      10_000
    );
    expect(decimate(ring, -9_000, 1_000, 200)).toEqual(ring.toArray());
  });
});
