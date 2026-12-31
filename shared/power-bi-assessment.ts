import { readPowerBIBenchmark, type PowerBIBenchmark } from './power-bi-benchmark.ts';
import { planPowerBIOpportunities, type PowerBIOpportunity } from './power-bi-opportunities.ts';
import type { PowerBIInventory } from './power-bi-migration.ts';

export type AssessmentRule = { tipo: string; tabela?: string | null; nome: string; assinatura?: string | null };
type Item = { chave: string; descricao: string; assinatura?: string; quantidade?: number };
type Coverage = 'declarado' | 'parcial' | 'indisponivel';
type Section = { id: string; titulo: string; cobertura: Coverage; itens: Item[] };
export type PowerBIProvenance = { tipo: 'arquivo' | 'definicoes-pbip' | 'inventario'; sha256: string };
export type PowerBIBaseline = {
  versao: 1;
  id: string;
  criadoEm: string;
  origem: string;
  proveniencia?: PowerBIProvenance;
  secoes: Section[];
  lacunas: string[];
  propostas?: PowerBIOpportunity[];
  benchmarks?: PowerBIBenchmark[];
};

function item(keys: unknown[], description: string, signature?: string | null): Item {
  return { chave: JSON.stringify(keys), descricao: description, assinatura: signature ?? undefined };
}

function section(id: string, title: string, items: Item[] | undefined, coverage: Coverage = 'declarado'): Section {
  return { id, titulo: title, cobertura: items ? coverage : 'indisponivel',
    itens: (items ?? []).toSorted((a, b) => a.chave < b.chave ? -1 : a.chave > b.chave ? 1 : 0) };
}

export function assessPowerBI(inventory: PowerBIInventory, id: string, origem: string, criadoEm: string,
  proveniencia?: PowerBIProvenance): PowerBIBaseline {
  const model = inventory.modelo;
  const allPages = (inventory.layout_disponivel ?? inventory.paginas.length > 0) ? inventory.paginas : undefined;
  const modelCoverage = model?.cobertura_regras === 'parcial' ? 'parcial' : 'declarado';
  const rules = (list?: AssessmentRule[]) => list?.map((rule) =>
    item([rule.tipo, rule.tabela, rule.nome], [rule.tipo, rule.tabela, rule.nome].filter(Boolean).join(' · '), rule.assinatura));
  const filters: Item[] = [];
  const captureFilters = (level: string, keys: unknown[], label: string, count?: number | null, signature?: string | null) => {
    if (count && Number.isSafeInteger(count) && count > 0) filters.push({
      ...item([level, ...keys], level + ' · ' + label, signature), quantidade: count,
    });
  };
  captureFilters('Relatório', [], 'Escopo geral', inventory.filtros_relatorio, inventory.assinatura_filtros_relatorio);
  for (const page of allPages ?? []) {
    captureFilters('Página', [page.id], page.nome ?? page.id, page.filtros, page.assinatura_filtros);
    for (const visual of page.visuais) captureFilters('Visual', [page.id, visual.id], visual.id, visual.filtros, visual.assinatura_filtros);
  }
  const filterCoverage = allPages && inventory.filtros_relatorio != null &&
    allPages.every((p) => p.filtros != null && p.visuais.every((v) => v.filtros != null)) ? 'declarado' : 'parcial';
  const sections = [
    section('paginas', 'Páginas', allPages?.map((p) => item([p.id], p.nome ?? p.id))),
    section('visuais', 'Visuais', allPages?.flatMap((p) => p.visuais.map((v) =>
      item([p.id, v.id], [p.nome ?? p.id, v.id, v.tipo].filter(Boolean).join(' · '),
        JSON.stringify([v.tipo, v.posicao, v.campos]))))),
    section('tabelas', 'Tabelas', model?.tabelas.map((t) => item([t.nome], t.nome)), modelCoverage),
    section('colunas', 'Colunas', model?.tabelas.flatMap((t) => t.colunas.map((c) => item([t.nome, c], t.nome + '[' + c + ']'))), modelCoverage),
    section('particoes', 'Consultas por partição', model?.tabelas.some(t => t.particoes !== undefined)
      ? model.tabelas.flatMap(table => (table.particoes ?? []).map(partition => {
        const destination = partition.objeto_uc_candidato
          ? 'Candidato UC ' + partition.objeto_uc_candidato : 'Origem física pendente';
        return item([table.nome, partition.nome],
          [table.nome, partition.nome, partition.modo ?? 'Modo indisponível', partition.tipo_fonte ?? 'Tipo indisponível',
            ...partition.conectores, ...(partition.sql_nativo ? ['SQL nativo'] : []), destination].join(' · '),
          JSON.stringify([partition.assinatura, partition.modo, partition.tipo_fonte, partition.conectores,
            partition.sql_nativo, partition.objeto_uc_candidato]));
      })) : undefined, modelCoverage),
    section('origens-databricks', 'Origens Databricks detectadas', model?.tabelas.filter((t) => t.conectores.length)
      .map((t) => item([t.nome], t.nome + ' · ' + t.conectores.join(', ') +
        (t.objetos_uc_candidatos?.length ? ' → ' + t.objetos_uc_candidatos.join(', ') : ' · candidato físico pendente'))), 'parcial'),
    section('joins', 'Relacionamentos / joins do modelo', model?.relacionamentos.map((r) => {
      const endpoints = [r.fromTable, r.fromColumn, r.toTable, r.toColumn];
      return item(endpoints, String(r.fromTable) + '[' + String(r.fromColumn) + '] → ' + String(r.toTable) + '[' + String(r.toColumn) + ']',
        JSON.stringify([r.isActive, r.crossFilteringBehavior, r.fromCardinality, r.toCardinality]));
    }), modelCoverage),
    section('medidas', 'Indicadores / medidas', model?.referencias_dax.map((m) =>
      item([m.tabela, m.medida], m.tabela + ' · ' + m.medida, JSON.stringify([m.assinatura, m.descricao]))), modelCoverage),
    section('kpis', 'KPIs nativos', modelCoverage === 'declarado' ? rules(model?.kpis) : undefined),
    section('regras', 'Regras detectadas · M, RLS, OLS e colunas calculadas', rules(model?.regras), modelCoverage),
    section('filtros', 'Filtros de relatório, página e visual', allPages ? filters : undefined, filterCoverage),
    section('papeis', 'Papéis do modelo', model?.papeis.map((r) => item([r], r)), modelCoverage),
    section('vinculos', 'Vínculos de visuais a campos', allPages ? inventory.linhagem_visual.map((l) =>
      item([l.pagina, l.visual, l.tabela, l.campo, l.tipo], l.visual + ' → ' + l.tabela + '[' + l.campo + ']')) : undefined, 'parcial'),
    section('marcadores', 'Marcadores', allPages ? inventory.marcadores.map((b) => item([b], b)) : undefined, 'parcial'),
  ];
  return { versao: 1, id, criadoEm, origem, ...(proveniencia && { proveniencia }), secoes: sections, lacunas: inventory.lacunas, propostas: planPowerBIOpportunities(inventory) };
}

export function assessmentTotal(section?: Section) {
  return section && section.cobertura !== 'indisponivel'
    ? section.itens.reduce((total, entry) => total + (entry.quantidade ?? 1), 0) : null;
}

export function comparePowerBIBaselines(reference: PowerBIBaseline, current: PowerBIBaseline) {
  return current.secoes.map((after) => {
    const before = reference.secoes.find((entry) => entry.id === after.id);
    const sameScope = before && before.cobertura !== 'indisponivel' && after.cobertura !== 'indisponivel';
    const previous = new Map(before?.itens.map((entry) => [entry.chave, entry]));
    const next = new Map(after.itens.map((entry) => [entry.chave, entry]));
    return { id: after.id, titulo: after.titulo, antes: assessmentTotal(before), agora: assessmentTotal(after),
      cobertura: !sameScope ? 'Indisponível' : before.cobertura === 'parcial' || after.cobertura === 'parcial' ? 'Parcial' : 'Declarada',
      novos: sameScope ? after.itens.filter((entry) => !previous.has(entry.chave)).map((entry) => entry.descricao) : [],
      naoEncontrados: sameScope ? before.itens.filter((entry) => !next.has(entry.chave)).map((entry) => entry.descricao) : [],
      alterados: sameScope ? after.itens.filter((entry) => {
        const original = previous.get(entry.chave);
        return original && (original.descricao !== entry.descricao || original.assinatura !== entry.assinatura || original.quantidade !== entry.quantidade);
      }).map((entry) => entry.descricao) : [],
    };
  });
}

export function readPowerBIBaseline(value: unknown): PowerBIBaseline | undefined {
  if (typeof value !== 'object' || !value) return;
  const v = value as PowerBIBaseline;
  if (v.benchmarks !== undefined && (!Array.isArray(v.benchmarks) || v.benchmarks.length > 100 ||
      !v.benchmarks.every(readPowerBIBenchmark))) return;
  const provenance = v.proveniencia;
  if (provenance !== undefined && (!provenance || !['arquivo', 'definicoes-pbip', 'inventario'].includes(provenance.tipo) ||
      typeof provenance.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(provenance.sha256))) return;
  const text = (input: unknown) => typeof input === 'string';
  if (v.versao !== 1 || !text(v.id) || !text(v.origem) || !text(v.criadoEm) ||
      !Array.isArray(v.lacunas) || !v.lacunas.every(text) || !Array.isArray(v.secoes) || v.secoes.length > 30 ||
      !v.secoes.every((s) => s && text(s.id) && text(s.titulo) && ['declarado', 'parcial', 'indisponivel'].includes(s.cobertura) &&
        Array.isArray(s.itens) && s.itens.every((item) => item && text(item.chave) && text(item.descricao) &&
          (item.assinatura === undefined || text(item.assinatura)) &&
          (item.quantidade === undefined || Number.isSafeInteger(item.quantidade) && item.quantidade > 0)))) return;
  return v;
}
