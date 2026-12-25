// The live-data cue of one rendered node: which of its channels reach the
// machine, and whether what it shows is current.
//
// `machineBound` (the same definition the expand vectors record): the node has a non-`loc://` prop channel (`formula://` included) or a
// rule whose channels include a non-`loc://` name. Only a machine-bound node
// carries `data-pv-state`. `channels` is every prop channel the node
// subscribes, as subscribed (macros expanded, `loc://` and `formula://` as
// written); a node with any carries them as `data-pv`.
//
// A container's page channel (`pageChannel.channel`) is among `channels`, so
// the PV menu and the screen's PV listing name it, but never counts toward the
// node's cue: it chooses the page shown, it is not data the node shows.
//
// A widget that draws a lost channel on the part it drives (a table row, a
// byte LED's names) names its cue drivers in `CUE_DRIVERS`: only those top-level
// props drive the whole-widget cue. The others still count toward
// `machineBound` and stay in `channels`, so the PV menu, hover and device
// registration see every channel.
//
// A table composed from member channels (`elementChannels`) reads its `pv` as
// a soft array that is always there, so its members drive its cue
// ({@link memberLinkChannels}): lost only when every machine member is lost.
// With some member live, each lost member shows 'nan' in its cell, as a table
// row draws its own loss, and the whole table is not cued.

import type { FormulaDeclaration, MacroValues, WidgetNode } from '@slaclab/canopy-screen-ir';
import type { PropertyValue } from '@slaclab/canopy-screen-ir';
import { nodeChannelSources, ruleChannels } from './collectPVs.js';
import { elementChannelsOf } from './elementChannels.js';
import { linkChannels } from '../pv/usePVLinkState.js';
import type { PVLinkState } from '../pv/usePVLinkState.js';
import type { WidgetRulesState } from '../rules/useWidgetRules.js';

export interface NodeLinkChannels {
  /** Every prop channel of the node, unique, in prop order (`loc://` and `formula://` kept). */
  channels: string[];
  /**
   * The node's own prop channels that reach the machine and drive its cue
   * (`loc://`, the page channel and channels outside its `CUE_DRIVERS` dropped).
   */
  propChannels: string[];
  /** Some rule of the node watches a non-`loc://` channel. */
  ruleBound: boolean;
  /** Some prop channel reaches the machine (cue driver or not), or `ruleBound`. */
  machineBound: boolean;
}

/**
 * The top-level props whose channels drive the whole-widget cue, per IR type;
 * a type not listed is driven by every prop channel. `pv-table` draws a lost
 * row in the row and `pv-byte-led` a lost `labelsChannel` in its bit names;
 * `live-image` is driven by its frame channels (`rowChannel` in scan mode).
 */
const CUE_DRIVERS: Readonly<Record<string, readonly string[]>> = {
  'pv-table': [],
  'analog-clock': ['pv'],
  'pv-byte-led': ['pv'],
  // The frame; a lost level channel falls back to auto levels and a lost ROI
  // channel hides its markers, so neither cues the whole image.
  'live-image': ['pv', 'widthChannel', 'heightChannel', 'rowChannel'],
  'waveform-table': ['pv'],
  'waterfall-plot': ['pv', 'countChannel'],
};

/** The machine channels of `node`, from its macro-substituted base props and its rules. */
export function nodeLinkChannels(
  node: Pick<WidgetNode, 'type' | 'rules'>,
  substitutedProps: Readonly<Record<string, PropertyValue>>,
  formulas: readonly FormulaDeclaration[] | undefined,
  macros: MacroValues
): NodeLinkChannels {
  const sources = nodeChannelSources(node.type, substitutedProps);
  const named = sources.map((source) => source.name);
  const channels = [...new Set(named)];
  const pageChannel = substitutedProps.pageChannel;
  const own = sources.filter((source) => source.owner === null || source.owner !== pageChannel);
  const drivers = CUE_DRIVERS[node.type];
  const driving =
    drivers === undefined
      ? own
      : own.filter((source) => source.owner === null && drivers.includes(source.key));
  const propChannels = linkChannels(driving.map((s) => s.name));
  const machineProps = linkChannels(own.map((s) => s.name)).length > 0;
  const ruleBound = linkChannels(ruleChannels(node.rules, formulas, macros)).length > 0;
  return { channels, propChannels, ruleBound, machineBound: machineProps || ruleBound };
}

/**
 * The machine channels among a node's `elementChannels` members, unique, in
 * order (`loc://` and empty entries dropped); empty for a node without them.
 */
export function memberLinkChannels(
  substitutedProps: Readonly<Record<string, PropertyValue>>
): string[] {
  const members = elementChannelsOf(substitutedProps);
  return members === null ? [] : linkChannels(members.filter((m): m is string => m !== null));
}

/**
 * The members' link state as the node's: `disconnected` only when every member
 * is lost; some live (`partial`) reads `connected`, each lost member's cell
 * showing 'nan'.
 */
export function memberLinkState(state: PVLinkState | null): PVLinkState | null {
  return state === 'partial' ? 'connected' : state;
}

/**
 * The link state of a node's rules: `pending` until a live rule delivers a
 * result or an error, `disconnected` while stale or when no result has come
 * (a non-retryable error alone, rules that never compiled, no
 * FormulaSubscriber), `connected` on a current result.
 */
export function ruleLinkState(
  rules: Pick<WidgetRulesState, 'settled' | 'stale' | 'delivered'>
): PVLinkState {
  if (!rules.settled) return 'pending';
  if (rules.stale) return 'disconnected';
  return rules.delivered ? 'connected' : 'disconnected';
}

/**
 * One node's state from its prop channels' and its rules' states (null =
 * that side has no machine channel). Prop channels lead: a pending prop side
 * keeps the node pending, a pending rule side does not hold back a settled
 * prop side; sides that disagree read `partial`.
 */
export function combineLinkStates(
  prop: PVLinkState | null,
  rule: PVLinkState | null
): PVLinkState | null {
  if (prop === null) return rule;
  if (rule === null || prop === 'pending' || rule === 'pending') return prop;
  return prop === rule ? prop : 'partial';
}

/** Whether a state draws the cue (the inset dashed outline). */
export function drawsCue(state: PVLinkState | null | undefined): boolean {
  return state === 'partial' || state === 'disconnected';
}
