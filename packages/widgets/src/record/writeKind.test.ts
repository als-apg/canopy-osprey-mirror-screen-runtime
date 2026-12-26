import { describe, expect, it } from 'vitest';
import { actionWriteTargets, writeDialogAction, writeKind } from './writeKind.js';

describe('writeKind', () => {
  it.each([
    'PVTextInput',
    'PVSlider',
    'PVSpinbox',
    'PVScrollbar',
    'PVToggle',
    'PVDropdown',
    'PVRadioGroup',
    'PVCheckbox',
  ])('%s writes its pvName as a setpoint', (type) => {
    expect(writeKind(type, { pvName: 'SR:X' }, 'pvName')).toBe('setpoint');
  });

  it.each(['PVTextInput', 'PVSlider', 'PVCheckbox'])(
    '%s writes no channel prop but pvName',
    (type) => {
      expect(writeKind(type, {}, 'visibilityPV')).toBeNull();
      expect(writeKind(type, {}, 'colorPV')).toBeNull();
    }
  );

  it('a toggle button sets its control channel', () => {
    expect(writeKind('PVButton', { buttonType: 'toggle' }, 'controlPV')).toBe('setpoint');
  });

  it('a push button presses its control channel', () => {
    expect(writeKind('PVButton', { buttonType: 'push' }, 'controlPV')).toBe('command');
  });

  it('a button with no buttonType is a push button', () => {
    expect(writeKind('PVButton', {}, 'controlPV')).toBe('command');
  });

  it("a button's readback is never written", () => {
    expect(writeKind('PVButton', { buttonType: 'toggle' }, 'readbackPV')).toBeNull();
    expect(writeKind('PVButton', { buttonType: 'push' }, 'readbackPV')).toBeNull();
    expect(writeKind('PVButton', {}, 'pvName')).toBeNull();
  });

  it.each([
    'PVTextDisplay',
    'PVProgressBar',
    'PVTabs',
    'PVLed',
    'PVMeter',
    'WaveformPlot',
    'StripChart',
    'Rectangle',
    'EmbeddedScreen',
    'pv-text-input',
  ])('%s writes nothing', (type) => {
    expect(writeKind(type, { pvName: 'SR:X' }, 'pvName')).toBeNull();
  });
});

describe('actionWriteTargets', () => {
  it('lists every write_pv action target as a command, in order, once each', () => {
    const props = {
      actions: [
        { type: 'write_pv', pvName: 'SR:B', value: 1 },
        { type: 'open_display', file: 'x.bob', target: 'tab' },
        { type: 'write_pv', pvName: 'SR:A', value: 'RESET' },
        { type: 'write_pv', pvName: 'SR:B', value: 0 },
      ],
    };
    expect(actionWriteTargets(props)).toEqual([
      { channel: 'SR:B', write: 'command' },
      { channel: 'SR:A', write: 'command' },
    ]);
  });

  it('lists the channels a restore_values action writes back, and none a save reads', () => {
    const props = {
      actions: [
        { type: 'save_values', set: 'a', pvs: ['SR:S'] },
        { type: 'restore_values', set: 'a', pvs: ['SR:A', 'SR:B'] },
        { type: 'write_pv', pvName: 'SR:A', value: 1 },
      ],
    };
    expect(actionWriteTargets(props)).toEqual([
      { channel: 'SR:A', write: 'command' },
      { channel: 'SR:B', write: 'command' },
    ]);
  });

  it('is empty without write_pv actions', () => {
    expect(actionWriteTargets({})).toEqual([]);
    expect(actionWriteTargets({ actions: 'nope' })).toEqual([]);
    expect(actionWriteTargets({ actions: [{ type: 'execute', command: 'ls' }, null, 3] })).toEqual(
      []
    );
  });

  it('skips a write_pv action without a channel name', () => {
    expect(
      actionWriteTargets({
        actions: [
          { type: 'write_pv', pvName: '', value: 1 },
          { type: 'write_pv', value: 1 },
        ],
      })
    ).toEqual([]);
  });
});

describe('writeDialogAction', () => {
  it('a setpoint is set, a command is pressed', () => {
    expect(writeDialogAction('setpoint')).toBe('set');
    expect(writeDialogAction('command')).toBe('press');
  });
});
