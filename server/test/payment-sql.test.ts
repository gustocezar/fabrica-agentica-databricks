import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import type { PaymentPlanRequest } from '../../shared/types.ts';
import { checkPaymentSample } from '../payment-check.ts';
import { createUserPaymentSql, createPaymentSql } from '../payment-sql.ts';

const temp = mkdtempSync(join(tmpdir(), 'fabrica-payment-sql-'));
process.env.FABRICA_HOME = temp;
const { Teams } = await import('../teams.ts');
after(() => rmSync(temp, { recursive: true, force: true }));

const host = 'https://dbc-teste.cloud.databricks.com';
const fakeEnv = {
  FABRICA_PILOTO_SQL_HOST: host,
  FABRICA_PILOTO_SQL_WAREHOUSE: 'teste',
  FABRICA_PILOTO_SQL_TOKEN: 'credencial-de-teste',
};
const statementId = 'consulta-teste';
const columns = ['lote', 'pagamento_id', 'ocorrencias', 'esperado_centavos', 'recebido_centavos', 'motivo', 'decisao_lote'];
const remote = {
  statement_id: statementId,
  status: { state: 'SUCCEEDED' },
  manifest: { format: 'JSON_ARRAY', truncated: false, total_chunk_count: 1, total_row_count: 2, schema: { columns: columns.map((name) => ({ name })) } },
  result: { data_array: [
    ['duplicata', 'A', '2', '1200', '2400', 'duplicado', 'bloqueado'],
    ['duplicata', 'B', '1', '800', '800', 'ok', 'bloqueado'],
  ] },
};

test('usa um destino explícito e distingue resultado divergente, truncado e erro de acesso', async () => {
  assert.equal(createPaymentSql({}), undefined);
  assert.equal(createPaymentSql({ ...fakeEnv, FABRICA_PILOTO_SQL_HOST: host + '/?autoLogin=true' }), undefined);
  const evidence = checkPaymentSample('duplicata', 1, 'tentativa');
  for (const [response, status] of [
    [Response.json(remote), 'coincide'],
    [Response.json({ ...remote, result: { data_array: [...remote.result.data_array.slice(0, 1), ['duplicata', 'B', '1', '800', '801', 'valor_divergente', 'bloqueado']] } }), 'diverge'],
    [Response.json({ ...remote, manifest: { ...remote.manifest, truncated: true } }), 'indisponivel'],
    [Response.json({ ...remote, result: { ...remote.result, next_chunk_index: 1 } }), 'indisponivel'],
    [Response.json({ error: 'conteúdo que não deve ser exibido' }, { status: 403 }), 'indisponivel'],
  ] as const) {
    const client = createPaymentSql(fakeEnv, async (url, init) => {
      assert.equal(url, host + '/api/2.0/sql/statements');
      assert.equal(init?.redirect, 'error');
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer credencial-de-teste');
      const body = JSON.parse(String(init?.body));
      assert.equal(body.warehouse_id, 'teste');
      assert.match(body.statement, /WHERE lote = :lote/);
      assert.deepEqual(body.parameters, [{ name: 'lote', value: 'duplicata', type: 'STRING' }]);
      assert.equal(body.row_limit, 10);
      const sqlite = new DatabaseSync(':memory:');
      try {
        const sentRows = sqlite.prepare(body.statement).all({ lote: body.parameters[0].value });
        assert.deepEqual(sentRows.map((row) => columns.map((column) => row[column] === null ? null : String(row[column]))), remote.result.data_array);
      } finally {
        sqlite.close();
      }
      return response;
    })!;
    const result = await client.check('duplicata', evidence);
    assert.equal(result.status, status);
    assert.doesNotMatch(JSON.stringify(result), /credencial-de-teste|conteúdo que não deve/);
  }
});

function routesFor(client: ReturnType<typeof createPaymentSql>) {
  type Register = InstanceType<typeof Teams>['registerRoutes'];
  type Route = Parameters<Register>[0];
  type Helpers = Parameters<Register>[1];
  const handlers = new Map<string, Parameters<Route>[2]>();
  const reply = { status: 0, json: undefined as unknown };
  class HttpError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  }
  new Teams({} as never, client).registerRoutes((method, path, handle) => handlers.set(`${method} ${path}`, handle), {
    json: (res, status, json) => Object.assign(res, { status, json }),
    readBody: async <T>(req: Parameters<Helpers['readBody']>[0]) => (req as unknown as { body: T }).body,
    HttpError,
  });
  return async function invoke<T = PaymentPlanRequest>(method: string, path: string, body?: object, id?: string) {
    const response = { ...reply };
    await handlers.get(`${method} ${path}`)!({ body } as never, response as never, id ? [id] : [], new URL('http://localhost'));
    return response.json as T;
  };
}

test('reserva um único envio remoto e consulta o statement registrado após recriar o serviço', async () => {
  let submitted = 0;
  let reads = 0;
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  const client = createPaymentSql(fakeEnv, async (url, init) => {
    if (init?.method === 'POST') {
      submitted++;
      await waiting;
      return Response.json({ statement_id: statementId, status: { state: 'PENDING' } });
    }
    reads++;
    assert.equal(url, host + '/api/2.0/sql/statements/' + statementId);
    return Response.json(remote);
  })!;
  const invoke = routesFor(client);
  const base = '/api/teams/requests';
  const config = await invoke<{ target: typeof client.target; queryDigest: string }>('GET', base + '/databricks');
  assert.deepEqual(config, { target: client.target, queryDigest: client.queryDigest });
  const goal = 'Pedido que fica no SQLite local';
  const created = await invoke('POST', base, { goal, sample: 'duplicata' });
  const version = { version: 1 };
  const sql = { ...version, ...config.target, queryDigest: config.queryDigest };
  await assert.rejects(invoke('POST', base + '/:id/databricks', sql, created.id), { status: 409 });
  await invoke('POST', base + '/:id/authorize', version, created.id);
  await invoke('POST', base + '/:id/start', version, created.id);
  await assert.rejects(invoke('POST', base + '/:id/databricks', { ...sql, warehouseId: 'outro' }, created.id), { status: 409 });
  const action = invoke('POST', base + '/:id/databricks', sql, created.id);
  const repeated = await invoke('POST', base + '/:id/databricks', sql, created.id);
  assert.equal(submitted, 1);
  assert.equal(repeated.revisions[0].sqlComparison?.status, 'enviando');
  release();
  assert.equal((await action).revisions[0].sqlComparison?.status, 'pendente');

  const restarted = routesFor(client);
  const finished = await restarted('POST', base + '/:id/databricks', version, created.id);
  assert.equal(finished.revisions[0].sqlComparison?.status, 'coincide');
  assert.equal(finished.revisions[0].evidence?.verdict, 'bloqueado');
  assert.equal(finished.revisions[0].sqlComparison?.statementId, statementId);
  assert.equal(finished.revisions[0].sqlComparison?.attemptId, finished.revisions[0].evidence?.attemptId);
  assert.deepEqual(await restarted('POST', base + '/:id/databricks', version, created.id), finished);
  assert.equal(submitted, 1);
  assert.equal(reads, 1);
  const next = await restarted('POST', base + '/:id/revisions', { ...version, goal, sample: 'saudavel' }, created.id);
  assert.equal(next.revisions[0].sqlComparison?.status, 'coincide');
  assert.equal(next.revisions[1].sqlComparison, undefined);
});

test('preserva a evidência local e bloqueia reenvio quando a confirmação do POST se perde', async () => {
  let submissions = 0;
  const client = createPaymentSql(fakeEnv, async () => {
    submissions++;
    throw new Error('falha de rede simulada após o envio');
  })!;
  const invoke = routesFor(client);
  const base = '/api/teams/requests';
  const created = await invoke('POST', base, { goal: 'Conferir lote vazio', sample: 'vazio' });
  const version = { version: 1 };
  await invoke('POST', base + '/:id/authorize', version, created.id);
  const local = await invoke('POST', base + '/:id/start', version, created.id);
  const input = { ...version, ...client.target, queryDigest: client.queryDigest };
  const compared = await invoke('POST', base + '/:id/databricks', input, created.id);
  assert.equal(compared.revisions[0].sqlComparison?.status, 'indisponivel');
  assert.equal(compared.revisions[0].sqlComparison?.statementId, undefined);
  assert.deepEqual(local.revisions[0].evidence, compared.revisions[0].evidence);
  assert.deepEqual(await invoke('POST', base + '/:id/databricks', input, created.id), compared);
  assert.equal(submissions, 1);
});

test('relatório de pagamentos executa a consulta parametrizada para os cinco lotes', async () => {
  const { PAYMENT_SQL_SAMPLES } = await import('../../shared/types.ts');
  let submitted = 0;
  const client = createPaymentSql(fakeEnv, async (_url, init) => {
    submitted++;
    const body = JSON.parse(String(init?.body));
    const params = Object.fromEntries(body.parameters.map(({ name, value }: { name: string; value: string }) => [name, value]));
    assert.deepEqual(Object.values(params), [...PAYMENT_SQL_SAMPLES]);
    assert.equal(body.row_limit, 25);
    const sqlite = new DatabaseSync(':memory:');
    try {
      const rows = sqlite.prepare(body.statement).all(params).map((row) =>
        columns.map((name) => row[name] === null ? null : String(row[name])));
      assert.equal(rows.length, 11);
      assert.ok(rows.some((row) => row[0] === 'compensado' && row[5] === 'valor_divergente' && row[6] === 'bloqueado'));
      return Response.json({ ...remote,
        manifest: { ...remote.manifest, total_row_count: rows.length },
        result: { data_array: rows },
      });
    } finally {
      sqlite.close();
    }
  })!;
  const report = PAYMENT_SQL_SAMPLES.map((sample) => ({ sample, evidence: checkPaymentSample(sample, 1, 'relatorio') }));
  assert.deepEqual(await client.checkReport(report), { status: 'coincide', statementId });
  assert.equal(submitted, 1);
});


test('consulta agregados do Unity Catalog por parâmetros e bloqueia resultado truncado', async () => {
  const { catalogSources, planCatalogReport, catalogQuery, readCatalogGroups } = await import('../catalog-report.ts');
  const sources = catalogSources(JSON.stringify([{
    table: 'exemplo.piloto.pagamentos', label: 'Movimentos', minimumGroup: 5,
    dimensions: [{ column: 'tipo', label: 'tipo' }], amount: { column: 'valor_pago', label: 'Valor pago' },
  }]));
  const target = { host, warehouseId: 'teste' };
  assert.equal(typeof planCatalogReport('Quantidade de prod.gold.segredo por tipo', sources, target), 'string');
  assert.equal(typeof planCatalogReport('Quantidade de Movimentos por cpf', sources, target), 'string');
  assert.equal(typeof planCatalogReport('Quantidade de Movimentos por tipo onde valor > 10', sources, target), 'string');
  const spec = planCatalogReport('Quantidade e valor de Movimentos por tipo', sources, target);
  assert.notEqual(typeof spec, 'string');
  if (typeof spec === 'string') throw new Error(spec);
  const query = catalogQuery(spec);
  let truncated = false;
  const sql = createPaymentSql(fakeEnv, async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    assert.match(body.statement, /FROM IDENTIFIER\(:table\)/);
    assert.ok(!body.statement.includes(spec.table));
    assert.equal(body.parameters.find((item: { name: string }) => item.name === 'table').value, spec.table);
    assert.equal(body.row_limit, 50);
    return Response.json({ ...remote,
      manifest: { ...remote.manifest, truncated, total_row_count: 1,
        schema: { columns: ['grupo', 'quantidade', 'valor'].map((name) => ({ name })) } },
      result: { data_array: [['BAIXA', '8', '125.45']] },
    });
  })!;
  const ok = await sql.runCatalog(query);
  assert.equal(ok.status, 'complete');
  assert.deepEqual(readCatalogGroups(ok.rows!, 5), [{ label: 'BAIXA', count: 8, amount: '125.45' }]);
  assert.equal(readCatalogGroups(ok.rows!, 9), undefined);
  truncated = true;
  assert.equal((await sql.runCatalog(query)).status, 'indisponivel');
});

test('valida o calendário e parametriza as duas datas inclusivas do relatório', async () => {
  const { catalogSources, planCatalogReport, catalogQuery } = await import('../catalog-report.ts');
  const sources = catalogSources(JSON.stringify([{
    table: 'exemplo.piloto.pagamentos', label: 'Movimentos', minimumGroup: 5,
    dimensions: [{ column: 'tipo', label: 'tipo' }], amount: { column: 'valor_pago', label: 'Valor pago' },
    dateKey: { column: 'data_movimento_sk', label: 'Data do movimento' },
  }]));
  const prompt = 'Quantidade de Movimentos por tipo';
  const target = { host, warehouseId: 'teste' };
  for (const range of [null, { from: '2026-02-29', to: '2026-03-01' }, { from: '2026-06-02', to: '2026-06-01' },
    { from: '2026-06-01' }, { from: '2026-06-01 OR 1=1', to: '2026-06-30' }]) {
    assert.equal(typeof planCatalogReport(prompt, sources, target, range), 'string');
  }
  const range = { from: '2026-06-01', to: '2026-06-30' };
  const plan = planCatalogReport(prompt, sources, target, range);
  if (typeof plan === 'string') assert.fail(plan);
  const query = catalogQuery(plan);
  assert.match(query.statement, /WHERE IDENTIFIER\(:dateKey\) BETWEEN CAST\(:from AS INT\) AND CAST\(:to AS INT\)/);
  assert.deepEqual(query.parameters.slice(-3).map(({ name, value }) => [name, value]), [
    ['dateKey', 'data_movimento_sk'], ['from', '20260601'], ['to', '20260630'],
  ]);
  assert.match(plan.period, /2026-06-01 a 2026-06-30/);
  const all = planCatalogReport(prompt, sources, target);
  if (typeof all === 'string') assert.fail(all);
  assert.doesNotMatch(catalogQuery(all).statement, /WHERE/);
});

test('compara períodos autorizados e preserva grupos omitidos e base zero', async () => {
  const { catalogSources, planCatalogReport, catalogQuery, readCatalogComparison } = await import('../catalog-report.ts');
  const sources = catalogSources(JSON.stringify([{
    table: 'exemplo.piloto.pagamentos', label: 'Movimentos', minimumGroup: 5,
    dimensions: [{ column: 'tipo', label: 'tipo' }], amount: { column: 'valor_pago', label: 'Valor pago' },
    dateKey: { column: 'data_movimento_sk', label: 'Data do movimento' },
  }]));
  const target = { host, warehouseId: 'teste' };
  const prompt = 'Quantidade de Movimentos por tipo';
  const range = { from: '2026-10-01', to: '2026-10-31' };
  const compared = { from: '2026-11-01', to: '2026-11-30' };
  const text = prompt + ', de 2026-10-01 a 2026-10-31, comparando com 2026-11-01 a 2026-11-30.';
  const requested = planCatalogReport(text, sources, target);
  if (typeof requested === 'string') assert.fail(requested);
  assert.deepEqual(requested.dateRange, range);
  assert.deepEqual(requested.comparisonRange, compared);
  assert.deepEqual(planCatalogReport(text, sources, target, range, compared, false), requested);
  assert.deepEqual(planCatalogReport(text, sources, target, undefined, undefined, false), planCatalogReport(prompt, sources, target));
  assert.equal(typeof planCatalogReport(text.replace('2026-11-30', '2026-11-31'), sources, target), 'string');
  assert.equal(typeof planCatalogReport(prompt, sources, target, undefined, compared), 'string');
  assert.equal(typeof planCatalogReport(prompt, sources, target, range, { from: '2026-11-31', to: '2026-12-01' }), 'string');
  const spec = planCatalogReport(prompt, sources, target, range, compared);
  if (typeof spec === 'string') assert.fail(spec);
  const query = catalogQuery(spec);
  assert.match(query.statement, /UNION ALL/);
  assert.equal(query.parameters.find((p) => p.name === 'compareTo')?.value, '20261130');
  assert.ok(!query.statement.includes('20261130'));
  const rows = [
    ['base', 'PAGAMENTO', '20', '10.05'],
    ['comparison', 'PAGAMENTO', '30', '12.06'],
    ['base', 'ESTORNO', '5', '0.00'],
    ['comparison', 'ESTORNO', '10', '-50.00'],
    ['comparison', 'NOVO', '8', '40.00'],
  ];
  const client = createPaymentSql(fakeEnv, async (_url, init) => {
    assert.equal(JSON.parse(String(init?.body)).row_limit, 100);
    return Response.json({ ...remote,
      manifest: { ...remote.manifest, total_row_count: rows.length, schema: { columns:
        ['periodo', 'grupo', 'quantidade', 'valor'].map((name) => ({ name })) } },
      result: { data_array: rows },
    });
  })!;
  const result = await client.runCatalog(query, undefined, true);
  assert.equal(result.status, 'complete');
  const items = readCatalogComparison(result.rows!, 5)!;
  assert.deepEqual(items.map(({ label, countChange, amountChange }) => [label, countChange, amountChange]), [
    ['PAGAMENTO', 50, 20], ['ESTORNO', 100, null], ['NOVO', null, null],
  ]);
  assert.equal(items[2].base, undefined);
  const unclassified = readCatalogComparison([
    ['base', null, '5', '10.00'],
    ['comparison', 'Sem classificação', '10', '20.00'],
  ], 5);
  assert.deepEqual(unclassified?.map(({ label, countChange }) => [label, countChange]), [
    ['Sem classificação (valor nulo)', null], ['Sem classificação', null],
  ]);
  assert.equal(readCatalogComparison([['outro', 'PAGAMENTO', '20', '10.05']], 5), undefined);
});

test('o relatório no Apps requer OAuth da própria pessoa no pedido atual', () => {
  const env = { DATABRICKS_HOST: host, FABRICA_SQL_WAREHOUSE_ID: 'teste', FABRICA_PILOTO_SQL_TOKEN: 'token-local' };
  const owner = 'dono@example.com';
  const headers = { 'x-forwarded-email': 'Dono@example.com', 'x-forwarded-access-token': 'token-do-proxy' };
  assert.equal(createUserPaymentSql(headers, owner, env)?.target.warehouseId, 'teste');
  assert.equal(createUserPaymentSql(headers, 'outro@example.com', env), undefined);
  assert.equal(createUserPaymentSql({ 'x-forwarded-email': owner }, owner, env), undefined);
  assert.equal(createUserPaymentSql(headers, '', env), undefined);
});
