// Validation for a query a tool page reports back to the workspace
// (`canopy:trace-query`). This is a shape check, not the grammar parser —
// that lives in react-trace (src/embed/query.ts). A Trace query is accepted
// when it fits the 4 KB limit, every `&`-separated key and value survives
// decodeURIComponent, and at least one key is `pv` or `range`. The
// correlation page's check (tools.ts) is the first two only.
//
// readTraceQuery reads what the viewer counts and checks in a Trace query: the
// channels and ranges of every plot, and the inputs of the formula curves. The
// plots after the first and all formula curves are in the JSON of `plots`:
//   {"v":1,"plots":[{range,from,to,pvs,plot}],"formulas":[{plot,expression,inputs}]}
// withLaterPlotChannels writes there too, for the plot in front.

import { isTraceQuery } from '../config.js';

function decodes(part: string): boolean {
  try {
    decodeURIComponent(part);
    return true;
  } catch {
    return false;
  }
}

/** The `&`-separated keys of `query`, or null when one key or value does not decode. */
function decodedKeys(query: string): string[] | null {
  if (query === '') return [];
  const keys: string[] = [];
  for (const pair of query.split('&')) {
    const eq = pair.indexOf('=');
    const key = eq === -1 ? pair : pair.slice(0, eq);
    const val = eq === -1 ? '' : pair.slice(eq + 1);
    if (!decodes(key) || !decodes(val)) return null;
    keys.push(decodeURIComponent(key));
  }
  return keys;
}

/** True when every key and value of `query` survives decodeURIComponent. */
export function isDecodableQuery(query: string): boolean {
  return decodedKeys(query) !== null;
}

/** True for a string the workspace may store as a Trace tab's query. */
export function isValidTraceQuery(value: unknown): value is string {
  if (!isTraceQuery(value)) return false;
  const keys = decodedKeys(value);
  return keys !== null && keys.some((name) => name === 'pv' || name === 'range');
}

/** One plot of a Trace query, as the query states it. */
export interface TraceQueryPlot {
  /** Its channels, in order; blank names left out. */
  pvs: string[];
  /** Null when the query states none (Trace's default); '' for one that is no text. */
  range: string | null;
  /** The ends of a custom range; '' when not stated. */
  from: string;
  to: string;
  /** Whether it carries axis and display settings. */
  settings: boolean;
}

export interface TraceQueryContent {
  /** The first plot, then the ones in `plots`. */
  plots: TraceQueryPlot[];
  /** The formula curves Trace draws on them, with the PVs of their inputs. */
  formulas: { inputs: string[] }[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * True for a formula Trace keeps: with an expression, and on one of the query's
 * `plotCount` plots; without a `plot` it is on the first.
 */
function isKeptFormula(
  { expression, plot = 0 }: Record<string, unknown>,
  plotCount: number
): boolean {
  return (
    typeof expression === 'string' &&
    typeof plot === 'number' &&
    Number.isInteger(plot) &&
    plot >= 0 &&
    plot < plotCount
  );
}

/** The PVs of a formula's inputs; none when one of them is no text, as Trace reads them. */
function inputNames(inputs: unknown): string[] {
  const values = isRecord(inputs) ? Object.values(inputs) : [];
  return values.every((pv) => typeof pv === 'string') ? pvNames(values) : [];
}

function pvNames(values: readonly unknown[]): string[] {
  return values.filter((v): v is string => typeof v === 'string' && v.trim() !== '');
}

/** The lists in the value of `plots`; empty for a value Trace does not read. */
function readPlotsValue(json: string | null): { plots: unknown[]; formulas: unknown[] } {
  let value: unknown;
  try {
    value = JSON.parse(json ?? '');
  } catch {
    value = undefined;
  }
  const lists = isRecord(value) && value.v === 1 ? value : {};
  return {
    plots: Array.isArray(lists.plots) ? lists.plots : [],
    formulas: Array.isArray(lists.formulas) ? lists.formulas : [],
  };
}

/** The plots and formula curves of a Trace query. */
export function readTraceQuery(query: string): TraceQueryContent {
  const params = new URLSearchParams(query);
  const { plots, formulas } = readPlotsValue(params.get('plots'));
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  return {
    plots: [
      {
        pvs: pvNames(params.getAll('pv')),
        range: params.get('range'),
        from: params.get('from') ?? '',
        to: params.get('to') ?? '',
        settings: params.has('plot'),
      },
      ...plots.map((value) => {
        const entry = isRecord(value) ? value : {};
        return {
          pvs: pvNames(Array.isArray(entry.pvs) ? entry.pvs : []),
          range: entry.range === undefined ? null : text(entry.range),
          from: text(entry.from),
          to: text(entry.to),
          settings: isRecord(entry.plot),
        };
      }),
    ],
    formulas: formulas
      .filter(isRecord)
      .filter((formula) => isKeptFormula(formula, plots.length + 1))
      .map(({ inputs }) => ({ inputs: inputNames(inputs) })),
  };
}

/** The distinct channels of a Trace query: of every plot, and every formula input. */
export function traceChannels(query: string): ReadonlySet<string> {
  const { plots, formulas } = readTraceQuery(query);
  return new Set([...plots.flatMap((p) => p.pvs), ...formulas.flatMap((f) => f.inputs)]);
}

// JSON as a query value, its structure characters left readable, as Trace writes it.
function encodeJson(value: unknown): string {
  return encodeURIComponent(JSON.stringify(value)).replace(/%(3A|2C|5B|5D|7B|7D)/gi, (code) =>
    decodeURIComponent(code)
  );
}

/**
 * `query`, as Trace reports it on a tab opened from a record, with `pvs` added
 * to the plot in front (`active`), every other pair as it is; the same query
 * when that plot has them. Undefined when the first plot is in front, whose PVs
 * are the `pv` keys. Null when the query leaves the plots after the first to
 * the record (`keep`).
 */
export function withLaterPlotChannels(
  query: string,
  pvs: readonly string[]
): string | null | undefined {
  const params = new URLSearchParams(query);
  const active = params.get('active') ?? '';
  const at = /^\d+$/.test(active) ? Number(active) - 1 : -1;
  if (at < 0) return undefined;
  if (params.get('keep')?.split(',').includes('plots')) return null;
  const json = params.get('plots');
  const { plots } = readPlotsValue(json);
  // Trace shows the first plot when the query has none in that place.
  if (json === null || at >= plots.length) return undefined;
  const value = plots[at];
  const entry = isRecord(value) ? value : {};
  const plotted: unknown[] = Array.isArray(entry.pvs) ? entry.pvs : [];
  const added = [...new Set(pvs)].filter((pv) => !plotted.includes(pv));
  if (added.length === 0) return query;
  const next = {
    ...(JSON.parse(json) as object),
    plots: plots.map((plot, i) => (i === at ? { ...entry, pvs: [...plotted, ...added] } : plot)),
  };
  const pairs = query.split('&');
  const written = pairs.findIndex((pair) => new URLSearchParams(pair).has('plots'));
  pairs[written] = `plots=${encodeJson(next)}`;
  return pairs.join('&');
}

function counted(n: number, noun: string): string {
  return n === 1 ? `1 ${noun}` : `${n} ${noun}s`;
}

/** What a saved Trace view of `query` holds, for the save dialog. */
export function describeTraceQuery(query: string): string {
  const { plots, formulas } = readTraceQuery(query);
  const parts = [counted(new Set(plots.flatMap((plot) => plot.pvs)).size, 'PV')];
  if (formulas.length > 0) parts.push(counted(formulas.length, 'formula curve'));
  parts.push('the time range');
  // Trace adds its axis and display settings once the operator changed them.
  if (plots.some((plot) => plot.settings)) parts.push('the axis settings');
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}
