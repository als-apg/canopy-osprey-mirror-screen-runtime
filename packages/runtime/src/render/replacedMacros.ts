// The replaced-macro store: the macro values a macro chooser has replaced on
// a top screen since it started.
//
// One store per top screen, shared by every screen embedded in it, as the
// page-selection store is: a chooser inside an embed replaces the top
// screen's macro, and `reload_display` (in an embed or not) reloads the top
// screen with every replaced value (`ActionContext.replacedMacros`). The
// values are an in-memory override: the host remounts the screen with them as
// passed macros, and a new screen, tab or browser refresh starts without them.
// A hover display has no store: nothing in it replaces a macro.
//
// "A key the screen has" is one the caller passed or one replaced since,
// never a declared default.

import { createContext } from 'react';
import type { MacroValues } from '@slaclab/canopy-screen-ir';

export class ReplacedMacroStore {
  private readonly passed: Readonly<MacroValues>;
  private replaced: MacroValues = {};

  /** `passed`: the macros the top screen's caller passed (declared defaults excluded). */
  constructor(passed: Readonly<MacroValues>) {
    this.passed = { ...passed };
  }

  /** The values replaced since the screen started, a fresh copy. */
  get(): MacroValues {
    return { ...this.replaced };
  }

  /** Whether the screen has `name`: passed by the caller or replaced since. */
  has(name: string): boolean {
    return Object.hasOwn(this.replaced, name) || Object.hasOwn(this.passed, name);
  }

  /** The value of `name` the screen has (replaced, else passed), or undefined. */
  valueOf(name: string): string | undefined {
    if (Object.hasOwn(this.replaced, name)) return this.replaced[name];
    if (Object.hasOwn(this.passed, name)) return this.passed[name];
    return undefined;
  }

  /** Replace `name` with `value`; held until the screen reloads or closes. */
  set(name: string, value: string): void {
    this.replaced = { ...this.replaced, [name]: value };
  }
}

/** The top screen's replaced-macro store; null where nothing may replace one (a hover display). */
export const ReplacedMacrosContext = createContext<ReplacedMacroStore | null>(null);
