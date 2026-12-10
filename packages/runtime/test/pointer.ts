// The pointer in renderer tests. jsdom lays nothing out and hit-tests
// nothing, so a test says where the pointer is: these helpers do what a
// browser does as the pointer comes onto an element and leaves it, both for
// a node that takes the pointer (mouseenter / mouseleave on its wrapper) and
// for one the screen finds by position (a mouse move over the screen root).
//
// This harness is test-only and is not part of the published package.

import { fireEvent } from '@testing-library/react';
import { vi } from 'vitest';

let spot = 0;

/**
 * Puts the boxes of `elements` at a fresh spot of the screen and moves the
 * pointer there, onto `hit`: the element the browser meets there.
 */
export function pointAt(elements: readonly Element[], hit: Element): void {
  spot += 100;
  const box = { left: spot, top: spot, right: spot + 20, bottom: spot + 20 } as DOMRect;
  for (const element of elements) vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(box);
  fireEvent.mouseMove(hit, { clientX: spot + 10, clientY: spot + 10 });
}

/** The pointer comes onto the node wrapper `element`, and onto nothing in front of it. */
export function pointerOn(element: Element): void {
  fireEvent.mouseEnter(element);
  pointAt([element], element);
}

/** The pointer leaves the node wrapper `element`, and the screen it is on. */
export function pointerOff(element: Element): void {
  fireEvent.mouseLeave(element);
  const root = element.closest('[data-testid="screen-root"]');
  if (root !== null) fireEvent.mouseLeave(root);
}
