// A strip chart trace's recorded samples: a growable ring of times and values,
// trimmed to the window as samples arrive, and reduced per pixel column to draw.

/** A recorded sample: time in ms and the value, or null for a gap (no value). */
export type Sample = [number, number | null];

/**
 * Time resolution of a recording: the window holds at most three samples (the
 * lowest, the highest and the latest) per 1/BUCKETS of its span, so a channel
 * updating faster than that stays bounded and keeps its extremes.
 */
const BUCKETS = 16_384;

const INITIAL_CAPACITY = 64;

/**
 * One trace's samples in time order. `push` keeps what the window from
 * `now - rangeMs` needs: the samples inside it and the last one before it (the
 * value held at the window's start). Appending, trimming and merging are O(1)
 * amortised; nothing is copied except when the ring grows.
 */
export class SampleRing {
  #times = new Float64Array(INITIAL_CAPACITY);
  /** NaN stands for a gap. */
  #values = new Float64Array(INITIAL_CAPACITY);
  #head = 0;
  #size = 0;

  get length(): number {
    return this.#size;
  }

  time(i: number): number {
    return this.#times[(this.#head + i) % this.#times.length]!;
  }

  value(i: number): number | null {
    const v = this.#values[(this.#head + i) % this.#values.length]!;
    return Number.isNaN(v) ? null : v;
  }

  /**
   * Records `value` at `t`. A repeat of the last value is not recorded unless
   * `repeats` is set (points drawn per sample); a repeated gap never is.
   */
  push(t: number, value: number | null, now: number, rangeMs: number, repeats = false): void {
    const size = this.#size;
    if (size > 0) {
      const last = this.value(size - 1);
      if (last === value && (value === null || !repeats)) {
        this.#trim(now - rangeMs);
        return;
      }
    }
    if (value !== null) this.#mergeBucket(t, value, rangeMs);
    else this.#append(t, value);
    this.#trim(now - rangeMs);
  }

  /** The samples, oldest first. */
  toArray(): Sample[] {
    const out: Sample[] = [];
    for (let i = 0; i < this.#size; i++) out.push([this.time(i), this.value(i)]);
    return out;
  }

  /**
   * Appends, or, when the latest bucket already holds three values, keeps of
   * those and the new one only the lowest, the highest and the new one.
   */
  #mergeBucket(t: number, value: number, rangeMs: number): void {
    const width = rangeMs / BUCKETS;
    const bucket = Math.floor(t / width);
    const size = this.#size;
    let inBucket = 0;
    while (inBucket < 3 && inBucket < size) {
      const i = size - 1 - inBucket;
      if (this.value(i) === null || Math.floor(this.time(i) / width) !== bucket) break;
      inBucket++;
    }
    if (inBucket < 3) {
      this.#append(t, value);
      return;
    }
    const held: Sample[] = [];
    for (let i = size - 3; i < size; i++) held.push([this.time(i), this.value(i)]);
    held.push([t, value]);
    let lo = 0;
    let hi = 0;
    for (let i = 1; i < held.length; i++) {
      if (held[i]![1]! < held[lo]![1]!) lo = i;
      if (held[i]![1]! > held[hi]![1]!) hi = i;
    }
    this.#size -= 3;
    for (let i = 0; i < held.length; i++) {
      if (i === lo || i === hi || i === held.length - 1) this.#append(held[i]![0], held[i]![1]);
    }
  }

  #append(t: number, value: number | null): void {
    if (this.#size === this.#times.length) this.#grow();
    const at = (this.#head + this.#size) % this.#times.length;
    this.#times[at] = t;
    this.#values[at] = value ?? Number.NaN;
    this.#size++;
  }

  /** Drops from the front while the second sample is still before `start`. */
  #trim(start: number): void {
    while (this.#size >= 2 && this.time(1) < start) {
      this.#head = (this.#head + 1) % this.#times.length;
      this.#size--;
    }
  }

  #grow(): void {
    const capacity = this.#times.length * 2;
    const times = new Float64Array(capacity);
    const values = new Float64Array(capacity);
    for (let i = 0; i < this.#size; i++) {
      const from = (this.#head + i) % this.#times.length;
      times[i] = this.#times[from]!;
      values[i] = this.#values[from]!;
    }
    this.#times = times;
    this.#values = values;
    this.#head = 0;
  }
}

/**
 * `ring`'s samples reduced for a plot `columns` pixels wide spanning `start` to
 * `end`: per column, of each run of values between gaps, the first, lowest,
 * highest and last, in time order; every gap kept so the line still breaks. A
 * ring with no more than two samples per column is returned whole.
 */
export function decimate(ring: SampleRing, start: number, end: number, columns: number): Sample[] {
  const n = ring.length;
  if (n <= 2 * columns) return ring.toArray();
  const out: Sample[] = [];
  const scale = columns / Math.max(end - start, 1);
  let column = -1;
  // The current run: indexes of its first, lowest, highest and last value.
  let first = -1;
  let lo = -1;
  let hi = -1;
  let last = -1;
  const flush = () => {
    if (first === -1) return;
    const keep = [...new Set([first, lo, hi, last])].sort((a, b) => a - b);
    for (const i of keep) out.push([ring.time(i), ring.value(i)]);
    first = -1;
  };
  for (let i = 0; i < n; i++) {
    const c = Math.min(columns - 1, Math.max(0, Math.floor((ring.time(i) - start) * scale)));
    if (c !== column) {
      flush();
      column = c;
    }
    const v = ring.value(i);
    if (v === null) {
      flush();
      out.push([ring.time(i), null]);
      continue;
    }
    if (first === -1) {
      first = lo = hi = last = i;
      continue;
    }
    if (v < ring.value(lo)!) lo = i;
    if (v > ring.value(hi)!) hi = i;
    last = i;
  }
  flush();
  return out;
}
