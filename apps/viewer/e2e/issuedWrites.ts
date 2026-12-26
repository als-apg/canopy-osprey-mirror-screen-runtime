// The PV writes a gesture causes, for the specs that check a widget writes or
// writes nothing: the values the write route received, and a wait that ends
// when every write the page issued has reached that route.

import { expect } from '@playwright/test';
import type { Page, Request } from '@playwright/test';
import type { PvWrites } from './hostFixture';

/** The values written, in order (optionally to one PV). */
export const written = (puts: PvWrites, pv?: string): unknown[] =>
  puts.writes
    .filter((w) => pv === undefined || w.pv === pv)
    .map((w) => (w.body as { value: unknown }).value);

/** The PV writes the browser issued on a page: counted as they are sent, and as they end. */
const issued = new WeakMap<Page, { count: number; ended: number }>();

/** Counts the PV writes `page` issues from now on, for `settle`. */
export function countIssuedWrites(page: Page): void {
  const seen = { count: 0, ended: 0 };
  const isWrite = (request: Request) =>
    request.method() === 'PUT' && /\/hare\/v1\/pvs\//.test(request.url());
  const end = (request: Request) => {
    if (isWrite(request)) seen.ended += 1;
  };
  page.on('request', (request) => {
    if (isWrite(request)) seen.count += 1;
  });
  page.on('requestfinished', end);
  page.on('requestfailed', end);
  issued.set(page, seen);
}

/** Drawn frames and a drained task queue, twice: every handler of what came before has run. */
export async function frames(page: Page): Promise<void> {
  for (let i = 0; i < 2; i++) {
    await page.evaluate(
      () =>
        new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 0)))
        )
    );
  }
}

/**
 * Waits on the state that follows a gesture, not on a time: the page has
 * handled it (its frames drawn, its queue drained), every PV write it issued
 * has reached the route and been answered, and no answer made it issue another
 * (a write to a PV waits for the one before it).
 */
export async function settle(page: Page, puts: PvWrites): Promise<void> {
  const sent = issued.get(page);
  if (!sent) throw new Error('settle needs countIssuedWrites on this page');
  await frames(page);
  let before: number;
  do {
    before = sent.count;
    await expect
      .poll(() => sent.count - Math.min(puts.count, sent.ended), 'issued writes still open')
      .toBe(0);
    await frames(page);
  } while (sent.count !== before);
}

/** No write past `count`, and no dialog asking for one. */
export async function expectNoWrite(
  page: Page,
  puts: PvWrites,
  count: number,
  why: string
): Promise<void> {
  await settle(page, puts);
  expect(puts.writes.slice(count), why).toEqual([]);
  expect(puts.count, why).toBe(count);
  await expect(page.getByTestId('canopy-write-confirm')).toHaveCount(0);
  await expect(page.getByTestId('canopy-password-dialog')).toHaveCount(0);
}
