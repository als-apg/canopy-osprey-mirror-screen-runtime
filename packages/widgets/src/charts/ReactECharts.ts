// The ECharts React component, as the plots use it.

import type { ComponentType, CSSProperties } from 'react';
// echarts-for-react is CJS; under NodeNext + verbatimModuleSyntax its default
// import isn't typed as a callable component, so resolve it at runtime below.
import * as EChartsReactModule from 'echarts-for-react';

interface EChartsProps {
  option: unknown;
  style?: CSSProperties;
  opts?: { renderer?: 'svg' | 'canvas' };
  notMerge?: boolean;
  onEvents?: Record<string, (params: unknown, chart: unknown) => void>;
  onChartReady?: (chart: unknown) => void;
}
const _mod = EChartsReactModule as unknown as { default?: unknown };
export const ReactECharts = (_mod.default ?? EChartsReactModule) as ComponentType<EChartsProps>;
