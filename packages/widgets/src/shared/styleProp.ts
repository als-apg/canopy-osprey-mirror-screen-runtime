/** An authored colour or font prop: a non-empty string, else undefined. */
export function styleProp(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}
