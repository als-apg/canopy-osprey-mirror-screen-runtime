// A regular-button's `icon` is drawn on the button, resolved as an image-view
// src is: caQtDM's caMimeDisplay draws its document icon at the button's left
// edge, about nine tenths of the box high, the label (if any) after it. The
// icon is not state, so a disconnected readback keeps it. The test uses the
// runtime's own document icon (packages/widgets/assets/mime-icon.png, an
// original drawing of caQtDM's mime.png pixel size) on a node shaped as
// tests.ui w-870.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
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

const { CarbonPVButton } = await import('./CarbonWidgets.js');
const { AssetResolverContext } = await import('../assets.js');
const Btn = CarbonPVButton as React.FC<WidgetRendererProps>;

afterEach(cleanup);

// The package's tsconfig carries no node types; under jsdom import.meta.url is
// not a file URL, so the file is found from __dirname.
declare const __dirname: string;
const fsModule = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsModule)) as {
  readFileSync: (path: string) => Uint8Array;
};
const ICON = `${__dirname}/../../assets/mime-icon.png`;

/** tests.ui w-870, a caMimeDisplay: 100 x 22, no label, two files to open. */
const w870 = {
  actions: [
    { type: 'open_file', file: '1' },
    { type: 'open_file', file: '2' },
  ],
  actionsAsMenu: true,
  fontSize: 16,
  foregroundColor: '#000000',
  backgroundColor: '#a0a0a4',
  icon: 'mime-icon.png',
};

function show(
  props: Record<string, unknown>,
  layout = { x: 194, y: 454, width: 100, height: 22 }
): HTMLButtonElement {
  const { container } = render(
    <AssetResolverContext.Provider value={(ref) => `/screens/caqtdm/${ref}`}>
      <Btn
        id="w-870"
        type="PVButton"
        layout={layout}
        isSelected={false}
        isEditing={false}
        props={props}
      />
    </AssetResolverContext.Provider>
  );
  return container.querySelector('button') as HTMLButtonElement;
}

describe('the document icon file', () => {
  it('is a 512 x 380 PNG', () => {
    const png = readFileSync(ICON);
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(String.fromCharCode(...png.subarray(12, 16))).toBe('IHDR');
    expect(view.getUint32(16)).toBe(512);
    expect(view.getUint32(20)).toBe(380);
  });
});

describe('regular-button icon', () => {
  it('draws the icon alone at the left of a w-870 caMimeDisplay with no label', () => {
    const button = show(w870);
    const imgs = button.querySelectorAll('img');
    expect(imgs).toHaveLength(1);
    const img = imgs[0] as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('/screens/caqtdm/mime-icon.png');
    // caQtDM: round(0.9 h) high, the aspect width times 0.85, 1 px in.
    expect(img.style.height).toBe('20px');
    expect(img.style.width).toBe('23px');
    expect(img.style.marginLeft).toBe('1px');
    expect(button.style.justifyContent).toBe('flex-start');
    expect(button.textContent).toBe('');
  });

  it('draws a label after the icon', () => {
    const button = show({ ...w870, label: 'Docs' }, { x: 0, y: 0, width: 120, height: 22 });
    const img = button.querySelector('img') as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(button.textContent).toBe('Docs');
    // The icon comes first, the label after it.
    const label = button.querySelector('[data-launcher-label]') as HTMLElement;
    expect(img.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps the icon on a button whose readback is disconnected', () => {
    const button = show({ ...w870, label: 'Docs', readbackPV: 'DEV:RB' });
    expect(button.querySelector('img')).not.toBeNull();
  });

  it('drops an icon that fails to load and keeps the label', () => {
    const button = show({ ...w870, label: 'Docs' }, { x: 0, y: 0, width: 120, height: 22 });
    fireEvent.error(button.querySelector('img') as HTMLImageElement);
    expect(button.querySelector('img')).toBeNull();
    expect(button.textContent).toBe('Docs');
  });

  it('draws nothing more on a button without an icon', () => {
    const plain: Record<string, unknown> = { ...w870 };
    delete plain.icon;
    const button = show(plain);
    expect(button.querySelector('img')).toBeNull();
    expect(button.style.justifyContent).toBe('center');
  });
});

describe('message-button outline', () => {
  // The node outline (outlineColor) is the renderer's, drawn on the node's
  // wrapper; the button draws none of its own, so a caMessageButton with an
  // outline shows exactly one.
  it('draws no outline of its own for outlineColor', () => {
    const button = show({ label: 'Go', outlineColor: '#ff0000', outlineWidth: 2 });
    expect(button.style.outline).toBe('');
    expect(button.style.boxShadow).toBe('');
    const style = button.getAttribute('style') ?? '';
    expect(style).not.toMatch(/outline|255, 0, 0|#ff0000/i);
  });
});
