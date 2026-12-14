// A launcher button with `showIcon` draws its launch glyph: alone when it has
// no label, before the label when it has one (caQtDM's Menu-stacked related
// display and shell command, PyDM's buttons). Without `showIcon` a labelled
// button shows its label alone.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: false,
    value: undefined,
    displayValue: '',
    severity: 0,
    precision: 0,
    put: vi.fn(),
  }),
}));

const W = await import('./CarbonWidgets.js');

afterEach(cleanup);

const base = {
  id: 'i-1',
  layout: { x: 0, y: 0, width: 160, height: 24 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

function button(
  props: Record<string, unknown>,
  layout: WidgetRendererProps['layout'] = base.layout
): HTMLElement {
  const Comp = W.CarbonPVButton as React.FC<WidgetRendererProps>;
  const { container } = render(<Comp {...base} layout={layout} props={props} />);
  return container.querySelector('button') as HTMLElement;
}

describe('PVButton launch icon', () => {
  it('draws the icon before the label with showIcon', () => {
    const el = button({ label: 'Test replaceMacro', showIcon: true });
    const icon = el.querySelector('svg');
    expect(icon).not.toBeNull();
    expect(el.textContent).toBe('Test replaceMacro');
    // The icon comes first.
    const first = el.querySelector('svg, span');
    expect(first?.tagName.toLowerCase()).toBe('svg');
  });

  it('draws the label alone without showIcon', () => {
    const el = button({ label: 'Test replaceMacro' });
    expect(el.querySelector('svg')).toBeNull();
    expect(el.textContent).toBe('Test replaceMacro');
  });

  it('draws the icon alone without a label', () => {
    const el = button({ showIcon: true });
    expect(el.querySelector('svg')).not.toBeNull();
    expect(el.textContent).toBe('');
  });

  it('draws the icon alone, named by its label, where no label fits beside it', () => {
    // object_quad's 20x20 shell command: caQtDM shows the icon only.
    const el = button(
      { label: 'hook', showIcon: true, fontSize: 8 },
      { x: 0, y: 0, width: 20, height: 20 }
    );
    expect(el.querySelector('svg')).not.toBeNull();
    expect(el.textContent).toBe('');
    expect(el.getAttribute('aria-label')).toBe('hook');
  });
});
