import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { paymentParity, paritySql, queryGeniePayment } from '../../scripts/verificar-paridade-genie.ts';

const host = 'https://sintetico.cloud.databricks.com';
const space = '1'.repeat(32);
const conversation = '2'.repeat(32);
const message = '3'.repeat(32);
const attachment = '4'.repeat(32);
const columns = ['periodo', 'valor_pago_centavos', 'mes_anterior_centavos'];

function genieReply(period: string, values: [string, string | null], truncated = false): typeof fetch {
  let calls = 0;
  return async (url, options) => {
    calls++;
    assert.equal(options?.redirect, 'error');
    assert.equal(new Headers(options?.headers).get('authorization'), 'Bearer sintético');
    if (calls === 1) {
      assert.equal(url, host + '/api/2.0/genie/spaces/' + space + '/start-conversation');
      assert.equal(options?.method, 'POST');
      assert.match(JSON.parse(String(options.body)).content, new RegExp(period + '.*mês civil anterior'));
      assert.doesNotMatch(String(options.body), /2505|2000/);
      return Response.json({ conversation_id: conversation, message_id: message, message: { status: 'EXECUTING_QUERY' } });
    }
    if (calls === 2) return Response.json({ status: 'COMPLETED',
      attachments: [{ attachment_id: attachment, query: { query: 'SELECT agregados FROM pagamentos_sinteticos' } }] });
    assert.equal(url, host + '/api/2.0/genie/spaces/' + space + '/conversations/' +
      conversation + '/messages/' + message + '/attachments/' + attachment + '/query-result');
    return Response.json({ statement_response: { status: { state: 'SUCCEEDED' },
      manifest: { truncated, total_row_count: 1, schema: { columns: columns.map(name => ({ name })) } },
      result: { data_array: [[period, ...values]] } } });
  };
}

test('compara as quatro rotas sintéticas, com SQL executado localmente e Genie via API simulada', async () => {
  const db = new DatabaseSync(':memory:');
  const sqlRows = db.prepare(await paritySql()).all().map(row => columns.map(key => row[key]));
  db.close();
  assert.deepEqual(sqlRows, [['2026-01', 2000, null], ['2026-02', 2505, 2000]]);
  const genie = await Promise.all([
    queryGeniePayment({ host, space, token: 'sintético' }, '2026-01', genieReply('2026-01', ['2000', null]), async () => {}),
    queryGeniePayment({ host, space, token: 'sintético' }, '2026-02', genieReply('2026-02', ['2505', '2000']), async () => {}),
  ]);
  const matrix = paymentParity({
    'Power BI': { rows: [['2026-02', '25,05', '20'], ['2026-01', 20, null]], modo: 'API', execucoes: ['dax-sintetico'] },
    'Databricks SQL': { rows: sqlRows, modo: 'API', execucoes: ['sql-sintetico'] },
    'Genie Code': { rows: [['2026-01', 2000, null], ['2026-02', 2505, 2000]], modo: 'Captura manual', execucoes: ['captura-sintetica'] },
    'Genie Agent': { rows: genie.map(item => item.row), modo: 'API', execucoes: genie.map(item => item.evidence) },
  });
  assert.equal(matrix.estado, 'Coincide');
  assert.equal(matrix.recibo?.escopo, 'paridade-genie');
  assert.match(matrix.recibo?.resultadoSha256 ?? '', /^[a-f0-9]{64}$/);
  assert.equal(matrix.comparacoes.flatMap(route => route.recortes.flatMap(row => row.medidas)).length, 16);
  assert.match(genie[0].sqlSha256, /^[a-f0-9]{64}$/);
});

test('zero diverge de branco e recortes ausentes ou truncados não passam', async () => {
  const matrix = paymentParity({ 'Genie Agent': { rows: [['2026-01', '2000', '0']], modo: 'API' } });
  assert.equal(matrix.estado, 'Diverge');
  assert.equal(matrix.recibo, undefined);
  assert.deepEqual(matrix.comparacoes[3].recortes.map(row => row.medidas.map(cell => cell.estado)),
    [['Coincide', 'Diverge'], ['Pendente', 'Pendente']]);
  assert.equal(paymentParity({}).estado, 'Pendente');
  await assert.rejects(queryGeniePayment({ host, space, token: 'sintético' }, '2026-01',
    genieReply('2026-01', ['2000', null], true), async () => {}), /incompleto/);
});
