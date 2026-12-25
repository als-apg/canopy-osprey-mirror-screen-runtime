#!/usr/bin/env node
// Runs the rendered check: builds the viewer into its own dist, writes the
// inventory (screens, labels, writers), builds the docs pages it was given,
// runs check.rc.ts with this folder's Playwright config, and gathers the
// per-test records into one results.json. See README.md.

import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildInventory } from './inventory.mjs';
import { summarize } from './summary.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const VIEWER = resolve(HERE, '..');
const REPO = resolve(VIEWER, '..', '..');

const USAGE = `usage: node rendered-check/run.mjs [options]
  --out <dir>        where shots and results go (default: build/rendered-check/out)
  --dist <dir>       the separate viewer build (default: build/rendered-check/dist)
  --skip-build       reuse --dist as it is
  --docs <a.md,b.md> docs pages (paths under docs/) to build and shoot
  --screens <ids>    only these fixture ids (comma-separated), for a quick look
  --passes <list>    views,writers,waterfalls,docs (default: all)
  --rules <mode>     views pass rules: evaluated (default) or held
  --workers <n>      Playwright workers (default 3)
  --port <n>         the check's server port (default: derived, never the suite's)
  --caqtdm <dir>     the caQtDM source tree (default: $CAQTDM_REPO)
  --converter <dir>  the converter checkout, for its writer lists (default: $CONVERTER_REPO,
                     else pydm-converter-tool beside this checkout)
  --drafts <dir>     the drafts folder served, holding caqtdm-pages/ (default e2e/fixtures/drafts;
                     another folder for a trial conversion, the tracked fixtures untouched)
  --exceptions <md>  the list whose exception lines the writers pass joins to the read-only
                     frame (default: $RC_EXCEPTIONS, else exceptions.md beside this file)`;

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error(`unexpected argument ${a}\n${USAGE}`);
    const key = a.slice(2);
    if (key === 'skip-build' || key === 'help') out[key] = true;
    else out[key] = argv[(i += 1)];
  }
  return out;
}

function run(cmd, argv, opts = {}) {
  console.log(`$ ${cmd} ${argv.join(' ')}`);
  const r = spawnSync(cmd, argv, { stdio: 'inherit', ...opts });
  if (r.error) throw r.error;
  return r.status ?? 1;
}

/** Output must stay out of the repo's tracked tree: inside the repo it must be git-ignored. */
function checkOut(out) {
  const rel = relative(REPO, out);
  if (rel.startsWith('..') || isAbsolute(rel)) return;
  const r = spawnSync('git', ['check-ignore', '-q', join(out, 'x')], { cwd: REPO });
  if (r.status !== 0) throw new Error(`--out ${out} is inside the repo tree and not ignored`);
}

const opt = args(process.argv.slice(2));
if (opt.help) {
  console.log(USAGE);
  process.exit(0);
}

/** Everything the check writes by default lies here, which git ignores. */
const SCRATCH = join(REPO, 'build', 'rendered-check');
const out = resolve(opt.out ?? join(SCRATCH, 'out'));
const dist = resolve(opt.dist ?? join(SCRATCH, 'dist'));
const drafts = resolve(opt.drafts ?? join(VIEWER, 'e2e', 'fixtures', 'drafts'));
const exceptions = resolve(
  opt.exceptions ?? (process.env.RC_EXCEPTIONS || join(HERE, 'exceptions.md'))
);
const caqtdmPath = opt.caqtdm ?? process.env.CAQTDM_REPO;
if (!caqtdmPath)
  throw new Error(`no caQtDM source tree: pass --caqtdm or set CAQTDM_REPO\n${USAGE}`);
const caqtdmDir = resolve(caqtdmPath);
const converterDir = resolve(
  opt.converter ?? process.env.CONVERTER_REPO ?? join(dirname(REPO), 'pydm-converter-tool')
);
checkOut(out);

// A fresh shot set: the old one would mix with this run's.
for (const sub of ['shots', 'results', '.playwright'])
  rmSync(join(out, sub), { recursive: true, force: true });
mkdirSync(join(out, 'results'), { recursive: true });

// 1. The viewer, built into its own dist (the shared apps/viewer/dist is not touched).
if (!opt['skip-build']) {
  const status = run(
    'pnpm',
    ['exec', 'vite', 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'warn'],
    {
      cwd: VIEWER,
    }
  );
  if (status !== 0) process.exit(status);
}
if (!existsSync(join(dist, 'index.html'))) throw new Error(`no viewer build in ${dist}`);

// 2. The inventory: screens, their labels, tab pages, waterfalls and writers.
const inventory = await buildInventory({
  caqtdmDir,
  converterDir,
  fixturesDir: join(drafts, 'caqtdm-pages'),
});
writeFileSync(join(out, 'inventory.json'), `${JSON.stringify(inventory, null, 1)}\n`);
console.log(
  `inventory: ${inventory.screens.length} screens, ${inventory.writers.length} writers, ` +
    `${inventory.readOnlyCaqtdmWriters.length} caQtDM writers drawn read-only`
);

// 3. The docs pages, built into a scratch site (strict off: the check shoots, the docs gate judges).
const docs = (opt.docs ?? '').split(',').filter(Boolean);
let site = '';
if (docs.length > 0) {
  const scratch = join(SCRATCH, 'docs');
  rmSync(scratch, { recursive: true, force: true });
  mkdirSync(scratch, { recursive: true });
  site = join(scratch, 'site');
  // Zensical wants docs_dir and site_dir relative to its config: build from a copy.
  cpSync(join(REPO, 'docs'), join(scratch, 'docs'), { recursive: true });
  const toml = readFileSync(join(REPO, 'zensical.toml'), 'utf8').replace(
    /^docs_dir\s*=.*$/m,
    'docs_dir = "docs"\nsite_dir = "site"'
  );
  writeFileSync(join(scratch, 'zensical.toml'), toml);
  const status = run(
    'uv',
    ['run', '--project', REPO, 'zensical', 'build', '-f', join(scratch, 'zensical.toml')],
    {
      cwd: scratch,
      env: {
        ...process.env,
        UV_PROJECT_ENVIRONMENT: join(SCRATCH, 'venv'),
      },
    }
  );
  if (status !== 0) process.exit(status);
}

// 4. The check itself.
const env = {
  ...process.env,
  RC_OUT: out,
  VIEWER_DIST: dist,
  RC_DRAFTS: drafts,
  RC_DOCS: docs.join(','),
  RC_DOCS_SITE: site,
  ...(opt.screens ? { RC_SCREENS: opt.screens } : {}),
  RC_EXCEPTIONS: exceptions,
  ...(opt.passes ? { RC_PASSES: opt.passes } : {}),
  ...(opt.rules ? { RC_RULES: opt.rules } : {}),
  ...(opt.workers ? { RC_WORKERS: opt.workers } : {}),
  ...(opt.port ? { RC_PORT: opt.port } : {}),
};
const status = run(
  'pnpm',
  ['exec', 'playwright', 'test', '-c', 'rendered-check/playwright.config.ts'],
  {
    cwd: VIEWER,
    env,
  }
);

// 5-7. One results.json, the views against the writers pass, and node coverage (summary.mjs).
process.exit(
  summarize(out, {
    inventory,
    status,
    screens: opt.screens ?? null,
    passes: env.RC_PASSES,
    docs,
    run: {
      ranAt: new Date().toISOString(),
      commit: spawnSync('git', ['rev-parse', 'HEAD'], {
        cwd: REPO,
        encoding: 'utf8',
      }).stdout.trim(),
      treeDirty:
        spawnSync('git', ['status', '--porcelain'], {
          cwd: REPO,
          encoding: 'utf8',
        }).stdout.trim() !== '',
      method: {
        build: `vite build into ${dist} (a separate dist), served by e2e/server.mjs on the check's own port`,
        route: '/x/y/embed/drafts/caqtdm-pages/<id>?theme=light|dark (+ the screen macros)',
        drafts,
        browser:
          'Chromium, viewport 1400 x 1150 grown to hold the whole screen, timezone UTC; ' +
          'page clock installed and paused at 11:59:50 when a screen opens, then run 4 s + 4 s + 2 s to 12:00:00 (2026-12-18) ' +
          'before its pictures, so a self-reading formula of period P shows 10000/P ticks; strip channels served again after the first two steps; ' +
          'each record holds clock.runMs and each view clockRunMs',
        data: "Hare websocket mock: the data widgets' values (channels.ts), mock defaults elsewhere; screen states (channels.ts SCREEN_STATES); no synthetic colorScheme",
        disconnected:
          'every served channel any fixture names, and every channel the page subscribes, is served connected:false, severity INVALID; loc:// stays',
        views:
          (env.RC_RULES ?? 'evaluated') === 'held'
            ? 'rules held unanswered'
            : 'rules and formulas answered from the served channels (the runtime evaluator, pyExpr.ts); a lost input gets formula_input_missing',
        pages:
          'a page selected by a page channel is reached by seeding the channel (soft channel init, formula answer, served value); a view not reached fails and gets no picture',
        pictures:
          'each picture is checked to hold the whole screen, after every image on the page has loaded or failed',
        writers:
          'every rule answered true, every confirm accepted; each gesture under writable true, then false: whether a writer can write at all. ' +
          "Then, per data state, each writer its views hold, pressed with the state's channels and the rules evaluated as the views evaluate them (a record of kind pictured per state)",
        viewsWriters:
          'each view and press of the same state, screen, instance and node: framed means the press wrote nothing, unframed that it wrote or has its exception line, ' +
          'an empty text is empty in both; pictured but not pressed, or pressed and drawn but not pictured, fails; every writer is drawn in some data view or listed (viewsJoin.mjs)',
        nodeCoverage:
          'every node of every screen the run was given (instances by their key; a screen with no record of a part fails there; records told apart by their kind) is drawn as itself in some data picture of any state ' +
          '(a box of some size, not an outline, not cut wholly), and shown in some disconnected picture: drawn, or it or an ancestor drawn as the no-answer outline ' +
          '(an instance through the host node that embeds it); denied pictures count for neither; else listed for that part with its reason (undrawnNodes.mjs); ' +
          'a listed node shown in a part it is listed for, or not in the census, fails; nodes the IR marks visible false are never mounted and are outside the census (unmounted)',
        outlines:
          'a widget whose visible rule has no answer is drawn as an outline only (ND-106); pictures are taken past the 3 s start wait; in the data pass an outline nothing in the check explains fails the screen',
      },
    },
  })
);
