// One bit of a channel's integer value: the `bit` a state widget shows and,
// for a control, the only bit it changes. Pure, so reading and the
// read-modify-write are tested without rendering.

/** Why a control on one bit writes nothing: it has no current word to change one bit of. */
export const BIT_VALUE_UNKNOWN = 'The current value is not known, so one bit of it cannot be set';

/**
 * The `bit` of `props`: a whole number from 0 to 31, or the digits of one (a
 * macro the screen substitutes, such as `${CH}`, arrives as text), else
 * undefined (the whole value).
 */
export function widgetBit(props: Readonly<Record<string, unknown>>): number | undefined {
  const raw = props.bit;
  const bit = typeof raw === 'string' && /^\s*\d{1,2}\s*$/.test(raw) ? Number(raw) : raw;
  return typeof bit === 'number' && Number.isInteger(bit) && bit >= 0 && bit <= 31
    ? bit
    : undefined;
}

/** `value` as a 32-bit word, or null when it is not a whole number. */
function word(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value >>> 0 : null;
}

/** Whether `bit` of `value` is set; false for a value that is no whole number. */
export function bitIsSet(value: unknown, bit: number): boolean {
  const w = word(value);
  return w !== null && ((w >>> bit) & 1) === 1;
}

/** `current` with `bit` set (`on`) or cleared, or null when `current` is no whole number. */
export function withBit(current: unknown, bit: number, on: boolean): number | null {
  const w = word(current);
  if (w === null) return null;
  const mask = (1 << bit) >>> 0;
  return (on ? w | mask : w & ~mask) >>> 0;
}

/** `current` with `bit` flipped, or null when `current` is no whole number. */
export function flippedBit(current: unknown, bit: number): number | null {
  const w = word(current);
  return w === null ? null : (w ^ (1 << bit)) >>> 0;
}
