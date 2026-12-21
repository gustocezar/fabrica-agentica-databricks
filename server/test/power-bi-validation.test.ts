import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPaymentSql } from '../payment-sql.ts';
import { catalogSources } from '../catalog-report.ts';
import { validatePowerBI, selectMeasure } from '../power-bi-validation.ts';
import type { PowerBIInventory } from '../../shared/power-bi-migration.ts';

const measure = { tabela: 'Pagamentos', medida: 'Valor Pago', referencias: ['Pagamentos[valor]'],
  soma: { tabela: 'Pagamentos', coluna: 'valor' } };
const source = catalogSources(JSON.stringify([{ table: 'dados.piloto.pagamentos', label: 'Pagamentos',
  dimensions: [{ column: 'tipo', label: 'Tipo' }], amount: { column: 'valor_pago', label: 'Valor' }, minimumGroup: 3 }]))[0];
const env = { FABRICA_PILOTO_SQL_HOST: 'https://teste.cloud.databricks.com', FABRICA_PILOTO_SQL_WAREHOUSE: 'warehouse',
  FABRICA_PILOTO_SQL_TOKEN: 'token-de-teste' };
function result(names: string[], row: string[]) {
  return Response.json({ statement_id: 'abc-1', status: { state: 'SUCCEEDED' },
    manifest: { format: 'JSON_ARRAY', truncated: false, total_chunk_count: 1, total_row_count: 1,
      schema: { columns: names.map((name) => ({ name })) } }, result: { data_array: [row] } });
}

test('só habilita uma SUM quando a coluna consta no modelo inventariado', () => {
  const inventory: PowerBIInventory = { paginas: [], marcadores: [], linhagem_visual: [], lacunas: [],
    modelo: { tabelas: [{ nome: 'Pagamentos', colunas: ['valor'], medidas: ['Valor Pago'], conectores: [] }],
      referencias_dax: [measure, { tabela: 'Pagamentos', medida: 'Média', referencias: [] }],
      relacionamentos: [], papeis: [] } };
  assert.deepEqual(selectMeasure(inventory, 0), measure);
  assert.equal(selectMeasure(inventory, '0'), undefined);
  assert.equal(selectMeasure(inventory, 1), undefined);
});

test('valida metadados, linhagem e soma parametrizada e compara decimais exatos', async () => {
  const statements: { statement: string; parameters: { name: string; value: string }[] }[] = [];
  const sql = createPaymentSql(env, async (_url, init) => {
    const query = JSON.parse(String(init?.body));
    statements.push(query);
    if (query.statement.includes('information_schema')) return result(['tipo'], ['DECIMAL']);
    if (query.statement.includes('column_lineage')) return result(['dia'], ['2026-12-01']);
    return result(['valor', 'identidade'], ['9007199254740993.05', 'analista']);
  })!;
  const evidence = await validatePowerBI(sql, measure, source, '9007199254740993.050', true);
  assert.equal(statements.length, 3);
  assert.ok(statements[2].statement.includes('SUM(IDENTIFIER(:coluna))'));
  assert.ok(statements[2].parameters.some((p) => p.name === 'objeto' && p.value === source.table));
  assert.equal(evidence.comparacao, 'Coincide com o valor informado do Power BI');
  assert.match(evidence.linhagem, /2026-12-01/);
  assert.match(evidence.metadados, /DECIMAL/);
  assert.equal(evidence.identidade, 'analista');
  assert.match(evidence.html!, /9007199254740993\.05/);
  assert.match(JSON.parse(evidence.aibi!).datasets[0].queryLines[0], /HAVING COUNT\(\*\) >= 3/);
});

test('falha de acesso não entrega um cartão nem inventa paridade', async () => {
  const sql = createPaymentSql(env, async () => new Response(null, { status: 403 }))!;
  const evidence = await validatePowerBI(sql, measure, source, '10', true);
  assert.match(evidence.acesso, /Leitura não confirmada/);
  assert.match(evidence.linhagem, /indisponível/);
  assert.equal(evidence.valor, undefined);
  assert.equal(evidence.aibi, undefined);
  assert.equal(evidence.html, undefined);
});

test('uma divergência aciona reconsulta e registra nulidade, contagem e valor anterior', async () => {
  let calls = 0;
  const sql = createPaymentSql(env, async (_url, init) => {
    const { statement } = JSON.parse(String(init?.body));
    calls += 1;
    if (statement.includes('information_schema')) return result(['tipo'], ['DECIMAL']);
    if (statement.includes('column_lineage')) return result(['dia'], ['2026-12-01']);
    if (statement.includes('AS nulos')) return result(['valor', 'registros', 'nulos'], ['10', '12', '1']);
    return result(['valor', 'identidade'], ['9', 'analista']);
  })!;
  const evidence = await validatePowerBI(sql, { ...measure, descricao: 'Soma do <valor> pago' }, source, '10', true);
  assert.equal(calls, 4);
  assert.equal(evidence.diagnostico?.primeiraLeitura, '9');
  assert.equal(evidence.diagnostico?.segundaLeitura, '10');
  assert.equal(evidence.diagnostico?.registros, '12');
  assert.equal(evidence.diagnostico?.valoresNulos, '1');
  assert.equal(evidence.valor, '10');
  assert.match(evidence.html!, /Soma do &lt;valor&gt; pago/);
  const card = JSON.parse(evidence.aibi!).pages[0].layout[0].widget.spec.frame;
  assert.equal(card.description, 'Soma do <valor> pago');
  assert.equal(evidence.paridade?.find((row) => row.destino === 'AI/BI' && row.criterio === 'Valor')?.estado, 'Pendente');
  assert.equal(evidence.paridade?.find((row) => row.destino === 'React' && row.criterio === 'Valor')?.estado, 'Coincide');
});

test('uma divergência persistente não substitui a referência nem passa a homologação', async () => {
  const sql = createPaymentSql(env, async (_url, init) => {
    const { statement } = JSON.parse(String(init?.body));
    if (statement.includes('information_schema')) return result(['tipo'], ['INT']);
    if (statement.includes('column_lineage')) return result(['dia'], ['2026-12-01']);
    if (statement.includes('AS nulos')) return result(['valor', 'registros', 'nulos'], ['123', '7', '0']);
    return result(['valor', 'identidade'], ['123', 'analista']);
  })!;
  const evidence = await validatePowerBI(sql, measure, source, '1.23', false);
  assert.equal(evidence.diagnostico?.regra, 'Divergência persistiu na reconsulta');
  assert.equal(evidence.referencia, '1.23');
  assert.match(evidence.diagnostico?.acao ?? '', /fator 100/);
  assert.equal(evidence.html, undefined);
  assert.equal(evidence.paridade?.find((row) => row.destino === 'React' && row.criterio === 'Valor')?.estado, 'Diverge');
});

test('mantém o intervalo inclusivo na soma e no diagnóstico da divergência', async () => {
  const statements: { statement: string; parameters: { name: string; value: string }[] }[] = [];
  const sql = createPaymentSql(env, async (_url, init) => {
    const query = JSON.parse(String(init?.body));
    if (query.statement.includes('information_schema')) return result(['tipo'], ['DECIMAL']);
    if (query.statement.includes('column_lineage')) return result(['dia'], ['2026-02-01']);
    statements.push(query);
    if (query.statement.includes('AS nulos')) return result(['valor', 'registros', 'nulos'], ['25.05', '9', '0']);
    return result(['valor', 'identidade'], ['25.05', 'analista']);
  })!;
  const evidence = await validatePowerBI(sql, measure, { ...source, dateKey: { column: 'dia', label: 'Dia' } }, '25.04',
    false, 'Referência sintética', { from: '2026-02-01', to: '2026-02-28' });
  assert.equal(statements.length, 2);
  for (const { statement, parameters } of statements) {
    assert.match(statement, /WHERE IDENTIFIER\(:dia\) BETWEEN CAST\(:inicio AS INT\) AND CAST\(:fim AS INT\) HAVING/);
    assert.deepEqual(parameters.slice(-3).map(({ name, value }) => [name, value]),
      [['dia', 'dia'], ['inicio', '20260201'], ['fim', '20260228']]);
  }
  assert.equal(evidence.valor, '25.05');
  assert.equal(evidence.aibi, undefined);
});
