// The rendered check's inventory: every caqtdm-pages fixture, labelled as a
// caQtDM screen, a construct screen or the PyDM control screen, and every
// writer on it. A writer is a node the runtime's own `isWriter` accepts
// (loaded from packages/runtime/src/render/nodeWrites.ts through Vite,
// so the check never keeps a copy of the rule), plus every node holding the
// write channel of a caQtDM widget of a writing class (the converter's
// WRITING_CLASSES, read from its source) that `isWriter` does not accept: a
// caQtDM writer drawn read-only is listed, not silently skipped.
//
// Used by run.mjs; also runnable alone:
//   node rendered-check/inventory.mjs --out <file.json> [--caqtdm <dir>] [--converter <dir>]

import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { sendsToOf } from './pagePick.mjs';
import { matchUiWriters } from './uiWriterNodes.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const VIEWER = resolve(HERE, '..');
const REPO = resolve(VIEWER, '..', '..');
export const FIXTURES = join(VIEWER, 'e2e', 'fixtures', 'drafts', 'caqtdm-pages');
const NODE_WRITES = join(REPO, 'packages', 'runtime', 'src', 'render', 'nodeWrites.ts');
const PAGE_SELECTION = join(REPO, 'packages', 'widgets', 'src', 'shared', 'pageSelection.tsx');
const COLLECT_PVS = join(REPO, 'packages', 'runtime', 'src', 'render', 'collectPVs.ts');

/** The macros each screen is opened with. */
export const SCREEN_QUERY = {
  'Display/TST-CAQTDM-MAIN': '?DEVICE=GM84',
  CameraExpert: '?NAME=CAM',
  // These converter-made screens name their channels ${P}:*; channels.ts serves FX:*.
  'plots-axes': '?P=FX',
  'plots-trigger-erase': '?P=FX',
  'plots-trigger-erase-sub': '?P=FX',
  'tables-alarm': '?P=FX',
  'looks-slider-led-choice': '?P=FX',
  // tests.ui opens macrotest.ui with these (carelateddisplay "complex Macro test", args).
  macrotest: '?TEST=12345&TEST1=abcd',
  // As the browser spec caqtdm-status.e2e.ts opens it; channels.ts serves its SF:* table.
  'status-fidelity': '?P=SF',
  // tests.ui:2722-2725, its own label: "caQtDM -macro PV1=ACM:BPM1,...,PV5=ACM:BPM5 tests.ui".
  tests: '?PV1=ACM:BPM1&PV2=ACM:BPM2&PV3=ACM:BPM3&PV4=ACM:BPM4&PV5=ACM:BPM5',
  // Child screens, opened with the macros a parent in the fixture set gives them.
  // tests.ui:2340, the include's first item (tests w-100).
  object_quad: '?A=QUAD1',
  // tests.ui:2383, the include's second item (tests w-106).
  'test.prc': '?A=QUAD1',
  // bpminclude_child1.ui:27 PV=$(PV1), with PV1=ACM:BPM1 from tests w-862.
  bpmsingle: '?PV=ACM:BPM1',
  // tests w-862 (PV1=ACM:BPM1).
  bpminclude_child1: '?PV1=ACM:BPM1',
  // tests.ui:1275, the related display "popup.ui; DEVICE=ACM:COUNT:1".
  popup: '?DEVICE=ACM:COUNT:1',
  // Included by TST-CAQTDM-MAIN.ui:6299 and :7149 without macros, so MAIN's DEVICE
  // (TST-CAQTDM-MAIN.bat:10 "caQtDM -macro DEVICE=GM84").
  'Display/TST-CAQTDM-VI-INCL': '?DEVICE=GM84',
};

/**
 * The census names that may keep an unexpanded macro after SCREEN_QUERY: the
 * includes whose host leaves the macro unset in the original .ui, which on a
 * machine never connect (caQtDM monitors the literal name, caqtdm_lib.cpp:4667-4671).
 * tests /2:w-102 is A=$(QUAD) (tests.ui:2340) and /17:w-141 is PV=$(PV6)
 * (tests.ui:2687); the label's command line (tests.ui:2725) sets neither.
 */
export const CLASS_I_MACRO_NAMES = [
  ...[
    'STA:2',
    'SOLRB:1',
    'SOLRB:1.EGU',
    'IST:2',
    'IST:2.EGU',
    'IST:3',
    'IST:3.EGU',
    'COM:2',
    'SOL:1',
  ].map((rest) => `tests /2:w-102 \${QUAD}:${rest}`),
  'tests /17:w-141 ${PV6}',
].sort();

const MACRO_IN_NAME = /\$\{[^}]*\}|\$\([^)]*\)/;

/**
 * Each channel name of `nodes` (expandScreen's, under the screen's macros)
 * that still holds a macro, as `<screen> <instance or ''> <name>`, sorted, once.
 */
export function unexpandedMacroNames(screen, nodes, nodeChannels) {
  const out = new Set();
  for (const n of nodes)
    for (const raw of [...nodeChannels(n.type, n.props), ...(n.ruleChannels ?? [])]) {
      const name = String(raw).trim();
      if (MACRO_IN_NAME.test(name)) out.add(`${screen} ${n.instance || "''"} ${name}`);
    }
  return [...out].sort();
}

/** Throws unless `found` is exactly `allowed`, naming every extra and missing name. */
export function checkMacroCensus(found, allowed = CLASS_I_MACRO_NAMES) {
  const extra = found.filter((n) => !allowed.includes(n));
  const missing = allowed.filter((n) => !found.includes(n));
  if (extra.length || missing.length)
    throw new Error(
      `macro census: names with an unexpanded macro differ from the allowed set.` +
        (extra.length ? `\n  not allowed: ${extra.join(' | ')}` : '') +
        (missing.length ? `\n  allowed, not found: ${missing.join(' | ')}` : '')
    );
}

/** How deep includes are followed (recursive_bad.ui includes itself). */
const INCLUDE_DEPTH = 6;

/** A served channel: not a soft, formula or calc channel. */
const served = (c) => c !== '' && !/^(loc|formula|calc):\/\//.test(c);

/**
 * The screens a screen embeds (embedded-display `file`, relative to the
 * including file), followed to INCLUDE_DEPTH with each include's macros over
 * its parent's: every strip chart's served trace channels, and every include
 * file the fixtures do not hold.
 */
export function includeWalk(root, rel, macros, fixturesDir = FIXTURES) {
  const strips = { count: 0, channels: new Set() };
  const enums = new Set();
  const missing = new Set();
  const visit = (node, fileRel, scope, depth) => {
    for (const { node: n } of nodesOf(node)) {
      if (n.type === 'strip-chart') {
        strips.count += 1;
        for (const c of channelsOf(n.props ?? {}, scope)) if (served(c)) strips.channels.add(c);
      }
      if (drawsFromEnum(n) && served(expand(n.props.pv.trim(), scope)))
        enums.add(expand(n.props.pv.trim(), scope));
      if (n.type !== 'embedded-display' || typeof n.props?.file !== 'string') continue;
      const file = expand(n.props.file, scope);
      const childRel = join(dirname(fileRel), file);
      const path = join(fixturesDir, childRel);
      if (!existsSync(path)) {
        missing.add(childRel);
        continue;
      }
      if (depth >= INCLUDE_DEPTH) continue;
      const own = {};
      for (const [k, v] of Object.entries(n.props.macros ?? {})) own[k] = expand(String(v), scope);
      const child = JSON.parse(readFileSync(path, 'utf8'));
      visit(child.root, childRel, { ...macrosOf(child, ''), ...scope, ...own }, depth + 1);
    }
  };
  visit(root, rel, macros, 0);
  return {
    strips: strips.count,
    stripChannels: [...strips.channels].sort(),
    missing: [...missing].sort(),
    enumChannels: [...enums].sort(),
  };
}

/**
 * Whether node `n` draws its items only from its channel's enum strings: a radio group
 * or choice (caChoice) unless it states its own items, and an enum drop-down (caMenu).
 */
function drawsFromEnum(n) {
  if (typeof n.props?.pv !== 'string' || n.props.pv.trim() === '') return false;
  if (n.type === 'pv-enum-combobox') return true;
  return n.type === 'pv-radio-group' && n.props.itemsFromPV !== false;
}

/** IR types a caQtDM writing class lowers to besides the converter's writer types. */
const OWN_TYPES = new Set(['live-image', 'unknown-widget']);

/** The screen converted from PyDM, kept in the folder as the control. */
const PYDM_CONTROL = 'pydm-tooltip';

function walkFiles(dir, suffix, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walkFiles(path, suffix, out);
    else if (name.endsWith(suffix)) out.push(path);
  }
  return out;
}

/** Every node of a screen with the tab path that shows it: [[tabsId, page], ...]. */
export function nodesOf(root) {
  const out = [];
  const visit = (node, path) => {
    out.push({ node, path });
    const tabs = node.type === 'tabs';
    (node.children ?? []).forEach((child, i) =>
      visit(child, tabs ? [...path, [node.id, i]] : path)
    );
  };
  visit(root, []);
  return out;
}

/** `text` with $(X) and ${X} replaced from `macros` (unknown names stay). */
export function expand(text, macros) {
  return text.replace(/\$\(([^)]+)\)|\$\{([^}]+)\}/g, (whole, a, b) => {
    const name = a ?? b;
    return Object.hasOwn(macros, name) ? String(macros[name]) : whole;
  });
}

/** The screen's macro defaults, then the query's values. */
export function macrosOf(screen, query) {
  const macros = {};
  const declared = screen.macros;
  if (Array.isArray(declared)) {
    for (const m of declared)
      if (m && typeof m.name === 'string') macros[m.name] = m.default ?? m.value ?? '';
  } else if (declared && typeof declared === 'object') {
    for (const [k, v] of Object.entries(declared))
      macros[k] = typeof v === 'object' && v ? (v.default ?? '') : v;
  }
  for (const [k, v] of new URLSearchParams(query ?? '')) macros[k] = v;
  return macros;
}

const CHANNEL_KEY = /^(pv|pvs|channel|channels|.*Channel|.*Channels|.*Pv|.*Pvs)$/;

/** The channel names a node's props state (keys named like a channel), macros expanded. */
export function channelsOf(props, macros) {
  const out = new Set();
  const add = (v) => {
    if (typeof v === 'string' && v.trim() !== '') out.add(expand(v.trim(), macros));
  };
  const visit = (value, key) => {
    if (typeof value === 'string') {
      if (key !== undefined && CHANNEL_KEY.test(key)) add(value);
    } else if (Array.isArray(value)) {
      for (const v of value) visit(v, key);
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) visit(v, k);
    }
  };
  visit(props, undefined);
  return [...out];
}

/**
 * The channels a writer's gesture writes: a camera image's region list (it
 * only reads its picture and size channels), else every channel it holds.
 */
export function writeChannelsOf(type, props, macros) {
  if (type === 'live-image')
    return channelsOf({ roiWriteChannels: props.roiWriteChannels }, macros);
  return channelsOf(props, macros);
}

/** The converter's writer sets, read from its source (never copied here). */
export function converterWriterSets(converterDir) {
  const read = (rel, name) => {
    const path = join(converterDir, rel);
    if (!existsSync(path)) return { path, names: null };
    const text = readFileSync(path, 'utf8');
    const at = text.indexOf(name);
    if (at < 0) return { path, names: null };
    const open = text.indexOf('{', at);
    const close = text.indexOf('}', open);
    const names = [...text.slice(open, close).matchAll(/"([A-Za-z0-9_-]+)"/g)].map((m) => m[1]);
    return { path, names };
  };
  return {
    writerTypes: read('pydmconverter/caqtdm/ir_adapter.py', '_WRITER_TYPES'),
    writingClasses: read('pydmconverter/caqtdm/classes.py', 'WRITING_CLASSES:'),
  };
}

/** Every .ui of the caQtDM tree by basename (walked once). */
function uiIndex(caqtdmDir) {
  const index = new Map();
  for (const path of walkFiles(caqtdmDir, '.ui')) {
    const name = basename(path);
    if (!index.has(name)) index.set(name, []);
    index.get(name).push(path);
  }
  return index;
}

/**
 * The .ui a fixture was converted from, if the caQtDM tree has it, and how it was
 * found: at the fixture's own path under caQtDM_Tests ('path'), or as the one .ui
 * of that basename anywhere in the tree ('basename'). An ambiguous basename finds none.
 */
function findUi(caqtdmDir, index, fixtureRel, sourceFile) {
  if (!sourceFile) return null;
  const direct = join(caqtdmDir, 'caQtDM_Tests', dirname(fixtureRel), sourceFile);
  if (existsSync(direct)) return { path: direct, labelSource: 'path' };
  const hits = index.get(sourceFile) ?? [];
  return hits.length === 1 ? { path: hits[0], labelSource: 'basename' } : null;
}

function unescapeXml(text) {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/**
 * The names a caQtDM channel can carry in the IR: as written, without its JSON
 * channel options (`NAME.{...}`), without the `epics3://` plugin prefix, with
 * `epics4://` as `pva://`, and a soft channel as `loc://NAME`.
 */
export function irNamesFor(channel) {
  const bare = channel.replace(/\.?\{.*\}$/, '');
  const names = new Set([channel, bare]);
  for (const n of [...names]) {
    if (n.startsWith('epics3://')) names.add(n.slice('epics3://'.length));
    if (n.startsWith('epics4://')) names.add(`pva://${n.slice('epics4://'.length)}`);
  }
  for (const n of [...names]) if (!n.includes('://')) names.add(`loc://${n}`);
  return [...names];
}

/** The caCamera ROI write types that write (caqtdm_lib.cpp:11129-11182; `none` writes nothing). */
const CAMERA_WRITE_TYPES = new Set([
  'xy_only',
  'xy1_xy2',
  'xyUpleft_xyLowright',
  'xycenter_width_height',
]);

/**
 * Widgets of a writing class in a .ui, each with the channels its source
 * names (`channels`) and what caQtDM writes from it (`caqtdm`: the channels it
 * writes, and why it writes none where it does not).
 */
export function uiWriters(uiText, writingClasses) {
  const out = [];
  const re = /<widget class="(\w+)" name="([^"]+)">([\s\S]*?)(?=<widget |<\/widget>)/g;
  for (const m of uiText.matchAll(re)) {
    const [, cls, name, body] = m;
    if (!writingClasses.includes(cls)) continue;
    const prop = (p) => {
      const hit = body.match(
        new RegExp(`<property name="${p}"[^>]*>\\s*<string[^>]*>([^<]*)</string>`)
      );
      return hit ? hit[1].trim() : '';
    };
    const raw = unescapeXml(cls === 'caCamera' ? prop('ROI_writeChannels') : prop('channel'));
    const named = raw
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    // A caCamera writes its ROI on a drag only in full view (cacamera.cpp:454), with a
    // write type, to a list of exactly as many entries as the type writes: two for
    // xy_only, four for the others (caqtdm_lib.cpp:11129-11190), counted after set-up
    // (lib:1957-1983, 2004). The row stays either way: it is the expectation that differs.
    if (cls === 'caCamera') {
      const simple = /<property name="simpleZoomedView"[^>]*>\s*<bool>true<\/bool>/.test(body);
      const type =
        body.match(/<property name="ROI_writeType"[^>]*>\s*<enum>(?:\w+::)*(\w+)<\/enum>/)?.[1] ??
        'none';
      const count = type === 'xy_only' ? 2 : 4;
      // Set-up cuts a list of four or more whose first four are not blank to those four.
      const parts = raw.split(';');
      const cut = parts.length >= 4 && parts.slice(0, 4).every((p) => p.trim() !== '');
      const list = cut ? parts.slice(0, 4) : parts;
      const why = simple
        ? 'simple view: the camera takes no mouse (cacamera.cpp:454)'
        : !CAMERA_WRITE_TYPES.has(type)
          ? 'no ROI write type'
          : list.length !== count
            ? `${type} writes a list of ${count} entries; set-up leaves ${list.length} (caqtdm_lib.cpp:1962-1983, 2005, 11186-11190)`
            : null;
      const written = why === null ? list.map((s) => s.trim()).filter(Boolean) : [];
      out.push({ class: cls, name, channels: named, caqtdm: { written, why } });
      continue;
    }
    // A JSON channel option holds no `;`.
    out.push({ class: cls, name, channels: named, caqtdm: { written: named, why: null } });
  }
  return out;
}

/**
 * Whether the node is a readout in the IR: a camera image the converter
 * carried without its write channels, so it draws no control.
 */
export function irReadout(node) {
  const roi = node.props?.roiWriteChannels;
  return node.type === 'live-image' && !(Array.isArray(roi) && roi.length > 0);
}

/** How a write by this node shows (the task's "what counts as a write"). */
function writeKind(node, channels) {
  if (node.type === 'macro-chooser') return 'macro-reload';
  if (channels.length === 0) return 'no-channel';
  if (channels.every((c) => c.startsWith('loc://'))) return 'local';
  return 'put';
}

/** A screen's id from its root-relative ref (`Display/X.screen.json` -> `Display/X`). */
const screenIdOf = (ref) => ref.replace(/\.screen\.json$/, '');

/**
 * The (as written, as substituted) pairs of every channel a node's props
 * state: `channelsOf` over the authored props and the runtime's substituted
 * props in step, so a write channel named under one set of macros is found
 * under another.
 */
function channelPairs(written, substituted) {
  const out = [];
  const visit = (a, b, key) => {
    if (typeof a === 'string') {
      if (key !== undefined && CHANNEL_KEY.test(key) && a.trim() !== '' && typeof b === 'string')
        out.push([a.trim(), b.trim()]);
    } else if (Array.isArray(a)) {
      a.forEach((v, i) => visit(v, Array.isArray(b) ? b[i] : undefined, key));
    } else if (a && typeof a === 'object') {
      for (const [k, v] of Object.entries(a))
        visit(v, b && typeof b === 'object' ? b[k] : undefined, k);
    }
  };
  visit(written, substituted, undefined);
  return out;
}

/**
 * The writers inside a screen's embedded screens: one row per writer per
 * screen instance, as the runtime mounts it (`expandScreen`, loaded from the
 * runtime, so the instance key is the renderer's own `data-instance` and the
 * channels are the ones that instance's macros give, an unset macro left as
 * the runtime leaves it). A writer is a node `isWriter` accepts under the
 * instance's props, or a node the included screen's own census row holds as
 * a caQtDM writer drawn read-only (its write channels are the ones that row
 * writes, named under the instance's macros). `path` opens the host's pages
 * to the embed, then the instance's: a step inside an instance carries the
 * instance key as its third element.
 */
/**
 * The values a node states it writes on a press (`pressValue`, `releaseValue`),
 * as text, under `macros` (none for props expandScreen already expanded).
 */
export function statedOf(props, macros = {}) {
  return ['pressValue', 'releaseValue']
    .map((k) => props?.[k])
    .filter((v) => typeof v === 'string' || typeof v === 'number')
    .map((v) => expand(String(v), macros).trim())
    .filter((v) => v !== '');
}

/** Node `id` and its ancestors in `root`'s document, nearest first (`[id]` when absent). */
function ancestryIn(root, id) {
  const found = [];
  const walk = (node, chain) => {
    if (node.id === id) found.push(...chain);
    for (const child of node.children ?? []) walk(child, [child.id, ...chain]);
  };
  walk(root, [root.id]);
  return found.length ? found : [id];
}

/**
 * What a host writer row (instance '') carries from its own node: the values it
 * states it writes, under the screen's macros, and its ancestry (`[instance, id]`
 * up to the root), the same fields an instance row carries (instanceWriterRows).
 */
export function hostWriterFacts(root, id, macros) {
  const node = nodesOf(root).find(({ node: n }) => n.id === id)?.node;
  return {
    stated: statedOf(node?.props, macros),
    ancestry: ancestryIn(root, id).map((at) => ['', at]),
  };
}

export async function instanceWriterRows({
  screen,
  label,
  json,
  rel,
  macros,
  resolveScreen,
  expandScreen,
  isWriter,
  pageSendOf,
  standaloneRow,
  standaloneMacros,
}) {
  const docs = new Map();
  const { nodes } = await expandScreen(json, {
    macros,
    displayId: 'inventory',
    screenPath: rel,
    resolveScreen: async (ref) => {
      const doc = await resolveScreen(ref);
      docs.set(ref, doc);
      return doc;
    },
  });
  const refOf = new Map(nodes.map((n) => [n.instance, n.screenRef]));
  const docOf = (instance) => (instance === '' ? json : docs.get(refOf.get(instance)));
  const stepsTo = (doc, id, instance) =>
    (nodesOf(doc.root).find(({ node }) => node.id === id)?.path ?? []).map((step) =>
      instance === '' ? step : [...step, instance]
    );
  const pathTo = (instance) => {
    if (instance === '') return [];
    const cut = instance.lastIndexOf('/');
    const parent = instance.slice(0, cut);
    const embedId = instance.slice(instance.indexOf(':', cut) + 1);
    return [...pathTo(parent), ...stepsTo(docOf(parent), embedId, parent)];
  };
  // The node, its ancestors in its instance's document, then the embed that
  // loads the instance and its ancestors in the parent's, up to the host root.
  const ancestry = (instance, id) => {
    const own = ancestryIn(docOf(instance).root, id).map((at) => [instance, at]);
    if (instance === '') return own;
    const cut = instance.lastIndexOf('/');
    return [
      ...own,
      ...ancestry(instance.slice(0, cut), instance.slice(instance.indexOf(':', cut) + 1)),
    ];
  };
  const rows = [];
  for (const n of nodes) {
    if (n.instance === '') continue;
    const included = screenIdOf(n.screenRef);
    const own = standaloneRow(included, n.nodeId);
    const accepted = isWriter(n.type, n.props);
    if (!accepted && own?.source !== 'caqtdm-class') continue;
    const channels = channelsOf(n.props, {});
    const row = {
      screen,
      label,
      instance: n.instance,
      included,
      node: n.nodeId,
      type: n.type,
      path: [...pathTo(n.instance), ...stepsTo(docOf(n.instance), n.nodeId, n.instance)],
      channels,
      // The check reads these for an instance row: the host document holds other nodes by its ids.
      stated: statedOf(n.props),
      ancestry: ancestry(n.instance, n.nodeId),
    };
    if (accepted) {
      const writeChannels = writeChannelsOf(n.type, n.props, {});
      const page = pageSendOf(n.props);
      rows.push({
        ...row,
        writeChannels,
        source: 'isWriter',
        irReadout: irReadout(n),
        write: page ? 'page-change' : writeKind(n, writeChannels),
        sendsTo: page ? sendsToOf(docOf(n.instance).root, page) : null,
      });
      continue;
    }
    const written = nodesOf(docOf(n.instance).root).find(({ node }) => node.id === n.nodeId)?.node;
    const sm = standaloneMacros(included);
    const held = [
      ...new Set(
        channelPairs(written?.props ?? {}, n.props)
          .filter(([w]) => own.writeChannels.includes(expand(w, sm)))
          .map(([, s]) => s)
      ),
    ];
    rows.push({
      ...row,
      writeChannels: held,
      source: 'caqtdm-class',
      caqtdmClass: own.caqtdmClass,
      caqtdmName: own.caqtdmName,
      caqtdmWhy: own.caqtdmWhy,
      irReadout: irReadout(n),
      write: writeKind(n, held),
    });
  }
  return rows;
}

export async function buildInventory({ caqtdmDir, converterDir, fixturesDir = FIXTURES }) {
  const server = await createServer({
    root: VIEWER,
    configFile: join(VIEWER, 'vite.config.ts'),
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true, include: [] },
    ssr: {
      noExternal: [/^@slaclab\//, /^@carbon\//],
      resolve: { conditions: ['canopy-source', 'module', 'node', 'import', 'default'] },
    },
  });
  let isWriter;
  let pageSendOf;
  let expandScreen;
  let nodeChannels;
  try {
    ({ isWriter } = await server.ssrLoadModule(NODE_WRITES));
    ({ pageSendOf } = await server.ssrLoadModule(PAGE_SELECTION));
    ({ expandScreen, nodeChannels } = await server.ssrLoadModule(COLLECT_PVS));
  } finally {
    await server.close();
  }
  if (typeof isWriter !== 'function') throw new Error('nodeWrites.ts does not export isWriter');
  if (typeof pageSendOf !== 'function')
    throw new Error('pageSelection.tsx does not export pageSendOf');
  if (typeof expandScreen !== 'function')
    throw new Error('collectPVs.ts does not export expandScreen');
  if (typeof nodeChannels !== 'function')
    throw new Error('collectPVs.ts does not export nodeChannels');

  // Both cross-check inputs are required: without them the run would label every
  // caQtDM screen a construct and list no caQtDM writer drawn read-only, silently.
  if (!existsSync(caqtdmDir))
    throw new Error(`caQtDM source tree not found at ${caqtdmDir}: pass --caqtdm <dir>`);
  const sets = converterWriterSets(converterDir);
  for (const [name, set] of Object.entries(sets))
    if (set.names === null || set.names.length === 0)
      throw new Error(
        `converter ${name} not readable from ${set.path}: pass --converter <converter checkout>`
      );
  const writingClasses = sets.writingClasses.names;
  const writerTypes = sets.writerTypes.names;
  const uis = uiIndex(caqtdmDir);

  const screens = [];
  const writers = [];
  const readOnlyCaqtdmWriters = [];
  const jsons = new Map();
  for (const file of walkFiles(fixturesDir, '.screen.json').sort()) {
    const rel = relative(fixturesDir, file);
    const id = rel.replace(/\.screen\.json$/, '');
    const json = JSON.parse(readFileSync(file, 'utf8'));
    jsons.set(id, { json, rel });
    const source = json.metadata?.source ?? {};
    const query = SCREEN_QUERY[id] ?? '';
    const macros = macrosOf(json, query);
    let label;
    let found = null;
    if (id === PYDM_CONTROL) label = 'pydm-control';
    else {
      found = findUi(caqtdmDir, uis, rel, source.sourceFile);
      label = found ? 'caqtdm' : 'construct';
    }
    const ui = found?.path ?? null;
    const all = nodesOf(json.root);
    const tabsNodes = all
      .filter(({ node }) => node.type === 'tabs')
      .map(({ node, path }) => {
        const pc = node.props?.pageChannel;
        return {
          id: node.id,
          path,
          pages: (node.children ?? []).map(
            (c) => (c.children ?? []).length > 0 || c.type !== 'qwidget-container'
          ),
          // The node each page is, so the check can tell which page is shown.
          pageIds: (node.children ?? []).map((c) => c.id),
          // A page channel switches the pages (a stack with no tab bar has nothing to click).
          pageChannel:
            pc && typeof pc.channel === 'string' && pc.channel.trim() !== ''
              ? {
                  channel: expand(pc.channel.trim(), macros),
                  trigger: pc.trigger ?? 'change',
                  initialValue: typeof pc.initialValue === 'number' ? pc.initialValue : 0,
                }
              : null,
        };
      });
    const walked = includeWalk(json.root, rel, macros, fixturesDir);
    screens.push({
      id,
      file: rel,
      label,
      labelSource: id === PYDM_CONTROL ? 'pydm-control' : (found?.labelSource ?? 'no-ui'),
      ui: ui ? relative(caqtdmDir, ui) : null,
      sourceFile: source.sourceFile ?? null,
      query,
      colorMode: json.metadata?.colorMode ?? null,
      nodes: all.length,
      tabs: tabsNodes,
      // Every served channel the screen names (props and rules, macros expanded): the
      // disconnected pass serves each of them lost.
      channels: [
        ...new Set(
          all.flatMap(({ node }) => [
            ...channelsOf(node.props ?? {}, macros),
            ...(node.rules ?? []).flatMap((r) =>
              (r.pvs ?? []).map((p) => (typeof p?.name === 'string' ? expand(p.name, macros) : ''))
            ),
          ])
        ),
      ]
        .filter(served)
        .sort(),
      // Strip charts on the screen and in its includes: the views pass lets their time run.
      strips: walked.strips,
      stripChannels: walked.stripChannels,
      // Include files the fixture folder does not hold (the viewer draws a load error there).
      missingIncludes: walked.missing,
      // Channels behind widgets that draw only from enum strings, here and in includes:
      // every pass serves them as enums (check.rc.ts ENUM_SERVED).
      enumChannels: walked.enumChannels,
      waterfalls: all
        .filter(({ node }) => node.type === 'waterfall-plot')
        .map(({ node, path }) => ({
          id: node.id,
          path,
          channels: channelsOf(node.props ?? {}, macros),
        })),
    });

    const accepted = new Set();
    for (const { node, path } of all) {
      const props = node.props ?? {};
      if (!isWriter(node.type, props)) continue;
      accepted.add(node.id);
      const channels = channelsOf(props, macros);
      const writeChannels = writeChannelsOf(node.type, props, macros);
      const page = pageSendOf(props);
      writers.push({
        screen: id,
        label,
        instance: '',
        node: node.id,
        type: node.type,
        path,
        channels,
        writeChannels,
        source: 'isWriter',
        irReadout: irReadout(node),
        write: page ? 'page-change' : writeKind(node, writeChannels),
        sendsTo: page ? sendsToOf(json.root, page) : null,
        ...hostWriterFacts(json.root, node.id, macros),
      });
    }

    if (ui && writingClasses.length > 0) {
      const byChannel = new Map();
      for (const { node, path } of all) {
        for (const ch of channelsOf(node.props ?? {}, macros)) {
          if (!byChannel.has(ch)) byChannel.set(ch, []);
          byChannel.get(ch).push({ node, path });
        }
      }
      const uiW = uiWriters(readFileSync(ui, 'utf8'), writingClasses)
        .map((w) => ({ ...w, channels: w.channels.map((c) => expand(c, macros)) }))
        .filter((w) => w.channels.length > 0) // writes nothing in caQtDM either
        .map((w) => ({
          ...w,
          // The IR names the write channels carry on this screen (e.g. `mywave` ->
          // `loc://mywave`): the write is judged on these, never on the raw .ui names.
          writeChannels: [
            ...new Set(w.channels.flatMap((c) => irNamesFor(c).filter((n) => byChannel.has(n)))),
          ],
        }));
      const holdersOf = (chs) => [...new Set(chs.flatMap((n) => byChannel.get(n)))];
      // Each widget is matched to a node of its own, so a writer beside it on the
      // same channel never covers it (uiWriterNodes.mjs).
      const matched = matchUiWriters(
        uiW,
        holdersOf,
        accepted,
        (node) => writerTypes.includes(node.type) || OWN_TYPES.has(node.type)
      );
      for (const [i, w] of uiW.entries()) {
        const { channels, writeChannels } = w;
        const holders = holdersOf(writeChannels);
        if (matched[i].covered) continue;
        const entry = {
          screen: id,
          class: w.class,
          name: w.name,
          channels,
          writeChannels,
          nodes: [...new Set(holders.map(({ node }) => node.id))],
          types: [...new Set(holders.map(({ node }) => node.type))],
        };
        readOnlyCaqtdmWriters.push(entry);
        // The node the widget became (matchUiWriters): one of a writer type, or of a
        // type with no reader role of its own (unknown-widget); a label showing the
        // same channel is another widget and is left out when such a node exists.
        for (const { node, path } of matched[i].nodes) {
          if (writers.some((x) => x.screen === id && x.node === node.id)) continue;
          const nodeChannels = channelsOf(node.props ?? {}, macros);
          const held = writeChannels.filter((n) => nodeChannels.includes(n));
          writers.push({
            screen: id,
            label,
            instance: '',
            node: node.id,
            type: node.type,
            path,
            channels: nodeChannels,
            writeChannels: held,
            source: 'caqtdm-class',
            caqtdmClass: w.class,
            caqtdmName: w.name,
            // What caQtDM writes from it: none, with why, makes this an exception row.
            caqtdmWhy: w.caqtdm.why,
            irReadout: irReadout(node),
            write: writeKind(node, held),
            ...hostWriterFacts(json.root, node.id, macros),
          });
        }
      }
    }
  }

  // Writers inside embedded screens: one row per screen instance, on the channels
  // that instance's macros give (instanceWriterRows). The included screen's own
  // rows stay: they are its only audit with its own macros.
  const hostRows = writers.slice();
  const ownRow = (included, node) =>
    hostRows.find((w) => w.screen === included && w.node === node) ?? null;
  for (const { id, label } of screens) {
    const { json, rel } = jsons.get(id);
    writers.push(
      ...(await instanceWriterRows({
        screen: id,
        label,
        json,
        rel,
        macros: Object.fromEntries(new URLSearchParams(SCREEN_QUERY[id] ?? '')),
        resolveScreen: async (ref) => JSON.parse(readFileSync(join(fixturesDir, ref), 'utf8')),
        expandScreen,
        isWriter,
        pageSendOf,
        standaloneRow: ownRow,
        standaloneMacros: (included) =>
          jsons.has(included)
            ? macrosOf(jsons.get(included).json, SCREEN_QUERY[included] ?? '')
            : {},
      }))
    );
  }

  // Names that keep a macro after SCREEN_QUERY: exactly the allowed ones.
  const macroNames = [];
  // Every node as the runtime mounts it, embedded instances by their key, each with
  // its parent: the node that holds it, or for an instance's top node the host node
  // that embeds it (nodeCoverage.mjs). A node the IR marks visible false is never
  // mounted, nor is anything it holds: those are `unmounted`, outside the census.
  const nodes = [];
  const unmounted = [];
  for (const { id } of screens) {
    const { json, rel } = jsons.get(id);
    const docs = new Map();
    const { nodes: expanded } = await expandScreen(json, {
      macros: Object.fromEntries(new URLSearchParams(SCREEN_QUERY[id] ?? '')),
      displayId: 'inventory',
      screenPath: rel,
      resolveScreen: async (ref) => {
        const doc = JSON.parse(readFileSync(join(fixturesDir, ref), 'utf8'));
        docs.set(ref, doc);
        return doc;
      },
    });
    macroNames.push(...unexpandedMacroNames(id, expanded, nodeChannels));
    const parents = new Map();
    const parentsIn = (doc) => {
      if (!parents.has(doc)) {
        const map = new Map();
        const visit = (node, parent) => {
          map.set(node.id, parent);
          for (const child of node.children ?? []) visit(child, node.id);
        };
        visit(doc.root, null);
        parents.set(doc, map);
      }
      return parents.get(doc);
    };
    const mounted = new Map();
    for (const n of expanded) {
      const doc = n.instance === '' ? json : docs.get(n.screenRef);
      const inDoc = parentsIn(doc).get(n.nodeId);
      let parent = null;
      if (inDoc) parent = { instance: n.instance, node: inDoc };
      else if (n.instance !== '') {
        const cut = n.instance.lastIndexOf('/');
        parent = {
          instance: n.instance.slice(0, cut),
          node: n.instance.slice(n.instance.indexOf(':', cut) + 1),
        };
      }
      nodes.push({ screen: id, instance: n.instance, node: n.nodeId, type: n.type, parent });
      if (!mounted.has(n.instance)) mounted.set(n.instance, { doc, ids: new Set() });
      mounted.get(n.instance).ids.add(n.nodeId);
    }
    for (const [instance, { doc, ids }] of mounted)
      for (const { node } of nodesOf(doc.root))
        if (!ids.has(node.id))
          unmounted.push({ screen: id, instance, node: node.id, type: node.type });
  }
  checkMacroCensus(macroNames.sort());

  const types = [...new Set(writers.map((w) => w.type))].sort();
  return {
    converter: {
      writerTypes: sets.writerTypes,
      writingClasses: sets.writingClasses,
      // IR types the runtime treats as writers that the converter does not list, and back.
      runtimeOnlyTypes: sets.writerTypes.names
        ? types.filter((t) => !sets.writerTypes.names.includes(t))
        : null,
      converterOnlyTypes: sets.writerTypes.names
        ? sets.writerTypes.names.filter((t) => !types.includes(t))
        : null,
    },
    screens,
    writers,
    readOnlyCaqtdmWriters,
    macroNames,
    nodes,
    unmounted,
  };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const arg = (name, fallback) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : fallback;
  };
  const inv = await buildInventory({
    caqtdmDir: resolve(arg('--caqtdm', process.env.CAQTDM_REPO ?? '')),
    converterDir: resolve(arg('--converter', process.env.CONVERTER_REPO ?? '')),
  });
  const out = arg('--out', null);
  const text = JSON.stringify(inv, null, 1);
  if (out) writeFileSync(out, text);
  else process.stdout.write(text);
}
