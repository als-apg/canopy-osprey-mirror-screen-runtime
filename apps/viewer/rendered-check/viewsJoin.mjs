import { RECORD_KIND, recordsOf } from './recordKinds.mjs';

/**
 * The views pass against the writers pass, writer by writer and state by state.
 *
 * What is pictured is what is pressed. For every data state, the writers pass
 * presses each writer that the state's views hold, with the state's channels
 * and with the rules evaluated as the views evaluate them (records
 * `writers-<screen>-pictured-<state>.json`, `pass: 'as-pictured'`, each row
 * carrying `state`). A view and a press pair when they share state, screen,
 * instance and node. They agree when the frame says what the press did: a
 * framed writer wrote nothing, an unframed one wrote, or its row holds its
 * exception line. An empty text must be empty in both. There is no excuse.
 * A writer is pressed once per state, in the first view that draws it; every
 * view of the state that pictures it is compared with that one press, and views
 * of one state that disagree on the frame fail on their own.
 * A pair with only one side fails: a writer pictured in a state but not pressed
 * in it, or pressed and drawn in a state but pictured in none of its views.
 *
 * The writers pass with every rule answered true (`writers-<screen>-writable-true.json`)
 * answers another question, whether a writer can write at all. Here it gives
 * the writers to count, and each must be drawn in some data view: a writer no
 * data view draws fails, unless `listed` holds it (screen, instance, node) with
 * the reason; a listed writer that is drawn after all fails. A node its scroll
 * area cuts wholly (`clipped: 'full'`) draws nothing.
 *
 * Records are told apart by their `kind` (recordKinds.mjs), never by file name.
 *
 * @param {Record<string, any>} records every record of a run, by file name
 * @param {readonly { screen: string, instance: string, node: string, why: string }[]} [listed]
 *   the writers drawn in no view, each with its reason (undrawnNodes.mjs, UNDRAWN_WRITERS)
 * @returns {{ writers: number, pressed: number, fails: object[], undrawn: object[] }}
 */
export function joinViewsWriters(records, listed = []) {
  const views = recordsOf(records, RECORD_KIND.views);
  const reach = recordsOf(records, RECORD_KIND.reach);
  const asPictured = recordsOf(records, RECORD_KIND.pictured);
  const keyOf = (screen, instance, node) => `${screen}\u0000${instance ?? ''}\u0000${node}`;
  const inState = (state, key) => `${state ?? ''}\u0000${key}`;
  const isEmpty = (text) => (text ?? '').trim() === '';
  /** Per writer key, whether any data view draws it. */
  const drawnAnywhere = new Set();
  /** Per state and writer key, every data view of that state that draws it. */
  const pictured = new Map();
  for (const [name, r] of views) {
    if (r.mode !== 'data' || !Array.isArray(r.views)) continue;
    const state = r.state?.name ?? null;
    for (const v of r.views)
      for (const n of v.nodes ?? []) {
        if (n.clipped === 'full') continue;
        const key = keyOf(r.screen, n.instance, n.id);
        drawnAnywhere.add(key);
        const at = inState(state, key);
        if (!pictured.has(at)) pictured.set(at, { state, seen: [] });
        pictured.get(at).seen.push({
          at: `${name} ${v.view}`,
          frame: n.readOnlyFrame === true,
          lost: n.linkCue === true,
          empty: isEmpty(n.text),
        });
      }
  }
  /** Per state and writer key, its press as pictured. */
  const presses = new Map();
  for (const [name, r] of asPictured) {
    for (const w of r.writers ?? [])
      presses.set(inState(w.state ?? null, keyOf(w.screen, w.instance, w.node)), {
        ...w,
        at: name,
      });
  }
  /** Every writer either writers pass lists. */
  const writerKeys = new Set();
  for (const [, r] of [...reach, ...asPictured])
    for (const w of r.writers ?? []) writerKeys.add(keyOf(w.screen, w.instance, w.node));
  let writers = 0;
  const fails = [];
  const undrawn = [];
  for (const [name, r] of reach) {
    if (r.writable !== true) continue;
    for (const w of r.writers ?? []) {
      writers += 1;
      const instance = w.instance ?? '';
      const drawn = drawnAnywhere.has(keyOf(w.screen, instance, w.node));
      const list = listed.find(
        (l) => l.screen === w.screen && (l.instance ?? '') === instance && l.node === w.node
      );
      const base = { screen: w.screen, state: null, instance, node: w.node, at: name };
      if (!drawn) {
        undrawn.push({ screen: w.screen, instance, node: w.node, why: list?.why ?? null });
        if (!list)
          fails.push({
            ...base,
            why: 'drawn in no data view, and not on the list of writers drawn in none',
          });
      } else if (list)
        fails.push({ ...base, why: `listed as drawn in no view (${list.why}), but drawn` });
    }
  }
  const wroteOf = (p) => p.wrote === true || (p.puts ?? 0) > 0;
  const drawnInPress = (p) => !p.error && !p.skipped && p.result !== 'not visible' && p.cue;
  for (const [at, { state, seen }] of pictured) {
    const p = presses.get(at);
    const [screen, instance, node] = at.split('\u0000').slice(1);
    const base = { screen, state, instance, node };
    // One press answers every view of the state: views that disagree on the frame fail on their own.
    const framed = seen.filter((s) => s.frame);
    if (framed.length > 0 && framed.length < seen.length)
      fails.push({
        ...base,
        at: seen[0].at,
        why: `views of one state disagree on the frame: framed in ${framed.map((s) => s.at).join(', ')}; unframed in ${seen
          .filter((s) => !s.frame)
          .map((s) => s.at)
          .join(', ')}`,
      });
    if (!p) {
      // A drawn node that is no writer has no press: only writers are paired.
      if (!writerKeys.has(keyOf(screen, instance, node))) continue;
      fails.push({ ...base, at: seen[0].at, why: 'pictured, not pressed in its state' });
      continue;
    }
    if (!drawnInPress(p)) {
      fails.push({
        ...base,
        at: seen[0].at,
        why: `pictured, but not drawn in its press (${p.error ?? p.skipped ?? p.result ?? 'no cue'})`,
      });
      continue;
    }
    const wrote = wroteOf(p);
    const pressEmpty = isEmpty(p.cue.text);
    // Channels that never connect (frameJoin's neverConnects, carried on the row):
    // the lost cue in every view, unframed and no write is the record; a write is
    // wrong, and so is a view that pictures it as a healthy control.
    if (p.neverConnects === true) {
      if (wrote)
        fails.push({
          ...base,
          wrote,
          at: seen[0].at,
          why: 'its channels never connect, and its press wrote',
        });
      for (const s of seen)
        if (!s.lost)
          fails.push({
            ...base,
            wrote,
            at: s.at,
            why: 'its channels never connect, and the view does not show the lost cue',
          });
    }
    for (const s of seen) {
      if (s.frame && wrote)
        fails.push({ ...base, wrote, at: s.at, why: 'framed in the view, and its press wrote' });
      else if (!s.frame && !wrote && !p.exception && p.neverConnects !== true)
        fails.push({
          ...base,
          wrote,
          at: s.at,
          why: 'unframed in the view, and its press wrote nothing, with no exception line',
        });
      else if (s.empty !== pressEmpty)
        fails.push({
          ...base,
          wrote,
          at: s.at,
          why: `text ${s.empty ? 'empty' : 'shown'} in the view, ${pressEmpty ? 'empty' : 'shown'} in its press`,
        });
    }
  }
  for (const [at, p] of presses) {
    if (pictured.has(at) || !drawnInPress(p)) continue;
    const [state, screen, instance, node] = at.split('\u0000');
    fails.push({
      screen,
      state: state === '' ? null : state,
      instance,
      node,
      at: p.at,
      why: 'pressed, not pictured: drawn in its press, in no view of its state',
    });
  }
  return { writers, pressed: presses.size, fails, undrawn };
}
