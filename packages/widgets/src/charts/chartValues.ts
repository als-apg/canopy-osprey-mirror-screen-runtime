// Small readings of values the plots share.

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export const finiteOrUndefined = (v: unknown): number | undefined =>
  isFiniteNumber(v) ? v : undefined;

/** Two digits, as a clock or a date prints them. */
export const pad2 = (n: number) => String(n).padStart(2, '0');
