export const catalogLayouts = {
  executive: { label: 'Visão executiva', detail: 'Indicadores e comparação' },
  analysis: { label: 'Operacional', detail: 'Gráfico e detalhe por grupo' },
  closing: { label: 'Fechamento financeiro', detail: 'Contribuição de cada grupo para a variação' },
  reconciliation: { label: 'Reconciliação', detail: 'Base, comparação e diferenças' },
  lineage: { label: 'Linhagem', detail: 'Fonte e evidência dos valores' },
  presentation: { label: 'Apresentação', detail: 'Resumo, gráfico e dados em slides' },
} as const;

export const catalogCharts = { bars: 'Colunas', ranking: 'Barras horizontais', dots: 'Pontos', lines: 'Linhas com área' } as const;
export type CatalogLayout = keyof typeof catalogLayouts;
export type CatalogChart = keyof typeof catalogCharts;
export interface CatalogAppearance {
  layout: CatalogLayout;
  chart: CatalogChart;
  metric: 'count' | 'amount';
}

function knownKey<T extends object>(options: T, value: unknown): value is Extract<keyof T, string> {
  return typeof value === 'string' && Object.hasOwn(options, value);
}

export function catalogAppearance(input?: Partial<Record<keyof CatalogAppearance, unknown>>): CatalogAppearance {
  return {
    layout: knownKey(catalogLayouts, input?.layout) ? input.layout : 'analysis',
    chart: knownKey(catalogCharts, input?.chart) ? input.chart : 'bars',
    metric: input?.metric === 'amount' ? 'amount' : 'count',
  };
}

export type CatalogFocus = 'executive' | 'closing' | 'claims' | 'reconciliation' | 'lineage' | 'presentation' | 'analysis';

export function catalogFocus(prompt: string): CatalogFocus {
  const text = prompt.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  if (/\b(sinistro|sinistros|sinistralidade)\b/.test(text)) return 'claims';
  if (/\b(linhagem|rastreabilidade|origem dos dados)\b/.test(text)) return 'lineage';
  if (/\b(reconciliacao|reconciliar|homologacao|homologar)\b/.test(text)) return 'reconciliation';
  if (/\b(fechamento|financeiro|financeira|variacao)\b/.test(text)) return 'closing';
  if (/\b(executivo|executiva|diretoria|diretor)\b/.test(text)) return 'executive';
  if (/\b(apresentacao|slides)\b/.test(text)) return 'presentation';
  return 'analysis';
}
