// The live-data cue of a node: a container's page channel is named (PV menu,
// the screen's PV listing) but never counts toward the node's cue.

import { describe, expect, it } from 'vitest';
import type { PropertyValue } from '@slaclab/canopy-screen-ir';
import { memberLinkChannels, memberLinkState, nodeLinkChannels } from './linkState.js';

describe('nodeLinkChannels', () => {
  it('names a page channel but leaves it out of the cue', () => {
    const props: Record<string, PropertyValue> = {
      tabs: ['a', 'b'],
      pageChannel: { channel: 'X:PAGE', trigger: 'change' },
    };
    const link = nodeLinkChannels({ type: 'tabs' }, props, undefined, {});
    expect(link.channels).toEqual(['X:PAGE']);
    expect(link.propChannels).toEqual([]);
    expect(link.machineBound).toBe(false);
  });

  it('keeps the other machine channels of the same node in the cue', () => {
    const props: Record<string, PropertyValue> = {
      pv: 'X:VALUE',
      pageChannel: { channel: 'X:PAGE', trigger: 'change' },
    };
    const link = nodeLinkChannels({ type: 'tabs' }, props, undefined, {});
    expect(link.channels).toEqual(['X:VALUE', 'X:PAGE']);
    expect(link.propChannels).toEqual(['X:VALUE']);
    expect(link.machineBound).toBe(true);
  });

  it('drives a pv-table cue from no channel while it stays machine-bound', () => {
    const link = nodeLinkChannels(
      { type: 'pv-table' },
      { channels: ['T:A', 'T:B'] },
      undefined,
      {}
    );
    expect(link).toEqual({
      channels: ['T:A', 'T:B'],
      propChannels: [],
      ruleBound: false,
      machineBound: true,
    });
  });

  it("drives a byte LED's cue from its pv only, not its labelsChannel", () => {
    const props = { pv: 'B:WORD', labelsChannel: 'B:NAMES' };
    const link = nodeLinkChannels({ type: 'pv-byte-led' }, props, undefined, {});
    expect(link.channels).toEqual(['B:WORD', 'B:NAMES']);
    expect(link.propChannels).toEqual(['B:WORD']);
    expect(link.machineBound).toBe(true);
  });

  it('keeps a byte LED with only a labelsChannel machine-bound, without a cue driver', () => {
    const link = nodeLinkChannels(
      { type: 'pv-byte-led' },
      { labelsChannel: 'B:NAMES' },
      undefined,
      {}
    );
    expect(link.propChannels).toEqual([]);
    expect(link.machineBound).toBe(true);
  });

  it("drives an analog clock's cue from its pv", () => {
    const link = nodeLinkChannels({ type: 'analog-clock' }, { pv: 'T:CLOCK' }, undefined, {});
    expect(link.propChannels).toEqual(['T:CLOCK']);
  });

  it('drives a live image cue from its frame channels: a lost level or ROI channel degrades only its part', () => {
    const props = {
      pv: 'C:DATA',
      widthChannel: 'C:W',
      heightChannel: 'C:H',
      minLevelChannel: 'C:MIN',
      maxLevelChannel: 'C:MAX',
      roiReadChannels: ['C:RX', 'C:RY'],
      roiWriteChannels: ['C:WX', 'C:WY'],
    };
    const link = nodeLinkChannels({ type: 'live-image' }, props, undefined, {});
    expect(link.channels).toEqual([
      'C:DATA',
      'C:W',
      'C:H',
      'C:MIN',
      'C:MAX',
      'C:RX',
      'C:RY',
      'C:WX',
      'C:WY',
    ]);
    expect(link.propChannels).toEqual(['C:DATA', 'C:W', 'C:H']);
    expect(link.machineBound).toBe(true);
  });

  it('keeps a live image with only a level channel machine-bound, without a cue driver', () => {
    const link = nodeLinkChannels(
      { type: 'live-image' },
      { minLevelChannel: 'C:MIN' },
      undefined,
      {}
    );
    expect(link.channels).toEqual(['C:MIN']);
    expect(link.propChannels).toEqual([]);
    expect(link.machineBound).toBe(true);
  });

  it("adds a scan-mode live image's row channel to its cue, not its new-scan channel", () => {
    const props = {
      pv: 'S:DATA',
      widthChannel: 'S:W',
      heightChannel: 'S:H',
      rowChannel: 'S:ROW',
      newScanChannel: 'S:NEW',
    };
    const link = nodeLinkChannels({ type: 'live-image' }, props, undefined, {});
    expect(link.propChannels).toEqual(['S:DATA', 'S:W', 'S:H', 'S:ROW']);
    expect(link.channels).toContain('S:NEW');
  });

  it("drives a waveform table's cue from its pv", () => {
    const link = nodeLinkChannels({ type: 'waveform-table' }, { pv: 'T:WAVE' }, undefined, {});
    expect(link).toEqual({
      channels: ['T:WAVE'],
      propChannels: ['T:WAVE'],
      ruleBound: false,
      machineBound: true,
    });
  });

  it("drives a waterfall plot's cue from its pv and, when set, its count channel", () => {
    const bare = nodeLinkChannels({ type: 'waterfall-plot' }, { pv: 'W:WAVE' }, undefined, {});
    expect(bare.propChannels).toEqual(['W:WAVE']);
    const counted = nodeLinkChannels(
      { type: 'waterfall-plot' },
      { pv: 'W:WAVE', countChannel: 'W:N' },
      undefined,
      {}
    );
    expect(counted.propChannels).toEqual(['W:WAVE', 'W:N']);
  });
});

describe('a table composed from member channels', () => {
  it('takes its machine members, local and empty entries dropped', () => {
    const props = {
      pv: 'loc://vec',
      elementChannels: ['A:X', null, 'loc://a', '', 'formula://f', 'A:X'],
    } as unknown as Record<string, PropertyValue>;
    expect(memberLinkChannels(props)).toEqual(['A:X', 'formula://f']);
    expect(memberLinkChannels({ pv: 'T:WAVE' })).toEqual([]);
  });

  it('is lost only when every member is lost', () => {
    expect(memberLinkState('disconnected')).toBe('disconnected');
    expect(memberLinkState('partial')).toBe('connected');
    expect(memberLinkState('connected')).toBe('connected');
    expect(memberLinkState('pending')).toBe('pending');
    expect(memberLinkState(null)).toBeNull();
  });
});
