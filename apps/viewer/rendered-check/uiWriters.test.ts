// A .ui widget of a writing class whose source names write channels is a row
// of the inventory, whether or not caQtDM writes from it (inventory.mjs
// uiWriters); what caQtDM writes is the row's expectation (`caqtdm`), and a
// row caQtDM writes nothing from is an exception row. A caCamera writes its
// ROI on a drag only in full view (cacamera.cpp:454) with a write type, and
// only to a list of exactly as many entries as the type writes: two for
// xy_only, four for the others (caqtdm_lib.cpp:11129-11190). A list of four or
// more whose first four are not blank is cut to those four when the camera is
// set up (lib:1957-1983, 2004).

import { describe, expect, it } from 'vitest';
import { irReadout, uiWriters, writeChannelsOf } from './inventory.mjs';

const camera = (props: { simple?: boolean; type?: string; list: string }) => `
<widget class="caCamera" name="cacamera_1">
 ${props.simple === undefined ? '' : `<property name="simpleZoomedView" stdset="0"><bool>${props.simple}</bool></property>`}
 <property name="ROI_writeChannels" stdset="0"><string notr="true">${props.list}</string></property>
 ${props.type === undefined ? '' : `<property name="ROI_writeType" stdset="0"><enum>caCamera::${props.type}</enum></property>`}
</widget>`;

const row = (ui: string) => uiWriters(ui, ['caCamera'])[0] ?? null;
/** The channels caQtDM writes from the widget. */
const channels = (ui: string) => row(ui)?.caqtdm.written ?? null;
/** Why caQtDM writes nothing from it, or null. */
const why = (ui: string) => row(ui)?.caqtdm.why ?? null;

// A writer's write channels are the ones its gesture writes: a camera image
// writes its region list and only reads its picture and size channels.
describe('writeChannelsOf', () => {
  it('a camera image: its region channels, not the channels it reads', () => {
    const props = {
      imageChannel: 'CAM:FPICTURE',
      widthChannel: 'CAM:WIDTH',
      roiWriteChannels: ['loc://FIGX', 'loc://FIGY', 'loc://FIGW', 'loc://FIGH'],
    };
    expect(writeChannelsOf('live-image', props, [])).toEqual([
      'loc://FIGX',
      'loc://FIGY',
      'loc://FIGW',
      'loc://FIGH',
    ]);
  });
  it('any other writer: every channel it holds', () => {
    expect(writeChannelsOf('pv-text-input', { pv: 'A:B' }, [])).toEqual(['A:B']);
  });
});

// A camera image the converter carried without its write channels draws no
// control: a readout in the IR, which the join keeps unframed.
describe('irReadout', () => {
  it('a camera image without roiWriteChannels is a readout', () => {
    expect(irReadout({ type: 'live-image', props: { roiReadChannels: ['loc://X'] } })).toBe(true);
    expect(irReadout({ type: 'live-image', props: { roiWriteChannels: [] } })).toBe(true);
  });
  it('one with them, or any other type, is not', () => {
    expect(irReadout({ type: 'live-image', props: { roiWriteChannels: ['loc://X'] } })).toBe(false);
    expect(irReadout({ type: 'pv-text-input', props: {} })).toBe(false);
  });
});

describe('uiWriters: caCamera', () => {
  it('a full-view camera writes a list of four entries for a four-value type', () => {
    expect(
      channels(camera({ simple: false, type: 'xycenter_width_height', list: 'A;B;C;D' }))
    ).toEqual(['A', 'B', 'C', 'D']);
    expect(channels(camera({ type: 'xy1_xy2', list: 'A;B;C;D' }))).toEqual(['A', 'B', 'C', 'D']);
  });

  it('a trailing ";" is cut at set-up: the first four are written (tests.ui cacamera)', () => {
    expect(
      channels(
        camera({ simple: false, type: 'xycenter_width_height', list: 'FIGX;FIGY;FIGW;FIGH;' })
      )
    ).toEqual(['FIGX', 'FIGY', 'FIGW', 'FIGH']);
  });

  it('a point type writes a list of exactly two entries, nothing to one cut to four (camera.ui cacamera)', () => {
    expect(channels(camera({ type: 'xy_only', list: 'X;Y' }))).toEqual(['X', 'Y']);
    expect(why(camera({ type: 'xy_only', list: 'X;Y' }))).toBeNull();
    const ui = camera({ type: 'xy_only', list: 'FIGX;FIGY;FIGW;FIGH;' });
    // The row stays, on the channels its source names; caQtDM writes none of them.
    expect(row(ui)?.channels).toEqual(['FIGX', 'FIGY', 'FIGW', 'FIGH']);
    expect(channels(ui)).toEqual([]);
    expect(why(ui)).toBe(
      'xy_only writes a list of 2 entries; set-up leaves 4 (caqtdm_lib.cpp:1962-1983, 2005, 11186-11190)'
    );
  });

  it('a list not cut to four is written as it stands, by raw name, when its length fits', () => {
    // Four entries, one blank: never set up, its other names are written raw (lib:11192-11196).
    expect(channels(camera({ type: 'xy1_xy2', list: 'A;;C;D' }))).toEqual(['A', 'C', 'D']);
    expect(channels(camera({ type: 'xy1_xy2', list: 'A;B' }))).toEqual([]);
    expect(row(camera({ type: 'xy1_xy2', list: 'A;B' }))?.channels).toEqual(['A', 'B']);
  });

  it('a simple-view camera or one with no write type writes nothing (camera.ui cacamera_2)', () => {
    const simple = camera({ simple: true, type: 'xycenter_width_height', list: 'A;B;C;D' });
    expect(row(simple)?.channels).toEqual(['A', 'B', 'C', 'D']);
    expect(channels(simple)).toEqual([]);
    expect(why(simple)).toBe('simple view: the camera takes no mouse (cacamera.cpp:454)');
    expect(channels(camera({ list: 'A;B;C;D' }))).toEqual([]);
    expect(why(camera({ list: 'A;B;C;D' }))).toBe('no ROI write type');
  });
});
