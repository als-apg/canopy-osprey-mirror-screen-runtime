// Screen-scoped PV routing: `formula://<name>` widget channels → screen formulas.
//
// Converters emit calc channels (EDM `CALC\{expr}(a,b)`, PyDM `calc://`) as
// screen-level `formulas[]` declarations, referenced from widget channel
// props as `formula://<name>`. Widgets are scheme-unaware — they call
// usePV(address) against the ambient PVService — so the renderer installs one
// ScreenPVService per rendered screen (the root and every embedded screen):
//
//  - `formula://<name>` resolves against THAT screen's `formulas[]`, with THAT
//    screen's effective macros substituted into the bindings (the same
//    compileFormulaSpec path formula-driven rules use), and is evaluated
//    through the ambient FormulaSubscriber — the Formula Engine over WS
//    /formula-engine/v1/ws/formulas, or page-local for loc://-only formulas. Results
//    feed widgets as PVData: value, severity (the Formula Engine's worst input severity),
//    connected. One upstream subscription per formula name, shared by every
//    widget that reads it.
//  - Formula channels are read-only: `put` is rejected with a warning.
//  - Every other address delegates to the parent service untouched, so an
//    embedded screen's scope chains up to the page's (Hare/mock + loc://)
//    service while its own `formula://` names never leak to the parent's
//    formulas.
//
// Anything that keeps a formula from evaluating — no declaration, a
// non-scalar kind, a compile error, a `formula://` binding (the Formula Engine rejects
// formula-of-formula), a Formula Engine error frame — leaves the channel disconnected
// (widgets show their `---` placeholder) with a console warning; never a
// crash. Without a FormulaSubscriber (no formula service at all) formula
// channels simply stay disconnected, as rules stay inert.
//
// A formula with an `initialValue` that resolves and has a subscriber is
// seeded: its channel shows the initial value from the first frame until the
// formula's first answer of any kind (a result, a no-value, an input without a
// value). The seed is not an answer: it does not start the no-answer timer,
// and a retryable error that says nothing of the inputs (the engine has no
// sample yet, the link to it dropped) keeps it and records the error. An
// input without a value (`formula_input_missing`, `input_disconnected`: a
// binding with none, a lost channel) means the formula has no current result,
// and a final error (not retryable, e.g. the engine refusing a binding) means
// it will have none: either ends the seed as an answer would, and the channel
// shows the disconnected cue and the error until a result comes. Once the
// formula has answered, the seed never returns — a later loss shows the
// disconnected cue, also for a reader that subscribes again (the "answered"
// record outlives the channel, and in the renderer's FormulaAnswerStore the
// scope too, for an embed that remounts). Rules read formulas through their
// own path and never see the seed.
//
// A self-reading formula (`{prev}` or `periodMs`, spec "Self-reading formulas")
// is evaluated here, in the page (rules/pageFormula.ts), from `start()` to
// `dispose()` (the scope's mount), whether or not a widget reads it: its
// channel stays open in between, its tick grid counts from the scope's
// construction, and its last answer is kept with the "answered" record, so an
// embed drawn again resumes from it. A formula that binds such a formula
// through `formula://` is evaluated in the page too, while it is read. A
// cycle of `formula://` bindings does not resolve.

import type { FormulaDeclaration, MacroValues } from '@slaclab/canopy-screen-ir';
import type { SubscribeOptions } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-screen-widgets';
import { AlarmSeverity, DISCONNECTED_PV } from '@slaclab/canopy-screen-widgets';
import type {
  FormulaResultMeta,
  FormulaScalarValue,
  FormulaSeverity,
  FormulaSpec,
  FormulaSubscribeOptions,
  FormulaSubscriber,
  FormulaVectorInputs,
} from './formula.js';
import { FormulaError, formulaStartTimeoutMs, NO_ANSWER } from './formula.js';
import { formulaName, isFormulaRef } from './formulaRef.js';
import {
  compileFormulaSpec,
  isSelfReading,
  pageFormulas,
  periodOf,
  RuleCompileError,
} from './rules/compileRule.js';
import { runPageFormula } from './rules/pageFormula.js';
import type { PageFormulaMemory } from './rules/pageFormula.js';
import type { PyValue } from './rules/pyExpr.js';
import { vectorMembers } from './rules/vectorMembers.js';
import { FormulaAnswerStore } from './screenPVSeeds.js';
import type { FormulaAnswers } from './screenPVSeeds.js';
import { HeldChannels } from './heldChannels.js';

/**
 * The error codes that say an input of a formula has no value (a binding with
 * none, a lost channel): the formula has no current result, so its seed is
 * not shown (spec README "initialValue"). The Formula Engine's
 * `formula_input_missing`; the page's `input_disconnected` for a lost
 * `loc://` input.
 */
const INPUT_WITHOUT_VALUE: ReadonlySet<string> = new Set([
  'formula_input_missing',
  'input_disconnected',
]);

const SEVERITY: Readonly<Record<FormulaSeverity, AlarmSeverity>> = {
  NO_ALARM: AlarmSeverity.NO_ALARM,
  MINOR: AlarmSeverity.MINOR,
  MAJOR: AlarmSeverity.MAJOR,
  INVALID: AlarmSeverity.INVALID,
};

/** Significant digits for formula display values (the Formula Engine reports no precision). */
const DISPLAY_SIGNIFICANT_DIGITS = 6;

/**
 * Display text for a formula result. The Formula Engine carries no display metadata
 * (precision/units), so floats are shown to a bounded number of significant
 * digits with trailing zeros trimmed; integers, strings and booleans as-is.
 */
export function formatFormulaValue(value: FormulaScalarValue): string {
  if (typeof value !== 'number') return String(value);
  if (!Number.isFinite(value) || Number.isInteger(value)) return String(value);
  return String(Number(value.toPrecision(DISPLAY_SIGNIFICANT_DIGITS)));
}

/**
 * What a formula channel's data carries beside the PV fields, for the
 * renderer's hover: the members summary of the result, the channels the
 * vector tokens name, and what failed.
 */
export interface FormulaChannelData extends PVData {
  vectorInputs?: FormulaVectorInputs;
  vectorMembers?: readonly string[];
  formulaError?: string;
}

interface FormulaChannel {
  readonly listeners: Set<PVListener>;
  data: PVData;
  /** Upstream formula unsubscribe; absent when the channel never subscribed. */
  release?: () => void;
  closed: boolean;
  /**
   * A self-reading formula's evaluation: `run` starts it, `stop` (set while it
   * runs) ends it. Such a channel stays open with no reader.
   */
  page?: { readonly run: () => () => void; stop?: (() => void) | undefined };
}

export class ScreenPVService implements PVService {
  private readonly parent: PVService;
  private readonly formulas: readonly FormulaDeclaration[] | undefined;
  private readonly macros: MacroValues;
  private readonly subscriber: FormulaSubscriber | null;
  private readonly channels = new Map<string, FormulaChannel>();
  /** Warnings already printed by this scope (dedupes recurring Formula Engine errors). */
  private readonly warned = new Set<string>();
  /** Which formulas have answered (the seed never returns for them), and self-reading ones' memories. */
  private readonly answers: FormulaAnswers;
  /** The formulas the page evaluates, and those in a cycle of `formula://` bindings. */
  private readonly pageEvaluated: ReturnType<typeof pageFormulas>;
  /** The screen's start: the origin of the self-reading formulas' tick grid. */
  private readonly t0 = Date.now();
  /** Between `start()` and `dispose()`. */
  private running = false;
  /** The parent's channels, as this scope's readers hold them. */
  private readonly parentChannels: HeldChannels;

  constructor(
    parent: PVService,
    formulas: readonly FormulaDeclaration[] | undefined,
    macros: MacroValues,
    subscriber: FormulaSubscriber | null,
    /** The renderer's record, which outlives this scope; by default one of its own. */
    answers: FormulaAnswers = new FormulaAnswerStore().scope('')
  ) {
    this.parent = parent;
    this.parentChannels = new HeldChannels(parent);
    this.formulas = formulas;
    this.macros = macros;
    this.subscriber = subscriber;
    this.answers = answers;
    this.pageEvaluated = pageFormulas(formulas);
  }

  /**
   * Starts every self-reading formula of the screen, whether or not a widget
   * reads it (spec: from the screen's start, for the instance's life). Called
   * when the scope mounts; again after `dispose()` it resumes them.
   */
  start(): void {
    this.running = true;
    this.parentChannels.resume();
    for (const decl of this.formulas ?? []) {
      if (!this.pageEvaluated.page.has(decl.name) || !isSelfReading(decl)) continue;
      const address = `formula://${decl.name}`;
      let channel = this.channels.get(address);
      if (!channel) {
        channel = this.open(address);
        this.channels.set(address, channel);
      }
      if (channel.page && !channel.page.stop) channel.page.stop = channel.page.run();
    }
  }

  /**
   * Stops every self-reading formula: no timer or binding of theirs outlives
   * the scope. Their channels and last answers stay, for `start()`.
   */
  dispose(): void {
    this.running = false;
    // Nothing stays held at the parent: releases from here on reach it at once.
    this.parentChannels.suspend();
    for (const channel of this.channels.values()) {
      if (!channel.page?.stop) continue;
      channel.page.stop();
      channel.page.stop = undefined;
    }
    // Those held to the end of the task go now.
    this.parentChannels.releaseHeld();
  }

  // ── PVService ────────────────────────────────────────────────────────────

  /**
   * Every non-formula channel is the parent's, `options` included (a table
   * or camera asks for a CHAR array's numbers form). A formula channel is a
   * computed scalar with no CHAR form, so `options` is dropped there.
   */
  subscribe(pvName: string, listener: PVListener, options?: SubscribeOptions): () => void {
    if (!isFormulaRef(pvName)) return this.parentChannels.subscribe(pvName, listener, options);

    let channel = this.channels.get(pvName);
    if (!channel) {
      channel = this.open(pvName);
      this.channels.set(pvName, channel);
    }
    const owned = channel;
    owned.listeners.add(listener);
    listener(owned.data);

    return () => {
      if (!owned.listeners.delete(listener) || owned.listeners.size > 0) return;
      // A self-reading formula runs on with no reader, until `dispose()`.
      if (owned.page) return;
      owned.closed = true;
      owned.release?.();
      if (this.channels.get(pvName) === owned) this.channels.delete(pvName);
    };
  }

  put(pvName: string, value: number | string | boolean): void {
    if (!isFormulaRef(pvName)) {
      this.parent.put(pvName, value);
      return;
    }
    console.warn(
      `'${pvName}' is a read-only formula channel; write of ${JSON.stringify(value)} rejected`
    );
  }

  /** As `subscribe`: `options` reach the parent, and a formula channel drops them. */
  getSnapshot(pvName: string, options?: SubscribeOptions): PVData | undefined {
    if (!isFormulaRef(pvName)) return this.parent.getSnapshot(pvName, options);
    return this.channels.get(pvName)?.data;
  }

  /** No-op: the composition root owns the parent service's lifecycle. */
  connect(): void {}

  /** No-op: formula channels release with their last listener. */
  disconnect(): void {}

  get isConnected(): boolean {
    return this.parent.isConnected;
  }

  // ── Formula channels ─────────────────────────────────────────────────────

  private open(address: string): FormulaChannel {
    const channel: FormulaChannel = {
      listeners: new Set(),
      data: DISCONNECTED_PV,
      closed: false,
    };

    const resolved = this.resolve(address);
    if (!resolved) return channel;
    const { spec, decl } = resolved;
    const name = decl.name;
    // The page evaluates it, with or without a formula service.
    const inPage = this.pageEvaluated.page.has(name);
    if (!inPage && !this.subscriber) return channel;
    const members = vectorMembers(spec);
    // Seeded until the first answer: the initial value stands for the channel,
    // and nothing is late yet.
    let seeded = decl.initialValue !== undefined && !this.answers.has(name);
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (seeded) {
      // Marked as a seed: no sample of the formula (a plot keeps no scale from it).
      channel.data = {
        ...resultData(decl.initialValue as FormulaScalarValue, undefined),
        seeded: true,
      } as PVData;
    } else {
      // Nothing in time: the channel says so (it draws as disconnected already).
      timer = setTimeout(() => {
        if (channel.closed) return;
        this.update(channel, { ...channel.data, formulaError: NO_ANSWER } as PVData);
      }, formulaStartTimeoutMs());
    }
    const stopTimer = () => clearTimeout(timer);
    const answered = () => {
      stopTimer();
      seeded = false;
      this.answers.mark(name);
    };

    const handlers: FormulaSubscribeOptions = {
      onResult: (value, meta) => {
        answered();
        if (channel.closed) return;
        this.update(channel, { ...resultData(value, meta), vectorMembers: members } as PVData);
      },
      onNoValue: (meta) => {
        answered();
        if (channel.closed) return;
        this.update(channel, { ...noValueData(meta), vectorMembers: members } as PVData);
      },
      onError: (error) => {
        stopTimer();
        if (channel.closed) return;
        this.warnOnce(`formula channel '${address}' evaluation error: ${error.message}`);
        if (
          seeded &&
          error instanceof FormulaError &&
          error.retryable &&
          !INPUT_WITHOUT_VALUE.has(error.code)
        ) {
          // No answer yet, and one may still come: the seed stays, and the error
          // is recorded for the hover.
          this.update(channel, { ...channel.data, formulaError: error.message } as PVData);
          return;
        }
        if (seeded) {
          // An input without a value is an answer: the formula has no current
          // result, and its seed is not one. A final error (not retryable: the
          // engine refused the spec) means no answer will ever come. Either way
          // the seed goes for good, as after a result, and is not kept as a value.
          answered();
          this.update(channel, {
            ...DISCONNECTED_PV,
            vectorMembers: members,
            formulaError: error.message,
          } as PVData);
          return;
        }
        // The summary of the result before goes; the error takes its place.
        const rest: FormulaChannelData = { ...channel.data };
        delete rest.vectorInputs;
        this.update(channel, {
          ...rest,
          connected: false,
          severity: AlarmSeverity.DISCONNECTED,
          formulaError: error.message,
        } as PVData);
      },
    };

    if (!inPage) {
      channel.release = this.subscriber!.subscribe(spec, handlers);
    } else {
      const run = () =>
        runPageFormula(
          this,
          {
            expression: spec.expression,
            bindings: spec.bindings,
            periodMs: periodOf(decl),
            t0: this.t0,
          },
          this.memory(decl),
          handlers
        );
      if (isSelfReading(decl)) {
        const page: NonNullable<FormulaChannel['page']> = {
          run: () => {
            const stop = run();
            return () => {
              stopTimer();
              stop();
            };
          },
        };
        channel.page = page;
        if (this.running) page.stop = page.run();
      } else {
        // A formula over a self-reading one: evaluated while it is read.
        channel.release = run();
      }
    }
    const release = channel.release;
    channel.release = () => {
      stopTimer();
      release?.();
    };
    return channel;
  }

  /** A self-reading formula's memory: `{prev}` is `initialValue`, else 0, until its first answer. */
  private memory(decl: FormulaDeclaration): PageFormulaMemory {
    return this.answers.memory(decl.name, () => ({ prev: (decl.initialValue ?? 0) as PyValue }));
  }

  /** The address's FormulaSpec and declaration, or undefined (with a warning) when it can't evaluate. */
  private resolve(address: string): { spec: FormulaSpec; decl: FormulaDeclaration } | undefined {
    const name = formulaName(address);
    const decl = (this.formulas ?? []).find((f) => f.name === name);
    if (!decl) {
      this.warnOnce(`widget channel '${address}': no formulas[] entry declares '${name}'`);
      return undefined;
    }
    const kind = decl.kind ?? 'scalar';
    if (kind !== 'scalar') {
      this.warnOnce(
        `widget channel '${address}': '${kind}' formulas cannot feed a widget channel (scalar only)`
      );
      return undefined;
    }

    let spec: FormulaSpec;
    try {
      spec = compileFormulaSpec(decl, this.macros);
    } catch (err) {
      if (!(err instanceof RuleCompileError)) throw err;
      this.warnOnce(`widget channel '${address}': ${err.message}`);
      return undefined;
    }

    if (this.pageEvaluated.cyclic.has(name)) {
      this.warnOnce(`widget channel '${address}': its formula:// bindings form a cycle`);
      return undefined;
    }
    // A formula the page evaluates reads formula channels itself.
    const nested = Object.values(spec.bindings).filter(isFormulaRef);
    if (nested.length > 0 && !this.pageEvaluated.page.has(name)) {
      this.warnOnce(
        `widget channel '${address}': formula-of-formula bindings (${nested.join(', ')}) ` +
          'are not supported by the Formula Engine'
      );
      return undefined;
    }
    return { spec, decl };
  }

  private update(channel: FormulaChannel, data: PVData): void {
    channel.data = data;
    for (const listener of channel.listeners) listener(data);
  }

  private warnOnce(message: string): void {
    if (this.warned.has(message)) return;
    this.warned.add(message);
    console.warn(message);
  }
}

/**
 * A formula channel that was evaluated and has no value: drawn as a channel
 * without a value is (not connected), never as the text of a null and never
 * as the value before. It keeps the severity of the inputs (INVALID when the
 * evaluation states none) and the members summary.
 */
function noValueData(
  meta: FormulaResultMeta | undefined
): PVData & { vectorInputs?: FormulaResultMeta['vectorInputs'] } {
  return {
    ...DISCONNECTED_PV,
    ...(meta?.vectorInputs !== undefined ? { vectorInputs: meta.vectorInputs } : {}),
    severity: meta?.severity
      ? (SEVERITY[meta.severity] ?? AlarmSeverity.INVALID)
      : AlarmSeverity.INVALID,
    timestamp: meta?.timestampMs ?? Date.now(),
  };
}

/**
 * A formula channel's data. A formula with a vector token also carries the
 * summary of its members (`vectorInputs`), which the renderer shows on hover.
 */
function resultData(
  value: FormulaScalarValue,
  meta: FormulaResultMeta | undefined
): PVData & { vectorInputs?: FormulaResultMeta['vectorInputs'] } {
  return {
    ...(meta?.vectorInputs !== undefined ? { vectorInputs: meta.vectorInputs } : {}),
    value,
    displayValue: formatFormulaValue(value),
    severity: meta?.severity
      ? (SEVERITY[meta.severity] ?? AlarmSeverity.INVALID)
      : AlarmSeverity.NO_ALARM,
    connected: true,
    timestamp: meta?.timestampMs ?? Date.now(),
    units: '',
    precision: 0,
    lowerLimit: 0,
    upperLimit: 0,
  };
}
