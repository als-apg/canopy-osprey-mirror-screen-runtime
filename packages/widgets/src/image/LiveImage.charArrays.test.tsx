// live-image on a Channel Access CHAR array: the image's data
// `pv` is read in the numbers form, in camera mode (`usePV`) and in scan mode
// (the raw `service.subscribe` of the scan feed), and every other channel is
// read as before. Read through the real SDK `usePV` and `PVServiceProvider`.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { PVData, PVListener, PVService, SubscribeOptions } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { LiveImage } from './LiveImage.js';

const Image = LiveImage as React.FC<WidgetRendererProps>;

/** A service with no data, recording the options each subscribe and snapshot carried. */
class RecordingService implements PVService {
  readonly subscribes: { pvName: string; options: SubscribeOptions | undefined }[] = [];
  readonly snapshots: { pvName: string; options: SubscribeOptions | undefined }[] = [];
  subscribe(pvName: string, _listener: PVListener, options?: SubscribeOptions): () => void {
    this.subscribes.push({ pvName, options });
    return () => {};
  }
  getSnapshot(pvName: string, options?: SubscribeOptions): PVData | undefined {
    this.snapshots.push({ pvName, options });
    return undefined;
  }
  put(): void {}
  connect(): void {}
  disconnect(): void {}
  get isConnected(): boolean {
    return true;
  }
}

/** The options each channel was subscribed with, one entry per distinct form. */
function formsBy(service: RecordingService): Record<string, (SubscribeOptions | undefined)[]> {
  const out: Record<string, (SubscribeOptions | undefined)[]> = {};
  for (const { pvName, options } of service.subscribes) {
    const forms = (out[pvName] ??= []);
    if (!forms.some((f) => JSON.stringify(f) === JSON.stringify(options))) forms.push(options);
  }
  return out;
}

const originalGetContext = HTMLCanvasElement.prototype.getContext;
beforeEach(() => {
  HTMLCanvasElement.prototype.getContext = function () {
    return {
      createImageData: (w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(4 * w * h),
      }),
      putImageData: () => {},
    };
  } as unknown as typeof HTMLCanvasElement.prototype.getContext;
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => {
  cleanup();
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  vi.unstubAllGlobals();
});

function draw(service: PVService, props: Record<string, unknown>) {
  return render(
    <PVServiceProvider service={service}>
      <Image
        id="img"
        type={'live-image' as WidgetRendererProps['type']}
        layout={{ x: 0, y: 0, width: 200, height: 150 } as WidgetRendererProps['layout']}
        props={props as WidgetRendererProps['props']}
        isSelected={false}
        isEditing={false}
      />
    </PVServiceProvider>
  );
}

const NUMBERS = { charArrays: 'numbers' };

describe('live-image reads its data channel in the numbers form', () => {
  it('camera mode: the data pv asks for numbers, width and height do not', () => {
    const service = new RecordingService();
    draw(service, { pv: 'CAM:DATA', widthChannel: 'CAM:W', heightChannel: 'CAM:H' });
    const forms = formsBy(service);
    expect(forms['CAM:DATA']).toEqual([NUMBERS]);
    expect(forms['CAM:W']).toEqual([undefined]);
    expect(forms['CAM:H']).toEqual([undefined]);
    // The first read before the subscription delivers is in the same form.
    expect(service.snapshots).toContainEqual({ pvName: 'CAM:DATA', options: NUMBERS });
  });

  it('scan mode: the raw data subscription asks for numbers, the scan channels do not', () => {
    const service = new RecordingService();
    draw(service, {
      pv: 'SC:DATA',
      widthChannel: 'SC:W',
      heightChannel: 'SC:H',
      rowChannel: 'SC:YCPT',
      newScanChannel: 'SC:YNEW',
      simpleView: true,
    });
    const forms = formsBy(service);
    expect(forms['SC:DATA']).toEqual([NUMBERS]);
    for (const pv of ['SC:W', 'SC:H', 'SC:YCPT', 'SC:YNEW']) {
      expect(forms[pv], pv).toEqual([undefined]);
    }
  });
});
