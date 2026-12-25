// The viewer gate refuses a new write to a channel the page does not show as
// connected (lost, or never connected), for every writer: a widget, a
// `write_pv`, an `apply_staged`, a `restore_values`. It is refused at the run's
// start (nothing sent, no dialog, one toast naming the channel) and again at
// the send. The one write let through to such a channel is the release of a
// press this gate sent in the same run.
import { describe, expect, it } from 'vitest';
import type { HareHeartbeatState, WriteOutcome } from '@slaclab/canopy-client';
import { dispatchActions } from '@slaclab/canopy-screen-runtime';
import type { ActionContext, RuntimeAction } from '@slaclab/canopy-screen-runtime';
import { NOT_CONNECTED_REASON, createStagingStore } from '@slaclab/canopy-screen-widgets';
import type { WriteRequest } from '@slaclab/canopy-screen-widgets';
import { createWriteGate } from './gate.js';
import type { WriteBackend } from './gate.js';
import { createWriteGuard } from './guard.js';

function outcome(kind: 'confirmed' | 'unknown' | 'refused', coalesced = false): WriteOutcome {
  const row =
    kind === 'confirmed' ? kind : kind === 'unknown' ? 'client-unknown' : 'connector-refused';
  return { outcome: kind, row, code: null, status: null, detail: kind, coalesced };
}

/** A gate over a Hare stand-in whose channels in `lost` are not connected. */
function setup(init: { confirm?: boolean; lost?: string[]; answers?: WriteOutcome[] } = {}) {
  const lost = new Set(init.lost);
  const notWritable = new Set<string>();
  const sent: [string, unknown][] = [];
  const answers = [...(init.answers ?? [])];
  const st: { onSend: (pv: string) => void } = { onSend: () => {} };
  /** The channels a run keeps subscribed. */
  const kept: string[] = [];
  const hb: HareHeartbeatState = { seen: true, binding: 'va@1' };
  const backend: WriteBackend = {
    heartbeat: () => ({ ...hb }),
    linkUp: () => true,
    submit: (pv, value) => {
      sent.push([pv, value]);
      st.onSend(pv);
      return Promise.resolve(answers.shift() ?? outcome('confirmed'));
    },
    onHeartbeat: () => () => {},
    confirmWrites: () => init.confirm ?? false,
    machineLabel: () => 'VA',
    connected: (pv) => !lost.has(pv),
    currentValue: (pv) => (lost.has(pv) ? undefined : 0),
    valueKind: (pv) => (lost.has(pv) ? null : 'scalar'),
    writable: (pv) => !notWritable.has(pv),
    keep: (pv) => {
      kept.push(pv);
      return () => void kept.splice(kept.indexOf(pv), 1);
    },
  };
  const gate = createWriteGate(backend, { screen: 's', rev: null }, createWriteGuard());
  return {
    gate,
    backend,
    lost,
    kept,
    notWritable,
    sent,
    st,
    toasts: () => gate.getSnapshot().toasts.map((t) => [t.outcome, t.text]),
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const w = (pv: string, value: number): WriteRequest => ({ pv, value });
const release = (pv: string, value = 0): WriteRequest => ({ pv, value, release: true });
const refusal = (pv: string) => `${pv}: ${NOT_CONNECTED_REASON}; nothing written`;

/** A hold: the press's run, and what ends it. */
function hold(gate: ReturnType<typeof setup>['gate'], press: WriteRequest) {
  let end: (writes: readonly WriteRequest[]) => void = () => {};
  const tail = new Promise<readonly WriteRequest[]>((r) => (end = r));
  return { run: gate.run([press], { tail }), end };
}

describe('a new write to a channel that is not connected', () => {
  it('is refused: nothing sent, one toast that says why, not in the log', async () => {
    const f = setup({ lost: ['X'] });
    expect(await f.gate.run([w('X', 3)])).toEqual([
      expect.objectContaining({ outcome: 'refused', detail: refusal('X') }),
    ]);
    expect(f.sent).toEqual([]);
    expect(f.toasts()).toEqual([['refused', refusal('X')]]);
    expect(f.gate.writeLog()).toEqual([]);
    expect(f.gate.sentCount()).toBe(0);
  });

  it('opens no dialog, for one lost channel among several too', async () => {
    const f = setup({ confirm: true, lost: ['Y'] });
    await f.gate.run([w('X', 1), w('Y', 2)]);
    expect(f.gate.getSnapshot().dialog).toBeNull();
    expect(f.sent).toEqual([]);
  });

  it('opens no dialog when the channel was lost while the run waited behind another', async () => {
    const f = setup({ confirm: true });
    const first = f.gate.run([w('X', 1)]);
    const second = f.gate.run([w('Y', 2)]);
    f.lost.add('Y');
    f.gate.decline(f.gate.getSnapshot().dialog!.id);
    await first;
    expect(f.gate.getSnapshot().dialog).toBeNull();
    expect(await second).toEqual([expect.objectContaining({ detail: refusal('Y') })]);
    expect(f.sent).toEqual([]);
  });

  it('is refused at the send when the channel was lost under the open dialog', async () => {
    const f = setup({ confirm: true });
    const run = f.gate.run([w('X', 5)]);
    f.lost.add('X');
    f.gate.confirm(f.gate.getSnapshot().dialog!.id);
    expect(await run).toEqual([expect.objectContaining({ detail: refusal('X') })]);
    expect(f.sent).toEqual([]);
  });

  it('is sent once the channel is back', async () => {
    const f = setup({ lost: ['X'] });
    await f.gate.run([w('X', 1)]);
    f.lost.delete('X');
    await f.gate.run([w('X', 2)]);
    expect(f.sent).toEqual([['X', 2]]);
  });

  it('is no matter of who shows it: a run keeps its channels subscribed until it ends', async () => {
    const f = setup({ confirm: true });
    // The channel of a widget that is gone reads as not connected, unless kept.
    const run = f.gate.run([w('X', 1), w('Y', 2), w('X', 3)]);
    expect(f.kept).toEqual(['X', 'Y']);
    f.gate.confirm(f.gate.getSnapshot().dialog!.id);
    await run;
    expect(f.sent).toHaveLength(3);
    expect(f.kept).toEqual([]);

    const declined = f.gate.run([w('X', 1)]);
    expect(f.kept).toEqual(['X']);
    f.gate.decline(f.gate.getSnapshot().dialog!.id);
    await declined;
    expect(f.kept).toEqual([]);

    f.lost.add('X');
    await f.gate.run([w('X', 1)]);
    expect(f.kept).toEqual([]);
  });

  it('a backend that states no connection refuses nothing', async () => {
    const f = setup({ lost: ['X'] });
    delete f.backend.connected;
    await f.gate.run([w('X', 1)]);
    expect(f.sent).toEqual([['X', 1]]);
  });
});

describe('the release of a press', () => {
  it('is sent when the channel was lost during the hold', async () => {
    const f = setup();
    const { run, end } = hold(f.gate, w('X', 1));
    await tick();
    f.lost.add('X');
    end([release('X')]);
    await run;
    expect(f.sent).toEqual([
      ['X', 1],
      ['X', 0],
    ]);
  });

  it('is not sent where the channel took no more writes before it was lost', async () => {
    const f = setup();
    const { run, end } = hold(f.gate, w('X', 1));
    await tick();
    f.notWritable.add('X');
    f.lost.add('X');
    end([release('X')]);
    await run;
    expect(f.sent).toEqual([['X', 1]]);
    expect(f.toasts()).toEqual([['refused', expect.stringContaining(NOT_CONNECTED_REASON)]]);
  });

  it('is sent where the channel took writes again before it was lost', async () => {
    const f = setup();
    const { run, end } = hold(f.gate, w('X', 1));
    await tick();
    f.notWritable.add('X');
    f.notWritable.delete('X');
    f.lost.add('X');
    end([release('X')]);
    await run;
    expect(f.sent).toHaveLength(2);
  });

  it('is sent after a press of unknown fate, and after a confirmed pair', async () => {
    const f = setup({ answers: [outcome('unknown')] });
    f.st.onSend = (pv) => void f.lost.add(pv);
    await f.gate.run([w('X', 1), release('X')]);
    expect(f.sent).toEqual([
      ['X', 1],
      ['X', 0],
    ]);
  });

  it('is not one for its label alone: it follows a press, not another release', async () => {
    const f = setup();
    f.st.onSend = (pv) => void f.lost.add(pv);
    await f.gate.run([release('X', 1), release('X', 0)]);
    expect(f.sent).toEqual([['X', 1]]);
  });

  it('is not sent on one bit: the rest of the word is not known there', async () => {
    const f = setup();
    f.st.onSend = (pv) => void f.lost.add(pv);
    const bit = (on: boolean): WriteRequest => ({ pv: 'X', bit: { index: 0, on } });
    await f.gate.run([bit(true), { ...bit(false), release: true }]);
    expect(f.sent).toEqual([['X', 1]]);
  });

  it('is not sent with no press sent: refused, or replaced by a newer value', async () => {
    const f = setup({ lost: ['X'] });
    const { run, end } = hold(f.gate, w('X', 1));
    end([release('X')]);
    await run;
    await f.gate.run([release('X')]);
    await f.gate.run([], { tail: Promise.resolve([release('X')]) });
    expect(f.sent).toEqual([]);

    const g = setup({ answers: [outcome('confirmed', true)] });
    g.st.onSend = (pv) => void g.lost.add(pv);
    await g.gate.run([w('X', 1), release('X')]);
    expect(g.sent).toEqual([['X', 1]]);
  });

  it('lets nothing else through: another channel, a second release, a later run', async () => {
    const f = setup();
    f.st.onSend = () => void f.lost.add('X').add('Y');
    await f.gate.run([w('X', 1), release('Y')]);
    f.lost.clear();
    await f.gate.run([w('X', 2), release('X'), release('X')]);
    await f.gate.run([release('X')]);
    f.lost.clear();
    await f.gate.run([w('X', 3), w('X', 4)]);
    expect(f.sent).toEqual([
      ['X', 1],
      ['X', 2],
      ['X', 0],
      ['X', 3],
    ]);
  });
});

describe('the actions of a click', () => {
  function click(
    f: ReturnType<typeof setup>,
    actions: unknown[],
    over: Partial<ActionContext> = {}
  ) {
    const local: [string, unknown][] = [];
    const ctx: ActionContext = {
      macros: {},
      pvService: { put: (pv, value) => void local.push([pv, value]) },
      resolveManifest: () => null,
      navigate: () => {},
      openWindow: () => {},
      close: () => void local.push(['closed', true]),
      showError: () => {},
      gate: f.gate,
      ...over,
    };
    return dispatchActions(actions as RuntimeAction[], ctx).then(() => local);
  }

  it('a write_pv to a lost channel sends nothing and ends the list; a local one is written', async () => {
    const f = setup({ lost: ['X'] });
    const local = await click(f, [
      { type: 'write_pv', pvName: 'loc://a', value: 1 },
      { type: 'write_pv', pvName: 'X', value: 1 },
      { type: 'close_display' },
    ]);
    expect(f.sent).toEqual([]);
    expect(local).toEqual([['loc://a', 1]]);
    expect(f.toasts()).toEqual([['refused', expect.stringContaining(refusal('X'))]]);
  });

  function staged() {
    const staging = createStagingStore();
    for (const pv of ['A', 'B', 'C']) {
      staging.attach('set', pv);
      staging.set('set', { pv, value: 1, entered: '1' });
    }
    return staging;
  }
  const APPLY = [{ type: 'apply_staged', scope: 'set' }];

  it('an apply with a lost channel sends nothing of the set and keeps it staged', async () => {
    const f = setup({ lost: ['B'] });
    const staging = staged();
    await click(f, APPLY, { staging });
    expect(f.sent).toEqual([]);
    expect(f.toasts()).toEqual([
      ['refused', 'B: The channel is not connected; nothing written (0 of 3 written)'],
    ]);
    expect(staging.list('set').map((s) => s.pv)).toEqual(['A', 'B', 'C']);
  });

  it('an apply stops at a channel lost part-way: it and the rest stay staged', async () => {
    const f = setup();
    f.st.onSend = () => void f.lost.add('B');
    const staging = staged();
    await click(f, APPLY, { staging });
    expect(f.sent).toEqual([['A', 1]]);
    expect(f.toasts()).toEqual([
      ['refused', 'B: The channel is not connected; not sent (1 of 3 written)'],
    ]);
    expect(staging.list('set').map((s) => s.pv)).toEqual(['B', 'C']);
  });

  it('a restore stopped part-way names the channel once and says how much was written', async () => {
    const f = setup();
    f.st.onSend = () => void f.lost.add('B');
    const valueSets = { load: async () => ({ A: 1, B: 2 }), save: async () => {} };
    const done = click(f, [{ type: 'restore_values', set: 'g', pvs: ['A', 'B'] }], {
      valueSets: valueSets as unknown as NonNullable<ActionContext['valueSets']>,
    });
    await tick();
    f.gate.confirm(f.gate.getSnapshot().dialog!.id);
    await done;
    expect(f.toasts()).toEqual([
      ['refused', 'B: The channel is not connected; not sent (1 of 2 written)'],
    ]);
  });

  it('says so in the same words for a run that names no channel, and for one not writable', async () => {
    const f = setup();
    f.st.onSend = () => void f.lost.add('B');
    await f.gate.run([w('A', 1), w('B', 2)]);
    const g = setup();
    g.st.onSend = () => void g.notWritable.add('B');
    await click(g, APPLY, { staging: staged() });
    expect([...f.toasts(), ...g.toasts()].map(([, text]) => text)).toEqual([
      'B: The channel is not connected; not sent (1 of 2 written)',
      'B: The channel does not accept writes; not sent (1 of 3 written)',
    ]);
  });

  it('keeps "may have been sent" before an answer that names the channel itself', async () => {
    const answer = { ...outcome('unknown'), detail: 'A: no answer' };
    const f = setup({ answers: [answer] });
    await click(f, APPLY, { staging: staged() });
    expect(f.toasts()).toEqual([
      ['unknown', 'A: may have been sent; A: no answer (0 of 3 written)'],
    ]);
  });

  it('an apply that loses its first channel under the dialog wrote nothing, and says it once', async () => {
    const f = setup({ confirm: true });
    const done = click(f, APPLY, { staging: staged() });
    await tick();
    f.lost.add('A');
    f.gate.confirm(f.gate.getSnapshot().dialog!.id);
    await done;
    expect(f.toasts()).toEqual([
      ['refused', 'A: The channel is not connected; nothing written (0 of 3 written)'],
    ]);
  });

  it('a restore with a lost channel writes none of its values, and asks nothing', async () => {
    const f = setup({ lost: ['B'] });
    const valueSets = { load: async () => ({ A: 1, B: 2 }), save: async () => {} };
    await click(f, [{ type: 'restore_values', set: 'g', pvs: ['A', 'B'] }], {
      valueSets: valueSets as unknown as NonNullable<ActionContext['valueSets']>,
    });
    expect(f.gate.getSnapshot().dialog).toBeNull();
    expect(f.sent).toEqual([]);
  });
});
