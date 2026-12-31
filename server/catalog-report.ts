import type { CatalogComparisonRow, CatalogReportPeriod, CatalogReportRow, CatalogReportSpec } from '../shared/payment-report.ts';
import type { PaymentSqlTarget } from '../shared/types.ts';

type Field = CatalogReportSpec['dimension'];
interface Source {
  table: string;
  label: string;
  dimensions: Field[];
  amount: Field;
  minimumGroup: number;
  dateKey?: Field;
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
          sources.some((other) => other.table === entry.table) || !label(entry.label) || !field(entry.amount) || (entry.dateKey !== undefined && !field(entry.dateKey)) ||
          !Array.isArray(entry.dimensions) || !entry.dimensions.length || entry.dimensions.length > 12 ||
          !entry.dimensions.every(field) || !Number.isSafeInteger(entry.minimumGroup) ||
          entry.minimumGroup < 2 || entry.minimumGroup > 1000) return [];
      sources.push({ table: entry.table, label: entry.label, dimensions: entry.dimensions.map(cleanField),
        amount: cleanField(entry.amount), minimumGroup: entry.minimumGroup, ...(entry.dateKey && { dateKey: cleanField(entry.dateKey) }) });
    }
    return sources;
  } catch { return []; }
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const stamp = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === value;
}

export function readPeriod(input: unknown): CatalogReportPeriod | undefined {
  const { from, to } = (input ?? {}) as { from?: unknown; to?: unknown };
  return validDate(from) && validDate(to) && from <= to ? { from, to } : undefined;
}

export function planCatalogReport(prompt: string, sources: Source[], warehouse?: PaymentSqlTarget, range?: unknown, comparison?: unknown, usePromptDates = true): CatalogReportSpec | string {
  if (!warehouse || !sources.length) return 'Configure as tabelas autorizadas e o warehouse para consultar o Unity Catalog.';
  const dateToken = '(\\d{4}-\\d{2}-\\d{2})';
  const fromPrompt = new RegExp('(?:,? +)de ' + dateToken + ' a ' + dateToken +
    '(?:,? +compar(?:e|ando) com ' + dateToken + ' a ' + dateToken + ')?[.!?]?$', 'u');
  const input = normalize(prompt.trim());
  const explicit = input.match(fromPrompt);
  const text = input.replace(fromPrompt, '');
  if (usePromptDates && range === undefined && comparison === undefined && explicit) {
    range = { from: explicit[1], to: explicit[2] };
    if (explicit[3]) comparison = { from: explicit[3], to: explicit[4] };
  }
  const names: string[] = text.match(/\b[a-z_]\w*\.[a-z_]\w*\.[a-z_]\w*\b/g) ?? [];
  const matches = sources.filter((entry) => names.length ? names.includes(entry.table) : text.includes(normalize(entry.label)));
  if (matches.length !== 1 || new Set(names).size > 1) return 'Indique uma única tabela autorizada pelo nome completo ou pelo rótulo exibido.';
  const source = matches[0];
  const intent = text.replaceAll(source.table, '').replaceAll(normalize(source.label), '');
  if (/\b(?:onde|somente|apenas|exceto|ultim\w+|desde|entre|hoje|ontem|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|\d{4}|select|insert|delete|update|drop|alter|join|top)\b|[;=<>]/.test(intent)) {
    return 'Use uma dimensão autorizada e, para datas, termine com “de AAAA-MM-DD a AAAA-MM-DD”.';
  }
  const group = intent.match(/\bpor\s+([a-z_][a-z_ ]*)/)?.[1]?.trim();
  const dimensions = source.dimensions.filter((item) => group === normalize(item.label) || group === item.column);
  if (dimensions.length !== 1) return 'Indique uma dimensão autorizada com “por”, usando um dos rótulos da fonte.';
  if (!/\b(?:quantidade|contagem|total|soma|valor|volume|compare|comparar|resum[oa])\b/.test(intent)) return 'Peça a quantidade ou a soma por uma dimensão autorizada.';
  const dateRange = readPeriod(range);
  const comparisonRange = readPeriod(comparison);
  if (range !== undefined && (!source.dateKey || !dateRange)) {
    return 'Informe um período válido, com início e fim, para uma fonte com filtro por data.';
  }
  if (comparison !== undefined && (!source.dateKey || !dateRange || !comparisonRange)) {
    return 'Informe datas válidas de início e fim para os dois períodos.';
  }
  const period = dateRange && source.dateKey
    ? source.dateKey.label + ' · ' + dateRange.from + ' a ' + dateRange.to + ' (inclusive)'
    : 'Captura integral no momento da consulta';
  return { source: 'catalog', title: source.label + ' por ' + dimensions[0].label, period,
    table: source.table, dimension: dimensions[0], amount: source.amount, minimumGroup: source.minimumGroup,
    ...(source.dateKey && { dateKey: source.dateKey }), ...(dateRange && { dateRange }), ...(comparisonRange && { comparisonRange }), warehouse };
}

export function catalogQuery(spec: CatalogReportSpec) {
  const dates = spec.dateKey && spec.dateRange;
  const compare = spec.comparisonRange;
  const compact = (date: string) => date.replaceAll('-', '');
  const rangeParams = dates && spec.dateKey ? { dateKey: spec.dateKey.column, from: compact(dates.from), to: compact(dates.to) } : {};
  const comparisonParams = compare ? { compareFrom: compact(compare.from), compareTo: compact(compare.to) } : {};
  function aggregate(period?: 'base' | 'comparison') {
    const end = period === 'comparison' ? 'CAST(:compareFrom AS INT) AND CAST(:compareTo AS INT)' : 'CAST(:from AS INT) AND CAST(:to AS INT)';
    const prefix = period ? "'" + period + "' AS periodo, " : '';
    return 'SELECT ' + prefix + 'CAST(IDENTIFIER(:dimension) AS STRING) AS grupo, COUNT(*) AS quantidade, ' +
      'CAST(COALESCE(SUM(IDENTIFIER(:amount)), 0) AS STRING) AS valor FROM IDENTIFIER(:table)' +
      (dates ? ' WHERE IDENTIFIER(:dateKey) BETWEEN ' + end : '') +
      ' GROUP BY ' + (period ? '2' : '1') + ' HAVING COUNT(*) >= CAST(:minimum AS BIGINT)';
  }
  return {
    statement: compare
      ? aggregate('base') + ' UNION ALL ' + aggregate('comparison') + ' ORDER BY periodo, quantidade DESC, grupo'
      : aggregate() + ' ORDER BY quantidade DESC, grupo',
    parameters: Object.entries({ dimension: spec.dimension.column, amount: spec.amount.column,
      table: spec.table, minimum: String(spec.minimumGroup), ...rangeParams, ...comparisonParams })
      .map(([name, value]) => ({ name, value, type: 'STRING' as const })),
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

function decimalUnits(amount: string): bigint {
  const [whole, fraction = ''] = amount.replace(/^-/, '').split('.');
  return (amount.startsWith('-') ? -1n : 1n) * BigInt(whole + fraction.padEnd(10, '0'));
}

function percent(base: bigint, compared: bigint): number | null {
  if (base === 0n) return null;
  const denominator = base < 0n ? -base : base;
  const delta = (compared - base) * 10_000n;
  const magnitude = delta < 0n ? -delta : delta;
  const rounded = (magnitude * 2n + denominator) / (2n * denominator);
  return Number(delta < 0n ? -rounded : rounded) / 100;
}

export function readCatalogComparison(rows: (string | null)[][], minimum: number): CatalogComparisonRow[] | undefined {
  if (rows.some(([period]) => period !== 'base' && period !== 'comparison')) return undefined;
  const byPeriod = (period: string) => {
    const snapshot = rows.filter(([value]) => value === period).map((row) => row.slice(1));
    const groups = readCatalogGroups(snapshot, minimum);
    return groups && new Map(groups.map((row, index) => [snapshot[index][0], row] as const));
  };
  const base = byPeriod('base');
  const compared = byPeriod('comparison');
  if (!base || !compared) return undefined;
  return [...new Set([...base.keys(), ...compared.keys()])].map((group) => {
    const a = base.get(group);
    const b = compared.get(group);
    return {
      label: group ?? 'Sem classificação (valor nulo)', base: a, comparison: b,
      countChange: a && b ? percent(BigInt(a.count), BigInt(b.count)) : null,
      amountChange: a && b ? percent(decimalUnits(a.amount), decimalUnits(b.amount)) : null,
    };
  });
}
