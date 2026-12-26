// A widget draws its text in the weight and slant the screen states
// (`fontWeight`, `fontStyle`); a screen that states neither draws as before.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: true,
    value: 0,
    displayValue: 'Off',
    enumChoices: ['Off', 'On'],
    severity: 0,
    units: '',
    precision: 0,
    put: vi.fn(),
  }),
}));

const W = await import('./CarbonWidgets.js');

afterEach(cleanup);

const base = {
  id: 'w-1',
  layout: { x: 0, y: 0, width: 120, height: 24 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

/** Each widget, its own props, and the element its text takes its face from. */
const WIDGETS: Array<[string, React.FC<WidgetRendererProps>, Record<string, unknown>, string]> = [
  ['readout', W.CarbonPVTextDisplay as never, { pvName: 'X' }, '.carbon-pv-display__content'],
  ['caption', W.CarbonPVTextDisplay as never, { text: 'Caption' }, '.carbon-pv-display__content'],
  ['entry', W.CarbonPVTextInput as never, { pvName: 'X' }, 'input'],
  ['button', W.CarbonPVButton as never, { controlPV: 'X', label: 'Go' }, 'button'],
  ['dropdown', W.CarbonPVDropdown as never, { pvName: 'X' }, '.carbon-pv-dropdown'],
  [
    'choice',
    W.CarbonPVRadioGroup as never,
    { pvName: 'X', variant: 'buttons' },
    '[role="radiogroup"]',
  ],
  [
    'radio list',
    W.CarbonPVRadioGroup as never,
    { pvName: 'X', variant: 'radio' },
    '[role="radiogroup"]',
  ],
];

function face(C: React.FC<WidgetRendererProps>, props: Record<string, unknown>, sel: string) {
  const { container } = render(<C {...base} props={props} />);
  const el = container.querySelector(sel) as HTMLElement;
  expect(el).not.toBeNull();
  return { weight: el.style.fontWeight, style: el.style.fontStyle };
}

describe('text face', () => {
  it.each(WIDGETS)('%s draws bold italic text', (_, C, props, sel) => {
    expect(face(C, { ...props, fontWeight: 'bold', fontStyle: 'italic' }, sel)).toEqual({
      weight: 'bold',
      style: 'italic',
    });
  });

  it.each(WIDGETS)('%s keeps a stated normal face', (_, C, props, sel) => {
    expect(face(C, { ...props, fontWeight: 'normal', fontStyle: 'normal' }, sel)).toEqual({
      weight: 'normal',
      style: 'normal',
    });
  });

  it.each(WIDGETS)('%s sets no face when the screen states none', (_, C, props, sel) => {
    expect(face(C, props, sel)).toEqual({ weight: '', style: '' });
  });

  it.each(WIDGETS)('%s ignores a face outside the format', (_, C, props, sel) => {
    expect(face(C, { ...props, fontWeight: 900, fontStyle: 'oblique' }, sel)).toEqual({
      weight: '',
      style: '',
    });
  });
});

describe('the fixed-width face draws no ligatures', () => {
  const FACED: Array<[string, React.FC<WidgetRendererProps>, Record<string, unknown>, string]> = [
    ['readout', W.CarbonPVTextDisplay as never, { pvName: 'X' }, '.carbon-pv-display__value'],
    ['entry', W.CarbonPVTextInput as never, { pvName: 'X' }, 'input'],
  ];
  const ligatures = (
    C: React.FC<WidgetRendererProps>,
    props: Record<string, unknown>,
    sel: string
  ) => {
    const { container } = render(<C {...base} props={props} />);
    return (container.querySelector(sel) as HTMLElement).style.fontVariantLigatures;
  };

  it.each(FACED)(
    '%s in the fixed-width face: none, so "0xff" keeps two f cells',
    (_, C, p, sel) => {
      expect(ligatures(C, { ...p, fontFace: 'fixed-width' }, sel)).toBe('none');
    }
  );

  it.each(FACED)('%s in its own face: the face decides', (_, C, p, sel) => {
    expect(ligatures(C, p, sel)).toBe('');
  });
});
