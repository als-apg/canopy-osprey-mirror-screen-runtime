// Save view in two parts. SaveViewButton is what a tool's tile bar holds: the
// button (a quiet compact one that sits in a tab row, SaveView.css) and a
// status text, and nothing that floats: a click
// only asks its caller for the dialog. SaveViewDialog is rendered by the page,
// outside the dock: its name field is a small Carbon input, it warns before
// replacing a view of the same tool and shows a failed save as its error.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SaveViewButton, SaveViewDialog } from './SaveView.js';
import type { SavedView } from './savedViews.js';
import type { ToolSpec } from './tools.js';

// Read from disk: vitest blanks `.css` imports, `?raw` included.
const css = readFileSync(createRequire(import.meta.url).resolve('./SaveView.css'), 'utf8');
const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** The selectors of every rule in the stylesheet. */
const selectors = bare
  .split('}')
  .map((rule) => rule.split('{')[0].trim())
  .filter((selector) => selector !== '');

const tool: ToolSpec = {
  id: 'trace',
  label: 'Data Browser',
  treeLabel: 'Data Browser',
  isValidQuery: (query: unknown): query is string => typeof query === 'string',
  describeQuery: (query) => `A view of ${query}`,
  emptyHint: 'Add a PV first',
};

function renderButton(query: string, status: string | null = null) {
  const onOpen = vi.fn();
  const { container } = render(
    <SaveViewButton tool={tool} query={query} status={status} onOpen={onOpen} />
  );
  return { button: screen.getByRole('button', { name: 'Save view' }), onOpen, container };
}

function renderDialog(
  options: {
    views?: SavedView[];
    initialName?: string;
    onSave?: (name: string) => Promise<void>;
  } = {}
) {
  const onSave = vi.fn(options.onSave ?? (async () => {}));
  const onCancel = vi.fn();
  render(
    <SaveViewDialog
      tool={tool}
      query="pv=A"
      views={options.views ?? []}
      initialName={options.initialName ?? ''}
      onCancel={onCancel}
      onSave={onSave}
    />
  );
  return { onSave, onCancel, input: document.getElementById('save-view-name') as HTMLInputElement };
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('SaveViewButton', () => {
  it('is a save-view__button, not the shell\u2019s canopy-btn', () => {
    const { button } = renderButton('pv=A');
    expect(button.className).toBe('save-view__button');
    expect(button.title).toBe('Save this Data Browser view');
  });

  it('keeps its class while there is nothing to save', () => {
    const { button, onOpen } = renderButton('');
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.title).toBe('Add a PV first');
    expect(button.className).toBe('save-view__button');
    fireEvent.click(button);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('asks for the dialog on a click and renders none itself', () => {
    const { button, onOpen, container } = renderButton('pv=A');
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
    // Nothing floats out of the bar: no dialog, no modal, no tooltip.
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.querySelector('.cds--modal')).toBeNull();
    expect(document.getElementById('save-view-name')).toBeNull();
    expect(container.querySelector('[role="tooltip"]')).toBeNull();
  });

  it('shows the status it is given, and none by default', () => {
    renderButton('pv=A', 'Saved “RF”');
    expect(screen.getByTestId('save-view-status').textContent).toBe('Saved “RF”');
    cleanup();
    renderButton('pv=A');
    expect(screen.getByTestId('save-view-status').textContent).toBe('');
  });
});

describe('SaveViewDialog', () => {
  it('names the view in a small text input', () => {
    const { input } = renderDialog();
    expect(input).not.toBeNull();
    expect(input.classList.contains('cds--text-input--sm')).toBe(true);
  });

  it('keeps the dialog at its xs width', () => {
    renderDialog();
    expect(document.querySelector('.cds--modal-container--xs')).not.toBeNull();
  });

  it('is worded for its tool and starts from the name it is given', () => {
    const { input } = renderDialog({ initialName: 'RF forward' });
    expect(screen.getByText('Save Data Browser view')).toBeTruthy();
    expect(
      screen.getByText('A view of pv=A, listed for everyone under Tools → Data Browser.')
    ).toBeTruthy();
    expect(input.value).toBe('RF forward');
  });

  it('saves under the typed name', async () => {
    const { input, onSave } = renderDialog();
    fireEvent.change(input, { target: { value: 'RF forward' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('RF forward'));
  });

  it('warns before replacing a view of the same tool', () => {
    const { input } = renderDialog({
      views: [{ id: 'gun-vacuum', name: 'Gun vacuum', kind: 'trace', query: 'pv=G' }],
    });
    fireEvent.change(input, { target: { value: 'gun VACUUM' } });
    expect(screen.getByText('Replaces the saved view “Gun vacuum”.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Replace' })).toBeTruthy();
  });

  it('shows a failed save as its error and stays open', async () => {
    const { input, onCancel } = renderDialog({
      onSave: async () => {
        throw new Error('view is of another kind');
      },
    });
    fireEvent.change(input, { target: { value: 'Taken' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('view is of another kind')).toBeTruthy();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('cancels without saving', () => {
    const { onSave, onCancel } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('SaveView.css', () => {
  /** The declarations of the rule whose selector is exactly `selector`. */
  const body = (selector: string) =>
    bare
      .split('}')
      .map((rule) => rule.split('{'))
      .find(([head]) => head!.trim() === selector)?.[1] ?? '';

  it('is a quiet compact button: centred icon and label, control-h-sm, text-sm, secondary', () => {
    expect(selectors.length).toBeGreaterThan(0);
    const button = body('.save-view__button');
    expect(button).toMatch(/display\s*:\s*inline-flex/);
    expect(button).toMatch(/align-items\s*:\s*center/);
    expect(button).toMatch(/gap\s*:\s*0\.25rem/);
    expect(button).toMatch(/block-size\s*:\s*var\(--canopy-control-h-sm\)/);
    // Its label's own unitless line height: no descender is cut.
    expect(button).toMatch(/line-height\s*:\s*1\.4;/);
    expect(button).toMatch(/font-size\s*:\s*var\(--canopy-text-sm\)/);
    expect(button).toMatch(/color\s*:\s*var\(--canopy-text-secondary\)/);
    expect(button).toMatch(/background\s*:\s*transparent/);
    // Disabled, it fades and keeps its colour.
    const disabled = body('.save-view__button:disabled');
    expect(disabled).toMatch(/opacity\s*:\s*0\.5/);
    expect(disabled).not.toMatch(/color\s*:/);
    const hover = body('.save-view__button:hover:not(:disabled)');
    expect(hover).toMatch(/background\s*:\s*var\(--canopy-hover-tint\)/);
    expect(hover).toMatch(/color\s*:\s*var\(--canopy-text-primary\)/);
    expect(button).toMatch(/border-radius\s*:\s*var\(--canopy-radius-sm\)/);
    expect(body('.save-view__button svg')).toMatch(/inline-size\s*:\s*1rem/);
  });

  it('takes its colours from contract variables', () => {
    expect(bare).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(bare).not.toMatch(/--cds-/);
    expect(bare).toMatch(/var\(--canopy-/);
  });
});
