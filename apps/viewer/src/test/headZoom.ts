// The zoom controls of a screen's head, for the tests that drive them: the
// head's zoom chip opens a menu holding zoom out and zoom in (menu items) and
// Fit width, Fit page and 100% (one-of-three choices). Each helper opens the
// menu when it is closed; `within` narrows the search to one head.

import { fireEvent, screen, within as inside } from '@testing-library/react';

type Scope = Pick<typeof screen, 'getByRole' | 'queryByRole'>;

function open(scope: Scope): void {
  if (screen.queryByRole('menu', { name: 'Zoom' })) return;
  fireEvent.click(scope.getByRole('button', { name: /^Zoom: / }));
}

/** The zoom entry `name` of the head (of `head`, when given), its menu opened. */
export function zoomItem(name: string, head?: HTMLElement): HTMLElement {
  const scope: Scope = head ? inside(head) : screen;
  open(scope);
  const menu = screen.getByRole('menu', { name: 'Zoom' });
  return name === 'Zoom in' || name === 'Zoom out'
    ? inside(menu).getByRole('menuitem', { name })
    : inside(menu).getByRole('menuitemradio', { name });
}

/** Whether the display mode `name` is the one in effect ('true' / 'false'). */
export function zoomChecked(name: string, head?: HTMLElement): string | null {
  const checked = zoomItem(name, head).getAttribute('aria-checked');
  fireEvent.keyDown(screen.getByRole('menu', { name: 'Zoom' }), { key: 'Escape' });
  return checked;
}
