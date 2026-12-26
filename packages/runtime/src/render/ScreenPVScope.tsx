// Installs a ScreenPVService for one rendered screen (see ../screenPV.ts):
// the subtree's widgets read `formula://` channels from this screen's formulas
// and macros, everything else from the enclosing PVService.
//
// The screen's `localChannels` are declared when the scope is built, in the
// same memo, before any child renders or subscribes: each `loc://` address is
// subscribed once on the enclosing service and released at once, which makes
// the page's local service create the channel with the declared type and
// initial value. The first declaration of a local channel wins, so the
// screen's own init beats a widget's `?init=` for the same name, and the value
// holds whether or not a widget naming it is drawn.
//
// The scope starts the screen's self-reading formulas when it mounts and stops
// them when it unmounts (no timer outlives the screen), and gives its rules a
// FormulaSubscriber that evaluates a rule over such a formula in the page.

import { useContext, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { FormulaDeclaration, MacroValues } from '@slaclab/canopy-screen-ir';
import { PVServiceContext } from '@slaclab/canopy-screen-widgets';
import type { PVService } from '@slaclab/canopy-screen-widgets';
import { FormulaSubscriberContext, useFormulaSubscriber } from '../formula.js';
import { createPageAwareFormulaSubscriber } from '../rules/pageFormula.js';
import { isLocalChannel } from '../channels.js';
import { ScreenPVService } from '../screenPV.js';
import { FormulaAnswerContext } from '../screenPVSeeds.js';
import type { FormulaAnswers } from '../screenPVSeeds.js';

function declareLocalChannels(service: PVService, addresses: readonly string[]): void {
  for (const address of addresses) {
    if (typeof address !== 'string' || !isLocalChannel(address)) continue;
    service.subscribe(address, () => {})();
  }
}

export function ScreenPVScope({
  formulas,
  macros,
  localChannels,
  instanceKey,
  token,
  children,
}: {
  formulas: readonly FormulaDeclaration[] | undefined;
  /** The screen's effective macros; must be identity-stable (memoized). */
  macros: MacroValues;
  /** The screen's `localChannels`, declared when the scope is built. */
  localChannels?: readonly string[];
  /**
   * This screen instance's key and the token of its document and macros:
   * where its formulas' "answered" record is kept in the renderer's
   * FormulaAnswerStore. Without them the record lives only as long as the scope.
   */
  instanceKey?: string;
  token?: string;
  children: ReactNode;
}) {
  const parent = useContext(PVServiceContext);
  const subscriber = useFormulaSubscriber();
  const answerStore = useContext(FormulaAnswerContext);
  const scoped = useMemo(() => {
    if (!parent) return null;
    if (localChannels !== undefined) declareLocalChannels(parent, localChannels);
    let answers: FormulaAnswers | undefined;
    if (answerStore !== null && instanceKey !== undefined) {
      answerStore.bind(instanceKey, token ?? '');
      answers = answerStore.scope(instanceKey);
    }
    return new ScreenPVService(parent, formulas, macros, subscriber, answers);
  }, [parent, formulas, macros, subscriber, localChannels, answerStore, instanceKey, token]);

  useEffect(() => {
    if (!scoped) return undefined;
    scoped.start();
    return () => scoped.dispose();
  }, [scoped]);

  // Without a formula service rules stay inert.
  const rulesSubscriber = useMemo(
    () =>
      scoped && subscriber ? createPageAwareFormulaSubscriber(scoped, subscriber) : subscriber,
    [scoped, subscriber]
  );

  // No enclosing PVService (static-only trees, some tests): nothing to route
  // to, and PV widgets would fail exactly as they do without this scope.
  if (!scoped) return <>{children}</>;
  return (
    <PVServiceContext.Provider value={scoped}>
      <FormulaSubscriberContext.Provider value={rulesSubscriber}>
        {children}
      </FormulaSubscriberContext.Provider>
    </PVServiceContext.Provider>
  );
}
