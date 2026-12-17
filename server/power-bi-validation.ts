import { catalogSources } from './catalog-report.ts';
import type { createPaymentSql } from './payment-sql.ts';
import { normalizePowerBIDecimal, type PowerBIValidation, type PowerBIInventory } from '../shared/power-bi-migration.ts';

type Sql = NonNullable<ReturnType<typeof createPaymentSql>>;
type Field = NonNullable<PowerBIInventory['modelo']>['referencias_dax'][number];
type Target = ReturnType<typeof catalogSources>[number];
export function selectMeasure(inventory: PowerBIInventory, index: unknown): Field | undefined {
  if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0) return;
  const field = inventory.modelo?.referencias_dax[index];
  if (!field?.soma) return;
  const source = inventory.modelo?.tabelas.find((table) => table.nome === field.soma?.tabela);
  return source?.colunas.includes(field.soma.coluna) ? field : undefined;
}

const param = (name: string, value: string) => ({ name, value, type: 'STRING' as const });
const escapeHtml = (value: string) => value.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);

function renderCard(title: string, spec: string, value: string) {
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'">
<title>${escapeHtml(title)}</title><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(spec)}</p>
<p><strong>${escapeHtml(value)}</strong></p><p>Captura agregada para homologação.</p></main></html>`;
}

function aibiCard(title: string, target: Target) {
  // Names originate in catalogSources, which restricts them to simple allowlisted identifiers.
  const [catalog, schema, table] = target.table.split('.').map((name) => '`' + name + '`');
  const col = '`' + target.amount.column + '`';
  const statement = `SELECT SUM(${col}) AS valor FROM ${catalog}.${schema}.${table} HAVING COUNT(*) >= ${target.minimumGroup}`;
  return JSON.stringify({
    datasets: [{ name: 'fonte', displayName: target.label, queryLines: [statement] }],
    pages: [{ name: 'homologacao', displayName: 'Homologação Power BI', pageType: 'PAGE_TYPE_CANVAS', layout: [{
      widget: { name: 'medida', queries: [{ name: 'main_query', query: {
        fields: [{ name: 'valor', expression: 'MAX(`valor`)' }], datasetName: 'fonte', disaggregated: false,
      } }], spec: { version: 2, widgetType: 'counter', encodings: { value: { fieldName: 'valor', displayName: title } },
        frame: { showTitle: true, title } } },
      position: { x: 0, y: 0, width: 3, height: 3 },
    }] }],
  }, null, 2);
}

export async function validatePowerBI(sql: Sql, field: Field, target: Target, expected: string, exportHtml: boolean): Promise<PowerBIValidation> {
  const [catalog, schema, table] = target.table.split('.');
  const column = target.amount.column;
  const result: PowerBIValidation = { tabela: target.table, coluna: column, medida: field.medida,
    origem: field.soma!.tabela + '[' + field.soma!.coluna + ']', minimo: target.minimumGroup,
    metadados: 'Pendente', linhagem: 'Pendente', acesso: 'Pendente',
    referencia: expected || undefined, comparacao: 'Sem referência Power BI', matriz: [] };
  const args = [param('catalogo', catalog), param('esquema', schema), param('tabela', table), param('coluna', column)];
  const metadata = await sql.runPowerBI(
    'SELECT data_type AS tipo FROM system.information_schema.columns WHERE table_catalog = :catalogo AND table_schema = :esquema AND table_name = :tabela AND column_name = :coluna LIMIT 1',
    args, ['tipo'], 1);
  const type = metadata.rows?.[0]?.[0];
  result.metadados = type ? 'Coluna visível no catálogo (' + type + ')' : metadata.status === 'complete'
    ? 'Coluna não visível para esta identidade' : 'Não foi possível consultar metadados';
  const history = await sql.runPowerBI(
    'SELECT CAST(event_date AS STRING) AS dia FROM system.access.column_lineage ' +
    'WHERE event_date >= date_sub(current_date(), 90) AND event_date < current_date() AND ' +
    '((source_table_full_name = :objeto AND source_column_name = :coluna) OR (target_table_full_name = :objeto AND target_column_name = :coluna)) ' +
    'ORDER BY event_date DESC LIMIT 1',
    [param('objeto', target.table), param('coluna', column)], ['dia'], 1);
  result.linhagem = history.rows?.[0]?.[0] ? 'Evento visível na linhagem UC em ' + history.rows[0][0]
    : history.status === 'complete' ? 'Sem eventos visíveis no recorte de 90 dias anteriores' : 'Histórico indisponível para esta execução';

  const numeric = type && /^(?:TINYINT|SMALLINT|INT|INTEGER|BIGINT|FLOAT|DOUBLE|DECIMAL|NUMERIC|REAL)(?:\(.*\))?$/i.test(type);
  if (numeric) {
    const scalar = await sql.runPowerBI(
      'SELECT CAST(SUM(IDENTIFIER(:coluna)) AS STRING) AS valor, CAST(current_user() AS STRING) AS identidade FROM IDENTIFIER(:objeto) ' +
      'HAVING COUNT(*) >= CAST(:minimo AS BIGINT)',
      [param('coluna', column), param('objeto', target.table), param('minimo', String(target.minimumGroup))],
      ['valor', 'identidade'], 1);
    result.acesso = scalar.status === 'complete'
      ? 'Consulta de leitura concluída com a credencial configurada' : 'Leitura não confirmada. Verifique o acesso e o warehouse.';
    result.identidade = scalar.rows?.[0]?.[1] ?? undefined;
    const value = scalar.rows?.[0]?.[0];
    result.execucao = scalar.statementId;
    if (scalar.status === 'complete' && (value == null || normalizePowerBIDecimal(value) === null)) {
      result.acesso += '. Sem valor numérico publicável para este recorte.';
    }
    if (typeof value === 'string' && normalizePowerBIDecimal(value) !== null) {
      result.valor = value;
      if (expected) result.comparacao = normalizePowerBIDecimal(value) === normalizePowerBIDecimal(expected)
        ? 'Coincide com o valor informado do Power BI' : 'Diverge do valor informado do Power BI';
      result.aibi = aibiCard(field.medida, target);
      if (exportHtml) result.html = renderCard(field.medida, target.label, value);
    }
  } else {
    result.acesso = 'Leitura não confirmada. A soma exige uma coluna numérica visível no catálogo.';
  }
  result.matriz = [
    { destino: 'AI/BI', medida: result.aibi ? 'Consulta preparada. Importe o rascunho e registre o valor observado.' : 'Aguardando consulta UC',
      visual: 'Cartão nativo adaptado', permissoes: 'Verificar usuário e modo de publicação do dashboard.' },
    { destino: 'React', medida: result.valor ? 'Prévia usa o agregado validado no UC.' : 'Aguardando consulta UC',
      visual: 'Cartão de homologação adaptado', permissoes: 'Apenas a identidade efetiva desta consulta foi observada.' },
    { destino: 'HTML', medida: result.html ? 'Captura usa o agregado validado no UC.' : 'Exportação do agregado não habilitada',
      visual: 'Cartão estático adaptado', permissoes: 'A distribuição do arquivo deve respeitar a autorização do recorte.' },
  ];
  return result;
}

export function validPowerBIReference(value: unknown): value is string {
  return typeof value === 'string' && (value === '' || normalizePowerBIDecimal(value) !== null);
}
