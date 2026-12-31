import { useEffect, useRef } from 'react';
import { init, use } from 'echarts/core';
import type { EChartsCoreOption } from 'echarts/core';
import { BarChart, LineChart, ScatterChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent, AriaComponent, DataZoomComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';

use([BarChart, LineChart, ScatterChart, GridComponent, LegendComponent, TooltipComponent, AriaComponent, DataZoomComponent, SVGRenderer]);

export function CatalogChart({ option, onGroup }: { option: EChartsCoreOption; onGroup: (index: number) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<ReturnType<typeof init>>(null);
  const select = useRef(onGroup);
  useEffect(() => { select.current = onGroup; }, [onGroup]);
  useEffect(() => {
    if (!host.current) return;
    const chart = init(host.current, undefined, { renderer: 'svg' });

    instance.current = chart;
    chart.on('click', 'series', (event) => {
      const index = (event as { dataIndex?: number }).dataIndex;
      if (index !== undefined) select.current(index);
    });
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(host.current);
    return () => { observer.disconnect(); chart.dispose(); instance.current = null; };
  }, []);
  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => instance.current?.setOption({ ...option, animation: !motion.matches }, { notMerge: true });
    update();
    motion.addEventListener('change', update);
    return () => motion.removeEventListener('change', update);
  }, [option]);
  return <div className="catalog-echarts" ref={host} />;
}
