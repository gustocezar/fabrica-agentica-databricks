import { assessmentTotal, type PowerBIBaseline } from './power-bi-assessment.ts';
import { normalizePowerBIDecimal } from './power-bi-migration.ts';

const volumeInput = /^\/Volumes\/[\p{L}\p{N}_. /-]+\.(pbit|tmdl)$/iu;
const schemaInput = /^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/i;

export function planPowerBIGenie(baseline: PowerBIBaseline, options: {
  path?: string; schema?: string; indicator?: string; source?: string; format?: 'pbit' | 'tmdl';
}) {
  const path = options.path?.trim();
  const schema = options.schema?.trim();
  if (path && (!volumeInput.test(path) || path.split('/').length < 6 ||
      path.split('/').some((part, index) => index > 0 && (!part.trim() || part === '..' || part === '.')))) {
    throw new Error('Informe um caminho /Volumes/catálogo/esquema/volume/arquivo.pbit ou .tmdl.');
  }
  if (schema && !schemaInput.test(schema)) throw new Error('Informe o destino no formato catálogo.esquema.');
  const indicator = options.indicator?.trim();
  const source = options.source?.trim();
  const format = path ? path.toLowerCase().split('.').at(-1) : options.format ?? 'pbit';
  if (path && options.format && format !== options.format) throw new Error('O caminho e o formato selecionado precisam coincidir.');
  const mode = format === 'tmdl' ? 'modelo' : 'relatorio';
  const prompt = [
    '/importBI' + (path ? ' @' + (path.includes(' ') ? JSON.stringify(path) : path) : ''),
    'Use a baseline de homologação ' + baseline.id + '. Trabalhe em ambiente de homologação.',
    mode === 'modelo' ? 'Gere somente as metric views compatíveis a partir do TMDL.' :
      'Use o template PBIT para criar um dashboard AI/BI em rascunho e preparar as metric views compatíveis.',
    schema ? 'Destino aprovado para a sessão: ' + schema + '.' : 'Peça o catálogo e o esquema de destino se ainda não estiverem definidos.',
    ...(indicator ? ['Priorize a medida ' + JSON.stringify(indicator) + ' e preserve descrição, unidade, filtros e granularidade.'] : []),
    ...(source ? ['Para a medida validada, confira a fonte de homologação ' + JSON.stringify(source) + '.'] : []),
    'Registre dependências e diferenças encontradas. Preserve os ativos existentes e mantenha o resultado em rascunho.',
  ].join('\n');
  return { versao: 1, baselineId: baseline.id, modo: mode, arquivo: path || undefined, destino: schema || undefined,
    indicador: indicator || undefined, fonteHomologacao: source || undefined, prompt };
}

export type AIBIDraftInventory = { paginas: number; visuais: number; datasets: number; indicadores: string[] };

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Definição AI/BI inválida.');
  return value as Record<string, unknown>;
}

export function inspectAIBIDraft(value: unknown): AIBIDraftInventory {
  const root = object(value);
  if (!Array.isArray(root.datasets) || !Array.isArray(root.pages) || !root.pages.length) {
    throw new Error('Selecione a definição .lvdash.json exportada pelo Databricks.');
  }
  const indicators = new Set<string>();
  let widgets = 0;
  for (const key of root.pages) {
    const page = object(key);
    if (!Array.isArray(page.layout)) throw new Error('A definição do dashboard não contém o layout da página.');
    for (const cell of page.layout) {
      const widget = object(object(cell).widget);
      const spec = widget.spec ? object(widget.spec) : undefined;
      if (!spec) continue; // Text widgets are not data visualizations.
      widgets += 1;
      const frame = spec.frame ? object(spec.frame) : {};
      const label = frame.showTitle === false ? undefined : frame.title;
      if (typeof label === 'string' && label.trim()) indicators.add(label.trim());
    }
  }
  return { paginas: root.pages.length, visuais: widgets, datasets: root.datasets.length, indicadores: [...indicators] };
}

export type AIBIRouteEvidence = { draft?: AIBIDraftInventory; valor?: string; fonte?: string };

export function compareGenieDraft(baseline: PowerBIBaseline, indicator: string, expected: string, factory: AIBIRouteEvidence, genie: AIBIRouteEvidence) {
  const count = (id: string) => assessmentTotal(baseline.secoes.find((section) => section.id === id));
  const value = (route: AIBIRouteEvidence) => normalizePowerBIDecimal(route.valor?.trim().replace(',', '.') ?? '');
  const reference = normalizePowerBIDecimal(expected.trim().replace(',', '.'));
  const state = (route: AIBIRouteEvidence) => reference === null || value(route) === null ? 'Pendente'
    : reference === value(route) ? 'Coincide' : 'Diverge';
  const indicatorState = (route: AIBIRouteEvidence) => !indicator || !route.draft ? 'Pendente' :
    route.draft.indicadores.includes(indicator) ? 'Título encontrado' : 'Título não encontrado';
  return [
    { criterio: 'Páginas', baseline: count('paginas'), fabrica: factory.draft?.paginas, genie: genie.draft?.paginas },
    { criterio: 'Visuais de dados', baseline: count('visuais'), fabrica: factory.draft?.visuais, genie: genie.draft?.visuais },
    { criterio: 'Datasets AI/BI', baseline: null, fabrica: factory.draft?.datasets, genie: genie.draft?.datasets },
    { criterio: 'Indicador', baseline: indicator, fabrica: indicatorState(factory), genie: indicatorState(genie) },
    { criterio: 'Valor observado', baseline: reference, fabrica: value(factory), genie: value(genie) },
    { criterio: 'Paridade do valor', baseline: 'Mesmo recorte e unidade', fabrica: state(factory), genie: state(genie) },
  ];
}
