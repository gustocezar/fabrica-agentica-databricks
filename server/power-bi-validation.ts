import type { CatalogReportPeriod } from '../shared/payment-report.ts';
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
function shiftTwoPlaces(value: string) {
  const [whole, fraction = ''] = value.split('.');
  return normalizePowerBIDecimal(whole + (fraction + '00').slice(0, 2) +
    (fraction.length > 2 ? '.' + fraction.slice(2) : ''));
}

const escapeHtml = (value: string) => value.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);

function renderCard(title: string, spec: string, value: string, description?: string) {
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'">
<title>${escapeHtml(title)}</title><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(spec)}</p>
${description ? '<p>' + escapeHtml(description) + '</p>' : ''}<p><strong>${escapeHtml(value)}</strong></p><p>Captura agregada para homologação.</p></main></html>`;
}

function aibiCard(title: string, target: Target, description?: string) {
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
        frame: { showTitle: true, title, ...(description && { description, showDescription: true }) } } },
      position: { x: 0, y: 0, width: 3, height: 3 },
    }] }],
  }, null, 2);
}

export async function validatePowerBI(sql: Sql, field: Field, target: Target, expected: string, exportHtml: boolean, referenceOrigin?: string, period?: CatalogReportPeriod): Promise<PowerBIValidation> {
  const [catalog, schema, table] = target.table.split('.');
  const column = target.amount.column;
  const result: PowerBIValidation = { tabela: target.table, coluna: column, medida: field.medida,
    origem: field.soma!.tabela + '[' + field.soma!.coluna + ']', minimo: target.minimumGroup,
    metadados: 'Pendente', linhagem: 'Pendente', acesso: 'Pendente',
    referencia: expected || undefined, referenciaOrigem: referenceOrigin, descricao: field.descricao, comparacao: 'Sem referência Power BI', matriz: [] };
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
    if (period && !target.dateKey) throw new Error('Fonte sem coluna de data configurada.');
    const where = period ? ' WHERE IDENTIFIER(:dia) BETWEEN CAST(:inicio AS INT) AND CAST(:fim AS INT)' : '';
    const params = [param('coluna', column), param('objeto', target.table), param('minimo', String(target.minimumGroup)),
      ...(period && target.dateKey ? [param('dia', target.dateKey.column), param('inicio', period.from.replaceAll('-', '')),
        param('fim', period.to.replaceAll('-', ''))] : [])];
    const start = performance.now();
    const scalar = await sql.runPowerBI(
      'SELECT CAST(SUM(IDENTIFIER(:coluna)) AS STRING) AS valor, CAST(current_user() AS STRING) AS identidade FROM IDENTIFIER(:objeto) ' +
      where + ' HAVING COUNT(*) >= CAST(:minimo AS BIGINT)',
      params,
      ['valor', 'identidade'], 1);
    result.acesso = scalar.status === 'complete'
      ? 'Consulta de leitura concluída com a credencial configurada' : 'Leitura não confirmada. Verifique o acesso e o warehouse.';
    if (scalar.status === 'complete') result.latenciaConsultaMs = Math.round(performance.now() - start);
    result.identidade = scalar.rows?.[0]?.[1] ?? undefined;
    let value = scalar.rows?.[0]?.[0];
    result.execucao = scalar.statementId;
    if (scalar.status === 'complete' && scalar.rows?.length === 1 && value === null) result.valorEmBranco = true;
    if (scalar.status === 'complete' && (value == null || normalizePowerBIDecimal(value) === null)) {
      result.acesso += '. Sem valor numérico publicável para este recorte.';
    }
    if (typeof value === 'string' && normalizePowerBIDecimal(value) !== null && expected &&
        normalizePowerBIDecimal(value) !== normalizePowerBIDecimal(expected)) {
      const diagnostic = await sql.runPowerBI(
        'SELECT CAST(SUM(IDENTIFIER(:coluna)) AS STRING) AS valor, CAST(COUNT(*) AS STRING) AS registros, ' +
        'CAST(COUNT(*) - COUNT(IDENTIFIER(:coluna)) AS STRING) AS nulos FROM IDENTIFIER(:objeto) ' +
        where + ' HAVING COUNT(*) >= CAST(:minimo AS BIGINT)',
        params,
        ['valor', 'registros', 'nulos'], 1);
      const [second, count, nulls] = diagnostic.rows?.[0] ?? [];
      const repeated = typeof second === 'string' ? normalizePowerBIDecimal(second) : null;
      const original = normalizePowerBIDecimal(expected);
      const matched = repeated !== null && repeated === original;
      const unitHint = repeated && original && !matched &&
        (shiftTwoPlaces(repeated) === original || shiftTwoPlaces(original) === repeated);
      result.diagnostico = {
        regra: repeated === null ? 'Reconsulta inconclusiva' : matched ? 'Valor mudou e coincidiu na reconsulta'
          : repeated !== normalizePowerBIDecimal(value) ? 'Valores do warehouse mudaram entre consultas'
          : 'Divergência persistiu na reconsulta',
        primeiraLeitura: value, segundaLeitura: second ?? undefined, registros: count ?? undefined,
        valoresNulos: nulls ?? undefined, consulta: diagnostic.statementId,
        acao: matched ? 'Confirme se houve atualização da fonte. A primeira leitura continua registrada.'
          : (unitHint ? 'Diferença de fator 100. Confira reais e centavos. ' : '') +
            'Compare unidade, filtros, atualização, regras de acesso e tratamento de nulos. Corrija o mapeamento ou a view e valide novamente.',
      };
      if (matched) {
        value = second;
        result.execucao = diagnostic.statementId;
      }
    }
    if (typeof value === 'string' && normalizePowerBIDecimal(value) !== null) {
      result.valor = value;
      if (expected) result.comparacao = normalizePowerBIDecimal(value) === normalizePowerBIDecimal(expected)
        ? 'Coincide com o valor informado do Power BI' : 'Diverge do valor informado do Power BI';
      if (!period) result.aibi = aibiCard(field.medida, target, field.descricao);
      if (exportHtml) result.html = renderCard(field.medida, target.label, value, field.descricao);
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
  result.paridade = result.matriz.flatMap(({ destino }) => {
    const artefato = destino === 'AI/BI' ? result.aibi : destino === 'HTML' ? result.html : result.valor;
    const label = artefato ? field.medida : undefined;
    const description = artefato ? result.descricao : undefined;
    const compare = (criterio: string, original: string | undefined, reconstruido: string | undefined, evidencia: string) => ({
      destino, criterio, original, reconstruido, evidencia,
      estado: (original === undefined || reconstruido === undefined ? 'Pendente'
        : original === reconstruido ? 'Coincide' : 'Diverge') as 'Coincide' | 'Diverge' | 'Pendente',
    });
    return [
      compare('Indicador', field.medida, label, 'Nome da medida no modelo e título do cartão gerado'),
      compare('Descrição', field.descricao, description, 'Descrição da medida no modelo e no cartão gerado'),
      compare('Valor', expected ? normalizePowerBIDecimal(expected) ?? undefined : undefined,
        artefato && destino !== 'AI/BI' && result.valor ? normalizePowerBIDecimal(result.valor) ?? undefined : undefined,
        destino === 'AI/BI' ? 'Aguardando valor observado no cartão AI/BI'
          : referenceOrigin ?? 'Comparação do agregado com referência do Power BI'),
    ];
  });
  return result;
}

export function validPowerBIReference(value: unknown): value is string {
  return typeof value === 'string' && (value === '' || normalizePowerBIDecimal(value) !== null);
}
