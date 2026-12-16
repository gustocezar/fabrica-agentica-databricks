import type { CatalogReportRow, CatalogReportSpec } from '../shared/payment-report.ts';
import type { PaymentSqlTarget } from '../shared/types.ts';

type Field = CatalogReportSpec['dimension'];
interface Source {
  table: string;
  label: string;
  dimensions: Field[];
  amount: Field;
  minimumGroup: number;
}
const column = /^[a-z_][a-z0-9_]*$/;
const qualified = /^[a-z_]\w*\.[a-z_]\w*\.[a-z_]\w*$/;
const normalize = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const label = (value: unknown): value is string => typeof value === 'string' && /^[\p{L}\p{N} _-]{2,70}$/u.test(value);
const field = (value?: Field): value is Field =>
  !!value && typeof value.column === 'string' && column.test(value.column) && label(value.label);
const cleanField = ({ column, label }: Field) => ({ column, label });

export function catalogSources(raw = process.env.FABRICA_RELATORIO_UC_FONTES): Source[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value) || value.length > 20) return [];
    const sources: Source[] = [];
    for (const entry of value as Source[]) {
      if (!entry || typeof entry.table !== 'string' || !qualified.test(entry.table) ||
          sources.some((other) => other.table === entry.table) || !label(entry.label) || !field(entry.amount) ||
          !Array.isArray(entry.dimensions) || !entry.dimensions.length || entry.dimensions.length > 12 ||
          !entry.dimensions.every(field) || !Number.isSafeInteger(entry.minimumGroup) ||
          entry.minimumGroup < 2 || entry.minimumGroup > 1000) return [];
      sources.push({ table: entry.table, label: entry.label, dimensions: entry.dimensions.map(cleanField),
        amount: cleanField(entry.amount), minimumGroup: entry.minimumGroup });
    }
    return sources;
  } catch { return []; }
}

export function planCatalogReport(prompt: string, sources: Source[], warehouse?: PaymentSqlTarget): CatalogReportSpec | string {
  if (!warehouse || !sources.length) return 'Configure as tabelas autorizadas e o warehouse para consultar o Unity Catalog.';
  const text = normalize(prompt);
  const names: string[] = text.match(/\b[a-z_]\w*\.[a-z_]\w*\.[a-z_]\w*\b/g) ?? [];
  const matches = sources.filter((entry) => names.length ? names.includes(entry.table) : text.includes(normalize(entry.label)));
  if (matches.length !== 1 || new Set(names).size > 1) return 'Indique uma única tabela autorizada pelo nome completo ou pelo rótulo exibido.';
  const source = matches[0];
  const intent = text.replaceAll(source.table, '').replaceAll(normalize(source.label), '');
  if (/\b(?:onde|somente|apenas|exceto|ultim\w+|desde|entre|hoje|ontem|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|\d{4}|select|insert|delete|update|drop|alter|join|top)\b|[;=<>]/.test(intent)) {
    return 'Este relatório agrupa a captura disponível. Remova filtros, datas ou instruções SQL do pedido.';
  }
  const group = intent.match(/\bpor\s+([a-z_][a-z_ ]*)/)?.[1]?.trim();
  const dimensions = source.dimensions.filter((item) => group === normalize(item.label) || group === item.column);
  if (dimensions.length !== 1) return 'Indique uma dimensão autorizada com “por”, usando um dos rótulos da fonte.';
  if (!/\b(?:quantidade|contagem|total|soma|valor|volume|compare|comparar|resum[oa])\b/.test(intent)) return 'Peça a quantidade ou a soma por uma dimensão autorizada.';
  return { source: 'catalog', title: source.label + ' por ' + dimensions[0].label, period: 'Captura integral no momento da consulta',
    table: source.table, dimension: dimensions[0], amount: source.amount, minimumGroup: source.minimumGroup, warehouse };
}

export function catalogQuery(spec: CatalogReportSpec) {
  return {
    statement: 'SELECT CAST(IDENTIFIER(:dimension) AS STRING) AS grupo, COUNT(*) AS quantidade, ' +
      'CAST(COALESCE(SUM(IDENTIFIER(:amount)), 0) AS STRING) AS valor ' +
      'FROM IDENTIFIER(:table) GROUP BY 1 HAVING COUNT(*) >= CAST(:minimum AS BIGINT) ORDER BY quantidade DESC, grupo',
    parameters: Object.entries({ dimension: spec.dimension.column, amount: spec.amount.column,
      table: spec.table, minimum: String(spec.minimumGroup) }).map(([name, value]) => ({ name, value, type: 'STRING' as const })),
  };
}

export function readCatalogGroups(rows: (string | null)[][], minimum: number): CatalogReportRow[] | undefined {
  const seen = new Set<string | null>();
  const groups: CatalogReportRow[] = [];
  for (const [group, count, amount] of rows) {
    const size = Number(count);
    if (seen.has(group) || (group !== null && (group.length > 120 || /[\x00-\x1f]/.test(group))) ||
        !count || !/^\d+$/.test(count) || !Number.isSafeInteger(size) || size < minimum ||
        !amount || !/^-?\d{1,22}(?:\.\d{1,10})?$/.test(amount)) return undefined;
    seen.add(group);
    groups.push({ label: group ?? 'Sem classificação', count: size, amount });
  }
  return groups;
}
