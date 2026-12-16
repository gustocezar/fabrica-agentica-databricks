export const catalogLayouts = {
  executive: { label: 'Visão executiva', detail: 'Indicadores e gráfico' },
  analysis: { label: 'Análise por grupo', detail: 'Gráfico e tabela detalhada' },
  presentation: { label: 'Apresentação', detail: 'Resumo, gráfico e dados em slides' },
} as const;

export const catalogCharts = { bars: 'Barras', dots: 'Pontos' } as const;
export type CatalogLayout = keyof typeof catalogLayouts;
export type CatalogChart = keyof typeof catalogCharts;
export interface CatalogAppearance {
  layout: CatalogLayout;
  chart: CatalogChart;
  metric: 'count' | 'amount';
}

export function catalogAppearance(input?: Partial<Record<keyof CatalogAppearance, unknown>>): CatalogAppearance {
  return {
    layout: input?.layout === 'executive' || input?.layout === 'presentation' ? input.layout : 'analysis',
    chart: input?.chart === 'dots' ? 'dots' : 'bars',
    metric: input?.metric === 'amount' ? 'amount' : 'count',
  };
}
