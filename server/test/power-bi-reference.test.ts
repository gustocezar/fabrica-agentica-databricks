import assert from 'node:assert/strict';
import { test } from 'node:test';
import { queryPowerBIReference } from '../power-bi-reference.ts';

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
