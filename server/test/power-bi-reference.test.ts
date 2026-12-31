import assert from 'node:assert/strict';
import { test } from 'node:test';
import { queryPowerBIReference } from '../power-bi-reference.ts';
import { verifyDaxFixture } from '../../scripts/verificar-dax-sintetico.ts';

const model = { workspace: '00000000-0000-0000-0000-000000000001', dataset: '00000000-0000-0000-0000-000000000002' };

test('consulta apenas a medida original e preserva decimais retornados como texto', async () => {
  const value = await queryPowerBIReference(model, 'Valor Pago', 'teste', async (input, init) => {
    assert.match(String(input), /^https:\/\/api\.powerbi\.com\/.+\/executeQueries$/);
    assert.equal(init?.redirect, 'error');
    assert.deepEqual(JSON.parse(String(init?.body)).queries, [
      { query: 'EVALUATE ROW("valor", IF(ISBLANK([Valor Pago]), BLANK(), CONVERT([Valor Pago], STRING)))' },
    ]);
    return Response.json({ results: [{ tables: [{ rows: [{ '[valor]': '9007199254740993,05' }] }] }] });
  });
  assert.equal(value.valor, '9007199254740993.05');
});

test('mantém pendência para modelo inválido, recusa do tenant e dados parciais', async () => {
  assert.equal((await queryPowerBIReference(model, 'Nome] )', 'teste', async () => assert.fail())).valor, undefined);
  assert.match((await queryPowerBIReference(model, 'Valor Pago', 'teste', async () => new Response(null, { status: 403 }))).origem, /403/);
  assert.equal((await queryPowerBIReference(model, 'Valor Pago', 'teste',
    async () => Response.json({ results: [{ error: {}, tables: [{ rows: [{ '[valor]': '7' }] }] }] }))).valor, undefined);
});

test('homologa as três fases do piloto DAX com os dois recortes e inclui os valores em branco', async () => {
  for (const phase of ['baseline', 'alterado', 'revertido'] as const) {
    const changed = phase === 'alterado';
    const observation = await verifyDaxFixture(phase, model.workspace, model.dataset, 'teste', async (input, init) => {
      assert.match(String(input), /^https:\/\/api\.powerbi\.com\/.+\/executeQueries$/);
      const body = JSON.parse(String(init?.body));
      assert.equal(body.serializerSettings.includeNulls, true);
      assert.equal(body.queries.length, 1);
      assert.match(body.queries[0].query, /DATESBETWEEN/);
      assert.equal(body.queries[0].query.includes('[Valor Pago no Mês Anterior]'), changed);
      return Response.json({ results: [{ tables: [{ rows: [
        { '[Recorte]': '2026-01', '[Valor Pago]': 20, ...(changed && { '[Valor Pago no Mês Anterior]': null }) },
        { '[Recorte]': '2026-02', '[Valor Pago]': 25.05, ...(changed && { '[Valor Pago no Mês Anterior]': 20 }) },
      ] }] }] });
    });
    assert.deepEqual(observation, { fase: phase, recortes: 2, resultado: 'aprovado' });
  }
});

test('bloqueia homologação DAX se BLANK virar zero ou se o indicador original regredir', async () => {
  const rows: Record<string, string | number | null>[] = [
    { '[Recorte]': '2026-01', '[Valor Pago]': 20, '[Valor Pago no Mês Anterior]': 0 },
    { '[Recorte]': '2026-02', '[Valor Pago]': 25.05, '[Valor Pago no Mês Anterior]': 20 },
  ];
  const execute = () => verifyDaxFixture('alterado', model.workspace, model.dataset, 'teste',
    async () => Response.json({ results: [{ tables: [{ rows }] }] }));
  await assert.rejects(execute, /divergiu/);
  rows[0]['[Valor Pago no Mês Anterior]'] = null;
  rows[1]['[Valor Pago]'] = 25;
  await assert.rejects(execute, /divergiu/);
});
