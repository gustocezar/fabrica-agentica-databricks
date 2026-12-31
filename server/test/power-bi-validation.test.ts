import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createPaymentSql } from '../payment-sql.ts';
import { catalogSources } from '../catalog-report.ts';
import { validatePowerBI, selectMeasure } from '../power-bi-validation.ts';
import type { PowerBIAnalysis, PowerBIInventory, PowerBIValidation } from '../../shared/power-bi-migration.ts';
import { registerPowerBIImport } from '../power-bi-import.ts';

const measure = { tabela: 'Pagamentos', medida: 'Valor Pago', referencias: ['Pagamentos[valor]'],
  soma: { tabela: 'Pagamentos', coluna: 'valor' } };
const source = catalogSources(JSON.stringify([{ table: 'dados.piloto.pagamentos', label: 'Pagamentos',
  dimensions: [{ column: 'tipo', label: 'Tipo' }], amount: { column: 'valor_pago', label: 'Valor' }, minimumGroup: 3 }]))[0];
const env = { FABRICA_PILOTO_SQL_HOST: 'https://teste.cloud.databricks.com', FABRICA_PILOTO_SQL_WAREHOUSE: 'warehouse',
  FABRICA_PILOTO_SQL_TOKEN: 'token-de-teste' };
function result(names: string[], row: (string | null)[]) {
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

test('distingue uma soma em branco de um verdadeiro zero ou uma linha ausente', async () => {
  const names = ['valor', 'identidade'];
  async function observe(value: string | null | undefined) {
    const sql = createPaymentSql(env, async (_url, init) => {
      const { statement } = JSON.parse(String(init?.body));
      if (statement.includes('information_schema')) return result(['tipo'], ['DECIMAL']);
      if (statement.includes('column_lineage')) return result(['dia'], ['2026-12-01']);
      if (value !== undefined) return result(names, [value, 'analista']);
      return Response.json({ statement_id: 'abc-1', status: { state: 'SUCCEEDED' },
        manifest: { format: 'JSON_ARRAY', truncated: false, total_chunk_count: 0, total_row_count: 0,
          schema: { columns: names.map(name => ({ name })) } } });
    })!;
    return validatePowerBI(sql, measure, source, '', false);
  }
  assert.equal((await observe(null)).valorEmBranco, true);
  assert.equal((await observe('0')).valor, '0');
  assert.equal((await observe('0')).valorEmBranco, undefined);
  assert.equal((await observe(undefined)).valorEmBranco, undefined);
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

test('liga visual e medida do PBIP às duas partições e verifica cada objeto autorizado em UC simulado', async () => {
  const cases = [
    { partition: 'Atual', table: 'exemplo.piloto.pagamentos_atuais' },
    { partition: 'Historico', table: 'exemplo.piloto.pagamentos_historicos' },
  ];
  const requests: { statement: string; parameters: { name: string; value: string }[] }[] = [];
  const sql = createPaymentSql(env, async (_url, init) => {
    const query = JSON.parse(String(init?.body));
    requests.push(query);
    if (query.statement.includes('information_schema')) return result(['tipo'], ['DECIMAL']);
    if (query.statement.includes('column_lineage')) return result(['dia'], ['2026-02-01']);
    return result(['valor', 'identidade'], ['25.05', 'analista-sintetico']);
  })!;

  type Route = Parameters<typeof registerPowerBIImport>[0];
  const routes = new Map<string, Parameters<Route>[2]>();
  let body: unknown;
  let response: unknown;
  class HttpError extends Error {
    readonly status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  }
  const saved = process.env.FABRICA_RELATORIO_UC_FONTES;
  try {
    process.env.FABRICA_RELATORIO_UC_FONTES = JSON.stringify(cases.map(({ table }) => ({ ...source, table })));
    registerPowerBIImport((method, path, handler) => routes.set(method + ' ' + path, handler), {
      json: (_res, _status, value) => { response = value; },
      readBody: async <T>() => body as T,
      HttpError,
    }, sql);
  } finally {
    if (saved === undefined) delete process.env.FABRICA_RELATORIO_UC_FONTES;
    else process.env.FABRICA_RELATORIO_UC_FONTES = saved;
  }

  async function call(path: string, input = {}) {
    body = input;
    await routes.get('POST /api/power-bi/' + path)!({} as IncomingMessage, {} as ServerResponse, []);
    return response;
  }

  const analysis = await call('exemplo') as PowerBIAnalysis;
  const visual = analysis.inventario.linhagem_visual[0];
  assert.equal(visual.visual, 'total');
  const index = analysis.inventario.modelo!.referencias_dax.findIndex(item =>
    item.tabela === visual.tabela && item.medida === visual.campo);
  assert.ok(index >= 0);
  const field = selectMeasure(analysis.inventario, index)!;
  const partitions = analysis.inventario.modelo!.tabelas.find(table => table.nome === field.soma!.tabela)!.particoes!;
  assert.deepEqual(partitions.map(p => [p.nome, p.objeto_uc_candidato]), cases.map(p => [p.partition, p.table]));

  const input = { id: analysis.id, medida: index, confirmado: true, exportarHtml: false, referencia: '25.05' };
  await assert.rejects(call('validar', { ...input, tabela: 'exemplo.piloto.fora_da_lista' }), { status: 400 });
  assert.equal(requests.length, 0);
  for (const { partition, table } of cases) {
    const observation = await call('validar', { ...input, tabela: table }) as PowerBIValidation;
    assert.equal(observation.candidatoUC, table);
    assert.deepEqual(observation.particoesCandidatasUC, [partition]);
    assert.match(observation.metadados, /Coluna visível/);
    assert.match(observation.linhagem, /Evento visível/);
    const [metadata, lineage, aggregate] = requests.splice(0);
    assert.match(metadata.statement, /information_schema[.]columns/);
    assert.match(lineage.statement, /system[.]access[.]column_lineage/);
    for (const query of [lineage, aggregate]) {
      assert.ok(query.parameters.some(p => p.name === 'objeto' && p.value === table));
      assert.ok(query.parameters.some(p => p.name === 'coluna' && p.value === source.amount.column));
    }
  }
});
