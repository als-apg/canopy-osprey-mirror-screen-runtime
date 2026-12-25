#!/usr/bin/env node
// Cross-checks the named-difference ids ("ND-" and a number) of the caQtDM
// conversion against the docs page that publishes them
// (docs/named-differences.md):
//
//   1. the page publishes each id once, under a heading that carries the id and
//      the anchor #nd-<number>; with --table, exactly the ids that table
//      allocates;
//   2. every id cited in the converter (pydmconverter/, tests/, README.md) and
//      the runtime (packages/, apps/, the root README.md, docs/) exists on the
//      page; with --table, every id cited there is in it as well;
//   3. every "differs from caQtDM" passage in docs/ (other than the page
//      itself) links to its id on the page.
//
// It reads the sources and copies nothing.
//
// Run it with: node apps/viewer/rendered-check/check-nd-ids.mjs [options]

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..', '..');

const USAGE = `usage: node apps/viewer/rendered-check/check-nd-ids.mjs [options]
  --table <file>      a Markdown file with a "Named-difference id table" section that
                      allocates the ids (optional)
  --page <file>       the published page (default: docs/named-differences.md)
  --converter <dir>   the converter checkout (default: $CONVERTER_REPO, else
                      pydm-converter-tool beside this checkout)`;

/** Paths, relative to their root, where a withdrawn or unused id may be named: a test that checks it is not published. */
const MAY_NAME_RETIRED = ['tests/caqtdm/test_census.py'];

const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.venv',
  '__pycache__',
  'build',
  'coverage',
  'test-results',
  'playwright-report',
  '.pytest_cache',
  '.turbo',
  'site',
]);
const SCAN_EXT = /\.(py|md|ts|tsx|mts|js|mjs|cjs|json|toml|txt|ui)$/;

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error(`unexpected argument ${a}\n${USAGE}`);
    const key = a.slice(2);
    if (key === 'help') out[key] = true;
    else out[key] = argv[(i += 1)];
  }
  return out;
}

/**
 * Every id a text cites, ranges ("ND-a … ND-b", "ND-a..ND-b", "ND-a–b") expanded. Returns
 * [{ id, line, nextFree }]; nextFree marks a line that speaks of the next free id, which names an id not
 * yet allocated on purpose.
 */
export function citedIds(text) {
  const found = [];
  const lines = text.split('\n');
  const range = /\bND-(\d+)\s*(?:…|\.\.\.?|–|—)\s*(?:ND-)?(\d+)\b/g;
  const single = /\bND-(\d+)\b/g;
  lines.forEach((line, i) => {
    const seen = new Set();
    for (const m of line.matchAll(range)) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      if (b > a && b - a < 200) for (let n = a; n <= b; n += 1) seen.add(n);
    }
    for (const m of line.matchAll(single)) seen.add(Number(m[1]));
    const nextFree = /next free id/i.test(line);
    for (const id of seen) found.push({ id, line: i + 1, nextFree });
  });
  return found;
}

/** The "Named-difference id table" section of a Markdown file: { allocated, retired } as sets of numbers. */
export function tableIds(tableText) {
  const start = tableText.search(/^## (?:\d+\. )?Named-difference id table/m);
  if (start < 0) throw new Error('the table file has no "Named-difference id table" section');
  const rest = tableText.slice(start);
  const end = rest.slice(1).search(/^## /m);
  const section = end < 0 ? rest : rest.slice(0, end + 1);
  const allocated = new Set();
  const retired = new Set();
  for (const line of section.split('\n')) {
    const row = line.match(/^\|\s*ND-(\d+)(?:\s*(?:…|\.\.\.?|–)\s*(?:ND-)?(\d+))?\s*\|(.*)$/);
    if (!row) continue;
    const a = Number(row[1]);
    const b = row[2] ? Number(row[2]) : a;
    const isRetired = /\*\*withdrawn\*\*|\*\(unused/.test(row[3]);
    for (let n = a; n <= b; n += 1) (isRetired ? retired : allocated).add(n);
  }
  if (allocated.size === 0) throw new Error('the id table holds no id rows');
  return { allocated, retired };
}

/** The ids the page publishes: headings "#... ND-n ... {#nd-n}". Returns { ids: Map<n, line>, problems }. */
export function pageIds(pageText) {
  const ids = new Map();
  const problems = [];
  pageText.split('\n').forEach((line, i) => {
    const anchor = line.match(/^#{2,6}\s.*\{#nd-(\d+)\}\s*$/);
    if (!anchor) return;
    const n = Number(anchor[1]);
    if (!new RegExp(`\\bND-${n}\\b`).test(line)) {
      problems.push(
        `page line ${i + 1}: anchor #nd-${n} under a heading that does not name ND-${n}`
      );
    }
    if (ids.has(n))
      problems.push(`page line ${i + 1}: ND-${n} published twice (also line ${ids.get(n)})`);
    else ids.set(n, i + 1);
  });
  return { ids, problems };
}

/**
 * The "differs from caQtDM" passages of a docs page that link to no id. A passage is a paragraph or a list
 * item; it differs when one of its sentences names caQtDM beside a contrast ("differ", "unlike", "instead",
 * "would", "only", "not", "nothing", "while caQtDM", "where caQtDM" other than "where caQtDM did/does").
 * A passage ending in ":" that introduces a list is covered when every item of that list links to an id.
 */
export function unlinkedPassages(docText) {
  const contrast =
    /\bdiffers?\b|\bunlike\b|\binstead\b|\bwould\b|\bonly\b|\bnot\b|n't\b|\bnothing\b|\bwhile caQtDM\b|\bwhere caQtDM\b(?!\s+(?:did|does)\b)/i;
  const linked = /named-differences\.md#nd-\d+/;
  const lines = docText.split('\n');
  const blocks = [];
  let cur = null;
  let inFence = false;
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      cur = null;
      return;
    }
    if (inFence) return;
    if (!line.trim() || /^\s*#/.test(line) || /^\s*\|/.test(line)) {
      cur = null;
      return;
    }
    const item = /^\s*(?:[-*+]|\d+\.)\s+/.test(line);
    if (item || !cur) {
      cur = { start: i + 1, text: line.trim(), item };
      blocks.push(cur);
    } else cur.text += ` ${line.trim()}`;
  });
  const out = [];
  blocks.forEach((b, k) => {
    if (linked.test(b.text)) return;
    const sentences = b.text.split(/(?<=[.:;!?])\s+/);
    if (!sentences.some((s) => /caQtDM/.test(s) && contrast.test(s))) return;
    if (!b.item && /:\s*$/.test(b.text)) {
      const list = [];
      for (let j = k + 1; j < blocks.length && blocks[j].item; j += 1) list.push(blocks[j]);
      if (list.length > 0 && list.every((it) => linked.test(it.text))) return;
    }
    out.push({ line: b.start, text: b.text.length > 120 ? `${b.text.slice(0, 117)}...` : b.text });
  });
  return out;
}

function walk(root, rel = '', acc = []) {
  const dir = join(root, rel);
  if (!existsSync(dir)) return acc;
  const st = statSync(dir);
  if (st.isFile()) {
    if (SCAN_EXT.test(dir)) acc.push(rel);
    return acc;
  }
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const childRel = rel ? join(rel, name) : name;
    const st2 = statSync(join(root, childRel), { throwIfNoEntry: false });
    if (!st2) continue;
    if (st2.isDirectory()) walk(root, childRel, acc);
    else if (SCAN_EXT.test(name)) acc.push(childRel);
  }
  return acc;
}

function main() {
  const opt = args(process.argv.slice(2));
  if (opt.help) {
    console.log(USAGE);
    return 0;
  }
  const table = opt.table ? resolve(opt.table) : null;
  const page = resolve(opt.page ?? join(REPO, 'docs', 'named-differences.md'));
  const converter = resolve(
    opt.converter ?? process.env.CONVERTER_REPO ?? join(dirname(REPO), 'pydm-converter-tool')
  );
  for (const [what, p] of [
    ...(table ? [['the id table (--table)', table]] : []),
    ['the page (--page)', page],
    ['the converter checkout (--converter)', converter],
  ]) {
    if (!existsSync(p)) {
      console.error(`check-nd-ids: ${what} not found: ${p}`);
      return 2;
    }
  }

  const problems = [];
  const pageText = readFileSync(page, 'utf8');
  const { ids: published, problems: pageProblems } = pageIds(pageText);
  problems.push(...pageProblems);
  const { allocated, retired } = table
    ? tableIds(readFileSync(table, 'utf8'))
    : { allocated: new Set(published.keys()), retired: new Set() };

  // 1. The page publishes exactly the allocated ids.
  for (const n of [...allocated].sort((a, b) => a - b)) {
    if (!published.has(n)) problems.push(`ND-${n} is allocated in the table but not on the page`);
  }
  for (const [n, line] of published) {
    if (!allocated.has(n)) {
      problems.push(
        `page line ${line}: ND-${n} is ${retired.has(n) ? 'withdrawn or unused' : 'not'} in the id table`
      );
    }
  }

  // 2. Every cited id exists on the page.
  const sources = [
    { label: 'converter', root: converter, parts: ['pydmconverter', 'tests', 'README.md'] },
    { label: 'runtime', root: REPO, parts: ['packages', 'apps', 'README.md', 'docs'] },
  ];
  const highest = Math.max(...allocated, ...retired);
  let files = 0;
  let citations = 0;
  for (const { label, root, parts } of sources) {
    for (const part of parts) {
      for (const rel of walk(root, part)) {
        const text = readFileSync(join(root, rel), 'utf8');
        files += 1;
        for (const { id, line, nextFree } of citedIds(text)) {
          citations += 1;
          if (published.has(id) || (nextFree && id > highest)) continue;
          if ((!table || retired.has(id)) && MAY_NAME_RETIRED.includes(rel)) continue;
          const why = retired.has(id)
            ? 'withdrawn or unused'
            : allocated.has(id)
              ? 'not on the page'
              : 'not published';
          problems.push(`${label} ${rel}:${line}: ND-${id} is ${why}`);
        }
      }
    }
  }

  // 3. Every "differs from caQtDM" passage in docs/ links to its id.
  const docsDir = join(REPO, 'docs');
  for (const rel of walk(docsDir).filter((r) => r.endsWith('.md'))) {
    if (resolve(docsDir, rel) === page) continue;
    for (const p of unlinkedPassages(readFileSync(join(docsDir, rel), 'utf8'))) {
      problems.push(`docs/${rel}:${p.line}: differs from caQtDM without an id link: "${p.text}"`);
    }
  }

  console.log(
    `check-nd-ids: ${allocated.size} allocated ids, ${published.size} on the page, ${citations} citations in ${files} files`
  );
  if (problems.length) {
    for (const p of problems) console.error(`  FAIL ${p}`);
    console.error(`check-nd-ids: ${problems.length} problem(s)`);
    return 1;
  }
  console.log('check-nd-ids: ok');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
