import { useEffect, useRef } from 'react';
import { init, use } from 'echarts/core';
import type { EChartsCoreOption } from 'echarts/core';
import { BarChart, LineChart, ScatterChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent, AriaComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';

use([BarChart, LineChart, ScatterChart, GridComponent, LegendComponent, TooltipComponent, AriaComponent, SVGRenderer]);

export function CatalogChart({ option, onGroup }: { option: EChartsCoreOption; onGroup: (index: number) => void }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const chart = init(host.current, undefined, { renderer: 'svg' });
    chart.setOption(option);
    chart.on('click', 'series', (event) => {
      const index = (event as { dataIndex?: number }).dataIndex;
      if (index !== undefined) onGroup(index);
    });
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(host.current);
    return () => { observer.disconnect(); chart.dispose(); };
  }, [option, onGroup]);
  return <div className="catalog-echarts" ref={host} />;
}
