// Which formulas have answered, per screen instance, for the formula seed
// (`FormulaDeclaration.initialValue`, see ./screenPV.ts).
//
// A formula's `initialValue` stands for its channel from the first frame until
// the formula's first computed answer, and never again: once answered, a lost
// input means no current result. A formula channel lives only while a widget
// reads it, and an embedded screen's PV scope only while the embed is mounted
// (a page switch unmounts it), so the "answered" record must outlive both.
// This store, created once by the top-level renderer and passed down by context
// as the page-selection store is, keeps one per screen instance (instance key)
// and formula name for every scope beneath it; a `ScreenPVService` given none
// keeps one for its own lifetime. A change of an instance's document or macros
// (its token) starts that instance afresh; a reload builds a new store.

import { createContext } from 'react';
import type { PageFormulaMemory } from './rules/pageFormula.js';

/**
 * One scope's view of the record: has the formula `name` answered, mark it
 * answered, and the memory of a self-reading formula (its last answer, which
 * `{prev}` reads), made by `seed` the first time.
 */
export interface FormulaAnswers {
  has(name: string): boolean;
  mark(name: string): void;
  memory(name: string, seed: () => PageFormulaMemory): PageFormulaMemory;
}

function entryKey(instanceKey: string, name: string): string {
  return `${instanceKey}\u0000${name}`;
}

export class FormulaAnswerStore {
  private readonly tokens = new Map<string, string>();
  private readonly answered = new Set<string>();
  /** Self-reading formulas' last answers, so an embed drawn again resumes from them. */
  private readonly memories = new Map<string, PageFormulaMemory>();

  /**
   * Binds `instanceKey` to `token` (its document and macros); a different
   * token than before drops what the instance had answered.
   */
  bind(instanceKey: string, token: string): void {
    const before = this.tokens.get(instanceKey);
    if (before === token) return;
    this.tokens.set(instanceKey, token);
    if (before === undefined) return;
    const prefix = entryKey(instanceKey, '');
    for (const key of [...this.answered]) if (key.startsWith(prefix)) this.answered.delete(key);
    for (const key of [...this.memories.keys()]) {
      if (key.startsWith(prefix)) this.memories.delete(key);
    }
  }

  memory(instanceKey: string, name: string, seed: () => PageFormulaMemory): PageFormulaMemory {
    const key = entryKey(instanceKey, name);
    let memory = this.memories.get(key);
    if (memory === undefined) {
      memory = seed();
      this.memories.set(key, memory);
    }
    return memory;
  }

  has(instanceKey: string, name: string): boolean {
    return this.answered.has(entryKey(instanceKey, name));
  }

  mark(instanceKey: string, name: string): void {
    this.answered.add(entryKey(instanceKey, name));
  }

  /** The record of one instance, for its `ScreenPVService`. */
  scope(instanceKey: string): FormulaAnswers {
    return {
      has: (name) => this.has(instanceKey, name),
      mark: (name) => this.mark(instanceKey, name),
      memory: (name, seed) => this.memory(instanceKey, name, seed),
    };
  }
}

/** The top-level screen's answer store; null outside a ScreenRenderer. */
export const FormulaAnswerContext = createContext<FormulaAnswerStore | null>(null);
