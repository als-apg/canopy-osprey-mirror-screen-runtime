// The tab row of a page: which entry is marked, and what a click, a click
// with Ctrl or Cmd, and a middle click on a tab do through the action host.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ActionHostContext } from '@slaclab/canopy-screen-runtime';
import type { ActionHost } from '@slaclab/canopy-screen-runtime';
import { PageTabs } from './PageTabs.js';
import type { PageTabs as Tabs } from './pageTabs.js';

const PAGE: Tabs = {
  current: 0,
  tabs: [
    { label: 'Operate', path: 'screens/card/qf1.screen.json' },
    { label: 'Channels', path: 'screens/channels/qf1.screen.json' },
  ],
};

function host(resolve: (file: string) => string | null = (file) => `/s/drafts/${file}`) {
  return {
    resolveManifest: vi.fn((file: string) => Promise.resolve(resolve(file))),
    navigate: vi.fn<(url: string) => void>(),
    openWindow: vi.fn<(url: string) => void>(),
    close: vi.fn<() => void>(),
    showError: vi.fn<(message: string) => void>(),
  } satisfies ActionHost;
}

function row(actions: ActionHost, page: Tabs = PAGE) {
  return render(
    <ActionHostContext.Provider value={actions}>
      <PageTabs page={page} />
    </ActionHostContext.Provider>
  );
}

const tab = (name: string) => screen.getByRole('button', { name });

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
    fireEvent(tab('Channels'), new MouseEvent('auxclick', { bubbles: true, button: 1 }));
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
