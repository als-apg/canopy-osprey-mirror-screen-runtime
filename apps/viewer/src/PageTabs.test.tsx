// The row of a page: which tab is marked, what a click, a click with Ctrl or
// Cmd, and a middle click on a tab or on the way up do through the action
// host, the identifier of the thing, and the Notes button.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ActionHostContext } from '@slaclab/canopy-screen-runtime';
import type { ActionHost } from '@slaclab/canopy-screen-runtime';
import { NOTES_LABEL, PageTabs } from './PageTabs.js';
import { resetNotes } from './notes.js';
import type { StatedPage } from './pageTabs.js';

const PAGE: StatedPage = {
  tabs: {
    current: 0,
    tabs: [
      { label: 'Operate', path: 'screens/card/qf1.screen.json' },
      { label: 'Channels', path: 'screens/channels/qf1.screen.json' },
    ],
  },
  id: null,
  up: null,
};

const UP = { label: 'Sector 1', path: 'screens/sector/sr01.screen.json' };

function host(resolve: (file: string) => string | null = (file) => `/s/drafts/${file}`) {
  return {
    resolveManifest: vi.fn((file: string) => Promise.resolve(resolve(file))),
    navigate: vi.fn<(url: string) => void>(),
    openWindow: vi.fn<(url: string) => void>(),
    close: vi.fn<() => void>(),
    showError: vi.fn<(message: string) => void>(),
  } satisfies ActionHost;
}

function row(actions: ActionHost, page: StatedPage = PAGE, notes?: number) {
  return render(
    <ActionHostContext.Provider value={actions}>
      <PageTabs page={page} notes={notes} />
    </ActionHostContext.Provider>
  );
}

const tab = (name: string) => screen.getByRole('button', { name });
const up = () => screen.getByRole('button', { name: 'Up to Sector 1' });
const middleClick = () => new MouseEvent('auxclick', { bubbles: true, button: 1 });

afterEach(() => cleanup());

describe('PageTabs', () => {
  it('lists the tabs in order and marks the open screen’s', () => {
    row(host());
    const nav = screen.getByRole('navigation', { name: 'Views of this page' });
    expect([...nav.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Operate',
      'Channels',
    ]);
    expect(tab('Operate').getAttribute('aria-current')).toBe('page');
    expect(tab('Channels').getAttribute('aria-current')).toBeNull();
  });

  it('opens a tab in place of the open screen', async () => {
    const actions = host();
    row(actions);
    fireEvent.click(tab('Channels'));
    await vi.waitFor(() => expect(actions.navigate).toHaveBeenCalledTimes(1));
    expect(actions.resolveManifest).toHaveBeenCalledWith('screens/channels/qf1.screen.json');
    expect(actions.navigate).toHaveBeenCalledWith('/s/drafts/screens/channels/qf1.screen.json');
    expect(actions.openWindow).not.toHaveBeenCalled();
  });

  it.each([
    ['Ctrl', { ctrlKey: true }],
    ['Cmd', { metaKey: true }],
  ])('opens a tab beside the open screen with %s held', async (_key, modifier) => {
    const actions = host();
    row(actions);
    fireEvent.click(tab('Channels'), modifier);
    await vi.waitFor(() => expect(actions.openWindow).toHaveBeenCalledTimes(1));
    expect(actions.openWindow).toHaveBeenCalledWith('/s/drafts/screens/channels/qf1.screen.json');
    expect(actions.navigate).not.toHaveBeenCalled();
  });

  it('opens a tab beside the open screen on a middle click', async () => {
    const actions = host();
    row(actions);
    fireEvent(tab('Channels'), middleClick());
    await vi.waitFor(() => expect(actions.openWindow).toHaveBeenCalledTimes(1));
    expect(actions.navigate).not.toHaveBeenCalled();
  });

  it('does nothing on a click on the open screen’s own tab', async () => {
    const actions = host();
    row(actions);
    fireEvent.click(tab('Operate'));
    await Promise.resolve();
    expect(actions.resolveManifest).not.toHaveBeenCalled();
    expect(actions.navigate).not.toHaveBeenCalled();
  });

  it('says so when a tab’s screen does not exist', async () => {
    const actions = host(() => null);
    row(actions);
    fireEvent.click(tab('Channels'));
    await vi.waitFor(() => expect(actions.showError).toHaveBeenCalledTimes(1));
    expect(actions.showError).toHaveBeenCalledWith(
      'No screen for screens/channels/qf1.screen.json'
    );
    expect(actions.navigate).not.toHaveBeenCalled();
  });
});

describe('the way up', () => {
  it('shows its label after an arrow, before the tabs', () => {
    row(host(), { ...PAGE, up: UP });
    expect(up().textContent).toBe('‹ Sector 1');
    const nav = screen.getByRole('navigation', { name: 'Views of this page' });
    expect(up().compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('opens the screen above in place of the open screen', async () => {
    const actions = host();
    row(actions, { ...PAGE, up: UP });
    fireEvent.click(up());
    await vi.waitFor(() => expect(actions.navigate).toHaveBeenCalledTimes(1));
    expect(actions.resolveManifest).toHaveBeenCalledWith(UP.path);
    expect(actions.navigate).toHaveBeenCalledWith(`/s/drafts/${UP.path}`);
    expect(actions.openWindow).not.toHaveBeenCalled();
  });

  it.each([
    ['a click with Ctrl held', () => fireEvent.click(up(), { ctrlKey: true })],
    ['a click with Cmd held', () => fireEvent.click(up(), { metaKey: true })],
    ['a middle click', () => fireEvent(up(), middleClick())],
  ])('opens the screen above beside the open screen on %s', async (_what, click) => {
    const actions = host();
    row(actions, { tabs: null, id: null, up: UP });
    click();
    await vi.waitFor(() => expect(actions.openWindow).toHaveBeenCalledTimes(1));
    expect(actions.openWindow).toHaveBeenCalledWith(`/s/drafts/${UP.path}`);
    expect(actions.navigate).not.toHaveBeenCalled();
  });

  it('is not there when the screen states none', () => {
    row(host());
    expect(screen.queryByRole('button', { name: /^Up to/ })).toBeNull();
  });
});

describe('the identifier', () => {
  it('shows the identifier after the tabs, named as one', () => {
    row(host(), { ...PAGE, id: 'SR01C:QF1' });
    const chip = screen.getByTestId('page-id');
    expect(chip.textContent).toBe('SR01C:QF1');
    expect(chip.getAttribute('title')).toBe('Identifier');
    const nav = screen.getByRole('navigation', { name: 'Views of this page' });
    expect(nav.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows on a screen with no tabs, and no tab row with it', () => {
    row(host(), { tabs: null, id: 'SR01C:QF1', up: null });
    expect(screen.getByTestId('page-id').textContent).toBe('SR01C:QF1');
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('is not there when the screen states none', () => {
    row(host());
    expect(screen.queryByTestId('page-id')).toBeNull();
  });
});

describe('the Notes button', () => {
  beforeEach(() => resetNotes());
  const button = () => screen.queryByRole('button', { name: NOTES_LABEL });

  it('shows how many notes the screen has, says what it does, and is off at first', () => {
    row(host(), { ...PAGE, id: 'QF1' }, 7);
    expect(button()?.textContent).toBe('Notes 7');
    expect(button()?.getAttribute('title')).toBe(NOTES_LABEL);
    expect(button()?.getAttribute('aria-pressed')).toBe('false');
    // At the right end, before the identifier.
    const chip = screen.getByTestId('page-id');
    expect(button()!.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('turns the notes on and off', () => {
    row(host(), PAGE, 2);
    fireEvent.click(button()!);
    expect(button()?.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(button()!);
    expect(button()?.getAttribute('aria-pressed')).toBe('false');
  });

  it('is not there when the screen has no notes', () => {
    row(host(), PAGE, 0);
    expect(button()).toBeNull();
  });
});
