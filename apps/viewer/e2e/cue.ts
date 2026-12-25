// The no-state cue (ND-53, ND-62) as a browser test reads it: the layer a node
// draws after its widget, an aria-hidden span that is the node's last child.
// The e2e twin of packages/runtime/test/cue.ts.

import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

/** The selector of a node's no-state cue layer, from the node. */
export const CUE_LAYER = ':scope > [data-canopy-link-cue]';

/** The no-state cue layer of `node` (a `[data-node-id]` element); none when it draws none. */
export function cueLayer(node: Locator): Locator {
  return node.locator(CUE_LAYER);
}

/**
 * The outline the no-state cue of `node` draws; '' when it draws none. The
 * no-answer outline (ND-106) paints its dashes on four edges, read as
 * `dashed` and their paint.
 */
export function cueOutline(node: Locator): Promise<string> {
  return node.evaluate((el, selector) => {
    const cue = el.querySelector<HTMLElement>(selector);
    if (!cue) return '';
    const edges = [...cue.querySelectorAll<HTMLElement>(':scope > [data-canopy-outline-dash]')];
    if (edges.length === 0) return cue.style.outline;
    return `dashed ${edges.map((e) => e.style.backgroundImage).join('; ')}`;
  }, CUE_LAYER);
}

/** The first line of the hover of a node drawn as an outline only (ND-106). */
export const VISIBILITY_UNKNOWN = 'shown or hidden by a rule with no answer';

/**
 * A node whose rule on `visible` has no answer, drawn as an outline only
 * (ND-106): the dashed outline (its own, or the one a sibling on nearly the
 * same box draws for both), VISIBILITY_UNKNOWN and then `reason` as
 * its hover, and nothing inside it: no node, no text, nothing that takes focus
 * or the pointer. Then a click at five points of its box, each followed by the
 * keys a control writes on; the caller checks that nothing was written.
 */
export async function expectVisibilityOutline(
  page: Page,
  node: Locator,
  reason: string | RegExp,
  timeout = 10_000
): Promise<void> {
  await expect(node).toHaveAttribute('data-canopy-visible-unanswered', '', { timeout });
  const title = (await node.getAttribute('title')) ?? '';
  const [first, ...rest] = title.split('\n');
  expect(first, 'the hover says the rule has no answer').toBe(VISIBILITY_UNKNOWN);
  if (typeof reason === 'string') expect(rest.join('\n')).toContain(reason);
  else expect(rest.join('\n')).toMatch(reason);
  // Of siblings on nearly one box, one draws the outline for all (the drawer).
  const drawer = await node.getAttribute('data-canopy-outline-drawn-by');
  const instance = (await node.getAttribute('data-instance')) ?? '';
  const drawn =
    drawer === null
      ? node
      : page.locator(`[data-node-id="${drawer}"][data-instance="${instance}"]`).first();
  expect(await cueOutline(drawn)).toContain('dashed');
  await expect(node.locator('[data-node-id]'), 'no node drawn inside').toHaveCount(0);
  expect((await node.innerText()).trim(), 'no text drawn inside').toBe('');
  await expect(
    node.locator('button, input, select, textarea, canvas, [tabindex], [role]'),
    'nothing inside takes focus or the pointer'
  ).toHaveCount(0);
  await node.scrollIntoViewIfNeeded();
  const box = (await node.boundingBox())!;
  for (const [fx, fy] of [
    [0.5, 0.5],
    [0.2, 0.2],
    [0.8, 0.2],
    [0.2, 0.8],
    [0.8, 0.8],
  ] as const) {
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    for (const key of ['Enter', ' ', 'ArrowUp', 'Enter']) await page.keyboard.press(key);
  }
}
