// The summary step of the rendered check: from a run's folder (results/, shots/,
// .playwright/report.json, inventory.json) to results.json, the join and coverage lines,
// and the exit code. run.mjs calls it after Playwright; `node rendered-check/summary.mjs
// --out <dir> [--screens <ids>]` runs it alone over a run's folder. See README.md.

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coverNodes } from './nodeCoverage.mjs';
import { RECORD_KIND, recordsOf } from './recordKinds.mjs';
import { UNDRAWN_NODES, UNDRAWN_WRITERS } from './undrawnNodes.mjs';
import { joinViewsWriters } from './viewsJoin.mjs';

/**
 * Gathers a run's records into results.json, joins the views with the writers pass,
 * judges node coverage, prints the lines and returns the exit code.
 *
 * @param {string} out the run's folder
 * @param {{ inventory: any, status: number, screens?: string | null, run?: object, passes?: string, docs?: string[] }} given
 *   the inventory, Playwright's exit status, the --screens list, and what run.mjs knows of the run
 * @returns {number} the exit code
 */
export function summarize(out, { inventory, status, screens = null, run = {}, passes, docs = [] }) {
  // 5. One results.json: the run, the inventory's labels and cross-check, and every record.
  const results = join(out, 'results');
  const records = {};
  for (const name of readdirSync(results).sort()) {
    if (name.endsWith('.json'))
      records[name.replace(/\.json$/, '')] = JSON.parse(readFileSync(join(results, name), 'utf8'));
  }
  const shots = existsSync(join(out, 'shots'))
    ? readdirSync(join(out, 'shots')).filter((f) => f.endsWith('.png'))
    : [];
  let failed = [];
  try {
    const report = JSON.parse(readFileSync(join(out, '.playwright', 'report.json'), 'utf8'));
    const walk = (suite) => [
      ...(suite.specs ?? []).flatMap((s) =>
        s.tests.flatMap((t) =>
          t.results
            .filter((r) => r.status !== 'passed')
            .map((r) => ({
              test: s.title,
              status: r.status,
              error: r.error?.message?.split('\n')[0] ?? null,
            }))
        )
      ),
      ...(suite.suites ?? []).flatMap(walk),
    ];
    failed = report.suites.flatMap(walk);
  } catch {
    failed = [{ test: '(no Playwright report)', status: 'unknown', error: null }];
  }
  // 6. The views pass against the writers pass, writer by writer.
  const viewsWriters = joinViewsWriters(records, UNDRAWN_WRITERS);
  // 7. Every node of every screen the run was given (--screens, else all) is drawn in some
  // picture, or listed; a screen with no record of a part fails there.
  const ran = screens ? new Set(screens.split(',')) : null;
  const unknown = [...(ran ?? [])].filter((id) => !inventory.screens.some((s) => s.id === id));
  if (unknown.length > 0)
    throw new Error(`--screens names no inventory screen: ${unknown.join(', ')}`);
  const census = inventory.nodes.filter((n) => !ran || ran.has(n.screen));
  const nodeCoverage = coverNodes(census, records, UNDRAWN_NODES, inventory.writers);
  // Outside the census: the nodes of the screens given that the IR marks visible false.
  const unmounted = inventory.unmounted.filter((u) => !ran || ran.has(u.screen));
  const summary = {
    ...run,
    passes: passes ?? 'views,writers,waterfalls,docs',
    screens: inventory.screens.map((s) => ({ id: s.id, label: s.label, ui: s.ui, query: s.query })),
    converter: inventory.converter,
    readOnlyCaqtdmWriters: inventory.readOnlyCaqtdmWriters,
    docs,
    shots: shots.length,
    failedTests: failed,
    viewsWriters,
    // Outside the census: the nodes the IR marks visible false, never mounted.
    nodeCoverage: { ...nodeCoverage, unmounted },
    // How many widgets are outlines, and how many outlines are drawn (one per spot of nearly coincident siblings).
    outlineCounts: recordsOf(records, RECORD_KIND.views).reduce(
      (n, [, r]) => {
        for (const v of r.views ?? [])
          for (const o of v.outlines ?? []) {
            n.members += 1;
            if (!o.drawnBy) n.drawn += 1;
          }
        return n;
      },
      { members: 0, drawn: 0 }
    ),
    // Every outline of a visibility rule with no answer (ND-106), per record and view, with what explains it.
    outlines: recordsOf(records, RECORD_KIND.views).flatMap(([record, r]) =>
      (r.views ?? []).flatMap((v) =>
        (v.outlines ?? []).map((o) => ({ record, view: v.view, ...o }))
      )
    ),
    records,
  };
  writeFileSync(join(out, 'results.json'), `${JSON.stringify(summary, null, 1)}\n`);
  console.log(
    `rendered check: ${shots.length} shots, ${Object.keys(records).length} records, ${failed.length} failed tests -> ${out}`
  );
  for (const f of viewsWriters.fails)
    console.error(
      `views against writers: ${f.screen}${f.state ? ` [${f.state}]` : ''} ${f.instance}${f.instance ? ':' : ''}${f.node} at ${f.at}: ${f.why}`
    );
  if (viewsWriters.undrawn.length > 0)
    console.error(
      `views against writers: ${viewsWriters.undrawn.length} of ${viewsWriters.writers} writers drawn in no data view`
    );
  for (const f of nodeCoverage.fails)
    console.error(
      `node coverage${f.mode ? ` (${f.mode})` : ''}: ${f.screen}${f.node === null ? '' : ` ${f.instance}${f.instance ? ':' : ''}${f.node}`}: ${f.why}`
    );
  for (const s of nodeCoverage.short)
    console.error(`node coverage (${s.mode}): the totals disagree: ${s.why}`);
  console.log(
    `node coverage: census ${census.length} nodes; data judged ${nodeCoverage.data.judged}, drawn ${nodeCoverage.data.drawn}; disconnected judged ${nodeCoverage.disconnected.judged}, drawn ${nodeCoverage.disconnected.drawn}; ${nodeCoverage.listed.length} listed, ${nodeCoverage.fails.length} fails`
  );
  const unmountedBy = Object.entries(Object.groupBy(unmounted, (u) => u.screen)).map(
    ([screen, rows]) => `${screen} ${rows.length}`
  );
  console.log(
    `node coverage: ${unmounted.length} nodes never mounted (visible false in the IR), outside the census${unmountedBy.length ? `: ${unmountedBy.join(', ')}` : ''}`
  );
  return status !== 0
    ? status
    : viewsWriters.fails.length + nodeCoverage.fails.length + nodeCoverage.short.length > 0
      ? 1
      : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const at = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : null);
  const out = at('--out');
  if (!out) throw new Error('usage: node rendered-check/summary.mjs --out <dir> [--screens <ids>]');
  const inventory = JSON.parse(readFileSync(join(out, 'inventory.json'), 'utf8'));
  process.exit(summarize(resolve(out), { inventory, status: 0, screens: at('--screens') }));
}
