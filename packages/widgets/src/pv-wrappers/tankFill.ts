// Where a tank's or a linear gauge's fill starts (`fillMode`).

import type { WidgetProps } from '../types.js';
import { levelFraction } from './gaugeParts.js';

/** The part of the bar a tank fills (`fillMode`). */
type TankFillMode = 'minimum' | 'zero' | 'reference' | 'center' | 'whole' | 'marker';

const TANK_FILL_MODES: readonly TankFillMode[] = [
  'minimum',
  'zero',
  'reference',
  'center',
  'whole',
  'marker',
];

export function tankFillMode(props: WidgetProps): TankFillMode {
  return TANK_FILL_MODES.includes(props.fillMode as TankFillMode)
    ? (props.fillMode as TankFillMode)
    : 'minimum';
}

/**
 * Where a tank's fill starts, as a fraction of the bar from the range minimum
 * (caQtDM cagauge.cpp drawColorBar, qwt_thermo_marker.cpp drawLiquid):
 * `zero` from 0, `reference` from `reference` (0 when absent), `center` from
 * the middle of the range, else from the minimum.
 */
export function tankFillStart(
  mode: TankFillMode,
  props: WidgetProps,
  min: number,
  max: number,
  log: boolean
): number {
  switch (mode) {
    case 'zero':
      return levelFraction(0, min, max, log);
    case 'reference':
      return levelFraction(
        typeof props.reference === 'number' ? props.reference : 0,
        min,
        max,
        log
      );
    case 'center':
      return levelFraction(min + (max - min) / 2, min, max, log);
    default:
      return 0;
  }
}
