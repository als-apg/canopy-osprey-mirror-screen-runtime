// A screen state sets values over what the pass serves; it replaces how a channel
// is served only where it says so (`reserves`). An enum channel keeps its strings
// in every other state, so a choice on it (CameraExpert w-046 on CAM:INIT) draws
// the same buttons in the views pass as in the writers pass.
import { describe, expect, it } from 'vitest';
import { SCREEN_STATES, enumChannel, inState } from './channels.js';

describe('inState', () => {
  it('keeps an enum channel enum, with the state value', () => {
    const served = { 'CAM:INIT': enumChannel('CAM:INIT'), 'CAM:X': { value: 3 } };
    const removed = SCREEN_STATES.CameraExpert!.find((s) => s.name === 'removed')!;
    const out = inState(served, removed.channels);
    expect(out['CAM:INIT']).toEqual({ value: 0, enumChoices: ['Zero', 'One', 'Two', 'Three'] });
    expect(out['CAM:X']).toEqual({ value: 3 });
    expect(out['CAM:CAMREMOVAL']).toEqual({ value: 1 });
  });
  it('every state of every screen keeps every enum-served channel enum, unless it reserves the channel', () => {
    for (const states of Object.values(SCREEN_STATES))
      for (const state of states)
        for (const pv of Object.keys(state.channels)) {
          const out = inState({ [pv]: enumChannel(pv) }, state.channels);
          if (state.reserves?.includes(pv))
            expect(out[pv]!.enumChoices, `${state.name} ${pv}`).toBeUndefined();
          else expect(out[pv]!.enumChoices, `${state.name} ${pv}`).toBeDefined();
        }
  });
  it('a state reserves only channels it sets', () => {
    for (const states of Object.values(SCREEN_STATES))
      for (const state of states)
        for (const pv of state.reserves ?? [])
          expect(Object.keys(state.channels), `${state.name} ${pv}`).toContain(pv);
  });
  it('stateless-combo serves ACM:TEST:MBBO without state strings, and says so', () => {
    const combo = SCREEN_STATES.tests!.find((s) => s.name === 'stateless-combo')!;
    expect(combo.reserves).toEqual(['ACM:TEST:MBBO']);
    const out = inState({ 'ACM:TEST:MBBO': enumChannel('ACM:TEST:MBBO') }, combo.channels);
    expect(out['ACM:TEST:MBBO']!.enumChoices).toBeUndefined();
  });
});
