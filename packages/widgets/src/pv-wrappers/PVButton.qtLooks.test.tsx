// caQtDM's caMessageButton looks, as source looks on a converted pv-button
// that states its colours (a Static colour mode; in Default caQtDM keeps the
// native button, camessagebutton.cpp:69-76):
// - `disabledLook: 'qt'`: a disabled button keeps its face and its text
//   colour, and the renderer frames it read-only. Qt draws the text in
//   Qt::gray (camessagebutton.cpp:89-91), about 2.1:1 on caQtDM's grey faces.
// - `disconnectedLook: 'white'`: a lost button is white on white
//   (setAlarmColors(NOTCONNECTED), camessagebutton.cpp:144-147); the frame
//   stays.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let connected = true;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: !!address && connected,
    value: address ? 0 : undefined,
    displayValue: '',
    severity: 0,
    precision: 0,
    put: vi.fn(),
  }),
}));

const { CarbonPVButton } = await import('./CarbonWidgets.js');
const Btn = CarbonPVButton as React.FC<WidgetRendererProps>;

afterEach(cleanup);

function face(props: Record<string, unknown>): HTMLButtonElement {
  const { container } = render(
    <Btn
      id="b"
      type={'PVButton' as WidgetRendererProps['type']}
      layout={{ x: 0, y: 0, width: 100, height: 22 } as WidgetRendererProps['layout']}
      props={{
        controlPV: 'ACM:TEST:AO',
        pressValue: '5',
        label: 'ACM:TEST:AO',
        foregroundColor: '#000000',
        backgroundColor: '#c80000',
        ...props,
      }}
      isSelected={false}
      isEditing={false}
    />
  );
  return container.querySelector('button') as HTMLButtonElement;
}

describe("disabledLook 'qt'", () => {
  // Qt's disabled text, Qt::gray on the face (camessagebutton.cpp:89-91), reads
  // at about 2.1:1 on caQtDM's grey faces, and the converter disables a button
  // that caQtDM keeps enabled when it cannot carry its write (ND-60): the button
  // keeps its face and its text, and the renderer marks it read-only.
  it('keeps the face and the text colour of a disabled button', () => {
    connected = true;
    const b = face({ disabledLook: 'qt', enabled: false });
    expect(b.style.backgroundColor).toBe('rgb(200, 0, 0)');
    expect(b.style.color).toBe('rgb(0, 0, 0)');
  });

  it('leaves an enabled button as authored', () => {
    connected = true;
    expect(face({ disabledLook: 'qt' }).style.color).toBe('rgb(0, 0, 0)');
  });

  it('without the look a disabled button keeps its text colour', () => {
    connected = true;
    expect(face({ enabled: false }).style.color).toBe('rgb(0, 0, 0)');
  });
});

describe("disconnectedLook 'white'", () => {
  it('draws a lost button white on white', () => {
    connected = false;
    const b = face({ disconnectedLook: 'white' });
    expect(b.style.backgroundColor).toBe('rgb(255, 255, 255)');
    expect(b.style.color).toBe('rgb(255, 255, 255)');
  });

  it('keeps a connected button as authored', () => {
    connected = true;
    expect(face({ disconnectedLook: 'white' }).style.backgroundColor).toBe('rgb(200, 0, 0)');
  });

  it('keeps a button with no stated colours (Default mode) as it is', () => {
    connected = false;
    const b = face({ disconnectedLook: 'white', backgroundColor: undefined });
    expect(b.style.backgroundColor).not.toBe('rgb(255, 255, 255)');
  });

  it('keeps a state-coloured cell (onColor/offColor) as it is', () => {
    connected = false;
    const b = face({ disconnectedLook: 'white', onColor: '#00ff00', offColor: '#003300' });
    expect(b.style.backgroundColor).not.toBe('rgb(255, 255, 255)');
  });
});
